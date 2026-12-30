import { NextFunction, Request, Response } from 'express';
import { hasPermission, PermissionKey } from '../lib/rbac';
import { dataStore } from '../store/dataStore';
import { verifyAuthToken } from '../utils/crypto';

export interface AuthContext {
  userId: string;
  sessionId: string;
  email: string;
  name: string;
  role: string;
  workspaceId: string;
  permissions: PermissionKey[];
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

function parseCsvEnv(...values: Array<string | undefined>): string[] {
  return values
    .filter(Boolean)
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function extractOriginFromUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'MY_APP_URL') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function matchesDomainEntry(origin: string, rawEntry: string): boolean {
  const entry = rawEntry.trim().toLowerCase().replace(/\/+$/, '');
  if (!entry || entry === 'my_app_url') return false;

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  // Exact origin or full URL entry (e.g. https://app.example.com or http://localhost:3000)
  if (entry.startsWith('http://') || entry.startsWith('https://')) {
    const entryOrigin = extractOriginFromUrl(entry);
    return Boolean(entryOrigin && parsed.origin.toLowerCase() === entryOrigin);
  }

  // Wildcard subdomain entry (e.g. *.blocked.com)
  if (entry.startsWith('*.')) {
    const suffix = entry.slice(2);
    if (!suffix) return false;
    return parsed.hostname.toLowerCase() === suffix || parsed.hostname.toLowerCase().endsWith(`.${suffix}`);
  }

  // Host:port entry (e.g. localhost:3000)
  if (entry.includes(':')) {
    return parsed.host.toLowerCase() === entry;
  }

  // Bare domain / hostname entry (e.g. evil.com matches evil.com and sub.evil.com)
  const hostname = parsed.hostname.toLowerCase();
  return hostname === entry || hostname.endsWith(`.${entry}`);
}

export function getAllowedOrigins(): string[] {
  return parseCsvEnv(
    process.env.CORS_ORIGIN,
    process.env.ALLOWED_ORIGINS,
    process.env.APP_URL,
    process.env.APP_PUBLIC_URL
  ).filter((entry) => entry !== 'MY_APP_URL');
}

export function getBlockedOrigins(): string[] {
  return parseCsvEnv(process.env.BLOCKED_ORIGINS, process.env.DENIED_ORIGINS);
}

export function isStrictOriginCheckEnabled(): boolean {
  const raw = process.env.STRICT_ORIGIN_CHECK?.trim().toLowerCase();
  if (raw === 'true' || raw === '1' || raw === 'yes') return true;
  if (raw === 'false' || raw === '0' || raw === 'no') return false;
  return process.env.NODE_ENV === 'production';
}

export function isEnvAllowlistEnforced(): boolean {
  const raw = process.env.ENFORCE_ENV_ALLOWLIST?.trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

export function isOriginBlocked(originOrUrl: string | undefined): boolean {
  const normalized = extractOriginFromUrl(originOrUrl);
  if (!normalized) return false;
  const blocked = getBlockedOrigins();
  if (blocked.length === 0) return false;
  return blocked.some((entry) => matchesDomainEntry(normalized, entry));
}

export function isAllowedOrigin(origin: string | undefined, hostHeader?: string): boolean {
  if (!origin) return true;
  const normalized = extractOriginFromUrl(origin);
  if (!normalized) return false;

  // Explicit blocklist always wins — backend will never pass data to a blocked domain.
  if (isOriginBlocked(normalized)) {
    return false;
  }

  const parsed = new URL(normalized);
  const allowed = getAllowedOrigins();

  // Explicit allowlist check (from CORS_ORIGIN, ALLOWED_ORIGINS, APP_URL, APP_PUBLIC_URL)
  if (allowed.some((entry) => matchesDomainEntry(normalized, entry))) {
    return true;
  }

  // If ENFORCE_ENV_ALLOWLIST=true, only domains explicitly listed in env are allowed.
  if (isEnvAllowlistEnforced()) {
    return false;
  }

  // Same-host check (supports reverse proxy / Vite proxy / all-in-one deployment)
  const normalizedHost = hostHeader?.split(',')[0]?.trim().toLowerCase();
  if (normalizedHost && parsed.host.toLowerCase() === normalizedHost) {
    return true;
  }

  // Allow localhost only in non-production environments unless explicitly listed in env
  if (
    process.env.NODE_ENV !== 'production' &&
    (parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0')
  ) {
    return true;
  }

  return false;
}

export interface OriginVerificationResult {
  allowed: boolean;
  code?: 'ORIGIN_BLOCKED' | 'ORIGIN_MISMATCH' | 'ORIGIN_NOT_ALLOWED' | 'ORIGIN_REQUIRED';
  message?: string;
  callerOrigin: string | null;
}

export function evaluateRequestOrigin(req: Request): OriginVerificationResult {
  const rawOrigin = req.header('origin');
  const rawReferer = req.header('referer');
  const rawFrontendOrigin = req.header('x-frontend-origin');
  const host = req.header('x-forwarded-host') || req.header('host');

  const origin = rawOrigin ? extractOriginFromUrl(rawOrigin) : null;
  const refererOrigin = rawReferer ? extractOriginFromUrl(rawReferer) : null;
  const frontendOrigin = rawFrontendOrigin ? extractOriginFromUrl(rawFrontendOrigin) : null;

  // Reject malformed non-empty Origin or X-Frontend-Origin headers
  if (rawOrigin && !origin) {
    return {
      allowed: false,
      code: 'ORIGIN_NOT_ALLOWED',
      message: 'Request origin header is invalid or not allowed.',
      callerOrigin: null,
    };
  }
  if (rawFrontendOrigin && !frontendOrigin) {
    return {
      allowed: false,
      code: 'ORIGIN_NOT_ALLOWED',
      message: 'Frontend origin header is invalid or not allowed.',
      callerOrigin: null,
    };
  }

  // If both browser Origin and X-Frontend-Origin are sent, they must strictly match.
  if (origin && frontendOrigin && origin !== frontendOrigin) {
    return {
      allowed: false,
      code: 'ORIGIN_MISMATCH',
      message: 'Request origin mismatch detected. Access denied.',
      callerOrigin: origin,
    };
  }

  // Check every provided origin indicator against BLOCKED_ORIGINS / DENIED_ORIGINS first.
  for (const candidate of [origin, refererOrigin, frontendOrigin]) {
    if (candidate && isOriginBlocked(candidate)) {
      return {
        allowed: false,
        code: 'ORIGIN_BLOCKED',
        message: 'Requests from this domain are blocked by backend policy.',
        callerOrigin: candidate,
      };
    }
  }

  // Resolve primary caller origin (browser Origin > Referer > X-Frontend-Origin)
  const callerOrigin = origin || refererOrigin || frontendOrigin;

  if (!callerOrigin) {
    if (isStrictOriginCheckEnabled()) {
      return {
        allowed: false,
        code: 'ORIGIN_REQUIRED',
        message: 'A verified frontend origin domain is required to access this API.',
        callerOrigin: null,
      };
    }
    return { allowed: true, callerOrigin: null };
  }

  // Cross-check Referer domain too when present alongside Origin/X-Frontend-Origin
  if (refererOrigin && !isAllowedOrigin(refererOrigin, host)) {
    return {
      allowed: false,
      code: 'ORIGIN_NOT_ALLOWED',
      message: 'Referring domain is not authorized to access backend data.',
      callerOrigin: refererOrigin,
    };
  }

  if (!isAllowedOrigin(callerOrigin, host)) {
    return {
      allowed: false,
      code: 'ORIGIN_NOT_ALLOWED',
      message: 'This frontend domain is not authorized in backend environment settings.',
      callerOrigin,
    };
  }

  return { allowed: true, callerOrigin };
}

export function isOriginExemptPath(cleanPath: string): boolean {
  return (
    cleanPath === '/api/v1/payments/checkout/ssl/callback' ||
    cleanPath.startsWith('/api/webhooks/') ||
    cleanPath === '/api/webhooks' ||
    cleanPath.startsWith('/webhooks/') ||
    cleanPath === '/webhooks'
  );
}

export function isHealthCheckPath(cleanPath: string): boolean {
  return (
    cleanPath === '/health' ||
    cleanPath === '/api/health' ||
    cleanPath === '/api/v1/health' ||
    cleanPath === '/api/health/ready'
  );
}

export function enforceOriginPolicy(req: Request, res: Response, next: NextFunction) {
  const cleanPath = (req.originalUrl || req.path || '').split('?')[0];
  if (isOriginExemptPath(cleanPath)) {
    return next();
  }

  const isApiRoute =
    cleanPath.startsWith('/api/') || cleanPath === '/api' || cleanPath === '/health';
  if (!isApiRoute) {
    return next();
  }

  const result = evaluateRequestOrigin(req);

  // For uptime monitors hitting health routes without any Origin/Referer/X-Frontend-Origin header,
  // allow the probe even when STRICT_ORIGIN_CHECK=true. Browser/domain calls are always checked.
  if (
    !result.allowed &&
    result.code === 'ORIGIN_REQUIRED' &&
    isHealthCheckPath(cleanPath)
  ) {
    res.setHeader('Vary', 'Origin, X-Frontend-Origin');
    res.setHeader('X-Strict-Origin-Check', isStrictOriginCheckEnabled() ? 'true' : 'false');
    return next();
  }

  if (!result.allowed) {
    res.setHeader('X-Backend-Origin-Verified', 'false');
    res.setHeader('Vary', 'Origin, X-Frontend-Origin');
    return res.status(403).json({
      ok: false,
      code: result.code || 'ORIGIN_NOT_ALLOWED',
      message: result.message || 'Origin domain is not allowed to access this API.',
      database: null,
    });
  }

  res.setHeader('Vary', 'Origin, X-Frontend-Origin');
  res.setHeader('X-Strict-Origin-Check', isStrictOriginCheckEnabled() ? 'true' : 'false');
  if (result.callerOrigin) {
    res.setHeader('X-Backend-Origin-Verified', 'true');
    res.setHeader('X-Authorized-Origin', result.callerOrigin);
  }
  return next();
}

export async function verifyBearerSession(rawToken: string): Promise<AuthContext | null> {
  const payload = verifyAuthToken(rawToken);
  if (!payload || payload.kind === '2fa') {
    return null;
  }
  const session = await dataStore.findSessionByToken(rawToken);
  if (!session || session.userId !== payload.uid) {
    return null;
  }
  const user = await dataStore.findUserById(payload.uid);
  if (!user || user.status === 'disabled') {
    return null;
  }
  const permissions = await dataStore.resolveUserPermissions(user.workspaceId, user);
  return {
    userId: user.id,
    sessionId: session.id,
    email: user.email,
    name: user.name,
    role: user.role,
    workspaceId: user.workspaceId,
    permissions,
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authentication required. Please sign in.' });
  }
  const token = header.slice('Bearer '.length).trim();
  const ctx = await verifyBearerSession(token);
  if (!ctx) {
    return res.status(401).json({ message: 'Session expired or invalid. Please sign in again.' });
  }
  req.auth = ctx;
  return next();
}

export function requirePermission(permission: PermissionKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ message: 'Authentication required. Please sign in.' });
    }
    if (!hasPermission(req.auth.role, req.auth.permissions, permission)) {
      return res.status(403).json({
        message: 'You do not have permission to perform this action.',
        code: 'PERMISSION_DENIED',
        requiredPermission: permission,
      });
    }
    return next();
  };
}

export function getWorkspaceId(req: Request): string {
  const headerWs = req.header('x-workspace-id')?.trim();
  if (headerWs && /^[a-zA-Z0-9_-]{2,64}$/.test(headerWs)) {
    return headerWs;
  }
  return req.auth?.workspaceId || '';
}

export function requireSameOriginOrHeader(req: Request, res: Response, next: NextFunction) {
  const hasCustomHeader = req.header('x-requested-with') === 'XMLHttpRequest';
  const origin = req.header('origin');
  const host = req.header('x-forwarded-host') || req.header('host');
  if (hasCustomHeader && (!origin || isAllowedOrigin(origin, host))) {
    return next();
  }
  if (origin && isAllowedOrigin(origin, host)) {
    return next();
  }
  return res.status(403).json({ message: 'Forbidden cross-origin mutation request.' });
}
