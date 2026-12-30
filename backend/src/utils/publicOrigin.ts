import type { Request } from 'express';
import { getPublicNgrokUrl } from '../services/ngrokTunnel';

function firstHeaderValue(value: string | string[] | undefined): string {
  if (!value) return '';
  const raw = Array.isArray(value) ? value[0] : value;
  return raw.split(',')[0].trim();
}

function headerListContainsHttps(value: string | string[] | undefined): boolean {
  if (!value) return false;
  const raw = Array.isArray(value) ? value.join(',') : value;
  return raw
    .split(',')
    .some((part) => part.trim().toLowerCase() === 'https');
}

export function normalizeOriginUrl(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  let candidate = raw.trim();
  if (!candidate) return undefined;
  // Guard against comma-separated proxy protocol headers like "https,http://example.com"
  candidate = candidate.replace(/^([a-z]+),[^:]*:\/\//i, '$1://');
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return parsed.origin;
  } catch {
    return undefined;
  }
}

export function isLocalhostOrigin(origin?: string | null): boolean {
  if (!origin) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0'
    );
  } catch {
    return true;
  }
}

export function isPrivatePreviewOrigin(origin?: string | null): boolean {
  if (!origin) return false;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return /^ais-(dev|pre)-[a-z0-9.-]+\.run\.app$/i.test(host);
  } catch {
    return false;
  }
}

export interface ResolvedWebhookOrigin {
  origin: string | undefined;
  source: 'ngrok' | 'env' | 'request' | 'local';
  isPublicHttps: boolean;
  isPreviewGated?: boolean;
}

/**
 * Resolves a clean single-scheme public origin for webhook callback URLs.
 * Priority:
 *  1. Active ngrok HTTPS tunnel (local dev exposed to Meta / Telegram)
 *  2. Explicit live APP_PUBLIC_URL / APP_URL (non-localhost)
 *  3. Request X-Forwarded-Proto / X-Forwarded-Host / Host (first value only)
 *  4. Fallback to APP_PUBLIC_URL / APP_URL even if localhost
 */
export function resolveWebhookPublicOrigin(req: Request): ResolvedWebhookOrigin {
  const ngrokOrigin = normalizeOriginUrl(getPublicNgrokUrl());
  if (ngrokOrigin) {
    return {
      origin: ngrokOrigin,
      source: 'ngrok',
      isPublicHttps: ngrokOrigin.startsWith('https://') && !isLocalhostOrigin(ngrokOrigin),
      isPreviewGated: false,
    };
  }

  const envExplicit =
    normalizeOriginUrl(process.env.APP_PUBLIC_URL) ||
    normalizeOriginUrl(process.env.APP_URL);
  if (envExplicit && !isLocalhostOrigin(envExplicit)) {
    const gated = isPrivatePreviewOrigin(envExplicit);
    return {
      origin: envExplicit,
      source: 'env',
      isPublicHttps: envExplicit.startsWith('https://') && !gated,
      isPreviewGated: gated,
    };
  }

  const rawHost =
    firstHeaderValue(req.headers['x-forwarded-host']) ||
    firstHeaderValue(req.headers.host);
  const rawProtoHeader = req.headers['x-forwarded-proto'];
  const firstProto = firstHeaderValue(rawProtoHeader).toLowerCase();
  const baseProto = firstProto === 'https' || req.protocol === 'https' ? 'https' : 'http';

  if (rawHost) {
    const hostOnly = rawHost.split(':')[0].toLowerCase();
    const isLocal =
      hostOnly === 'localhost' ||
      hostOnly === '127.0.0.1' ||
      hostOnly === '::1' ||
      hostOnly === '0.0.0.0';
    const finalProto =
      !isLocal && headerListContainsHttps(rawProtoHeader) ? 'https' : baseProto;
    const reqOrigin = normalizeOriginUrl(`${finalProto}://${rawHost}`);
    if (reqOrigin) {
      const gated = isPrivatePreviewOrigin(reqOrigin);
      return {
        origin: reqOrigin,
        source: isLocal ? 'local' : 'request',
        isPublicHttps: reqOrigin.startsWith('https://') && !isLocal && !gated,
        isPreviewGated: gated,
      };
    }
  }

  if (envExplicit) {
    const local = isLocalhostOrigin(envExplicit);
    const gated = isPrivatePreviewOrigin(envExplicit);
    return {
      origin: envExplicit,
      source: local ? 'local' : 'env',
      isPublicHttps: envExplicit.startsWith('https://') && !local && !gated,
      isPreviewGated: gated,
    };
  }

  return {
    origin: undefined,
    source: 'local',
    isPublicHttps: false,
    isPreviewGated: false,
  };
}
