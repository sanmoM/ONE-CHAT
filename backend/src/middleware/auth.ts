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

export function getAllowedOrigins(): string[] {
  const raw = [process.env.CORS_ORIGIN || '', process.env.ALLOWED_ORIGINS || ''].join(',');
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isAllowedOrigin(origin: string | undefined, hostHeader?: string): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const normalizedHost = hostHeader?.split(',')[0]?.trim();
    if (normalizedHost && parsed.host === normalizedHost) {
      return true;
    }
    const allowed = getAllowedOrigins();
    if (allowed.some((entry) => entry === origin || entry === parsed.origin)) {
      return true;
    }
    for (const candidate of [process.env.APP_URL, process.env.APP_PUBLIC_URL]) {
      const val = candidate?.trim();
      if (val && val !== 'MY_APP_URL') {
        try {
          if (parsed.host === new URL(val).host) return true;
        } catch {
          // Ignore invalid URL
        }
      }
    }
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0'
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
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
