const trimTrailingSlash = (value: string): string => value.trim().replace(/\/+$/, '');

const parseBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined || value.trim() === '') return fallback;
  const normalized = value.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return fallback;
};

const parseNumber = (
  value: string | undefined,
  fallback: number,
  min: number,
  max: number
): number => {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value.trim());
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.round(parsed), min), max);
};

const parseCsv = (value: string | undefined): string[] =>
  (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function getCurrentFrontendOrigin(): string | null {
  if (typeof window === 'undefined') return null;
  return normalizeOrigin(window.location.origin);
}

const rawServerOrigin = trimTrailingSlash(import.meta.env.VITE_SERVER_ORIGIN || '');
const rawApiBaseUrl = trimTrailingSlash(import.meta.env.VITE_API_BASE_URL || '');
const rawWsUrl = trimTrailingSlash(import.meta.env.VITE_WS_URL || '');
const rawHealthUrl = (import.meta.env.VITE_HEALTH_CHECK_URL || '').trim();
const rawAppEnv = (
  import.meta.env.VITE_APP_ENV ||
  (import.meta.env.PROD ? 'production' : 'development')
)
  .trim()
  .toLowerCase();

const apiBaseUrl = rawApiBaseUrl || (rawServerOrigin ? `${rawServerOrigin}/api/v1` : '/api/v1');
const healthCheckUrl = rawHealthUrl || (rawServerOrigin ? `${rawServerOrigin}/api/health` : '/api/health');

const trustedBackendOrigins = Array.from(
  new Set(
    [
      ...parseCsv(import.meta.env.VITE_TRUSTED_BACKEND_ORIGINS),
      rawServerOrigin,
      rawApiBaseUrl.startsWith('http') ? rawApiBaseUrl : '',
      rawHealthUrl.startsWith('http') ? rawHealthUrl : '',
    ]
      .map((entry) => normalizeOrigin(entry))
      .filter((entry): entry is string => Boolean(entry))
  )
);

export const env = {
  APP_NAME: (import.meta.env.VITE_APP_NAME || 'RelayDesk').trim() || 'RelayDesk',
  APP_ENV: rawAppEnv === 'production' ? 'production' : 'development',
  IS_PROD: rawAppEnv === 'production',
  APP_PUBLIC_URL: trimTrailingSlash(import.meta.env.VITE_APP_PUBLIC_URL || ''),
  SERVER_ORIGIN: rawServerOrigin,
  API_BASE_URL: apiBaseUrl,
  WS_URL: rawWsUrl || rawServerOrigin,
  HEALTH_CHECK_URL: healthCheckUrl,
  REQUEST_TIMEOUT_MS: parseNumber(import.meta.env.VITE_REQUEST_TIMEOUT_MS, 12000, 3000, 60000),
  ENABLE_SOCKET: parseBoolean(import.meta.env.VITE_ENABLE_SOCKET, true),
  SOCKET_RECONNECT_ATTEMPTS: parseNumber(import.meta.env.VITE_SOCKET_RECONNECT_ATTEMPTS, 20, 1, 100),
  SOCKET_RECONNECT_DELAY_MS: parseNumber(import.meta.env.VITE_SOCKET_RECONNECT_DELAY_MS, 1200, 300, 30000),
  REQUIRE_DB_CONNECTION: parseBoolean(import.meta.env.VITE_REQUIRE_DB_CONNECTION, true),
  DB_CHECK_INTERVAL_MS: parseNumber(import.meta.env.VITE_DB_CHECK_INTERVAL_MS, 5000, 2000, 60000),
  DB_HEARTBEAT_INTERVAL_MS: parseNumber(import.meta.env.VITE_DB_HEARTBEAT_INTERVAL_MS, 30000, 5000, 300000),
  REQUIRE_ORIGIN_VERIFICATION: parseBoolean(import.meta.env.VITE_REQUIRE_ORIGIN_VERIFICATION, true),
  TRUSTED_BACKEND_ORIGINS: trustedBackendOrigins,
  ENABLE_DEBUG_LOGS: parseBoolean(import.meta.env.VITE_ENABLE_DEBUG_LOGS, false),
} as const;

export function isTrustedBackendUrl(rawUrl: string): boolean {
  const currentOrigin = getCurrentFrontendOrigin();
  if (!currentOrigin) return true;
  let resolvedOrigin: string | null = null;
  try {
    resolvedOrigin = normalizeOrigin(new URL(rawUrl, currentOrigin).toString());
  } catch {
    return false;
  }
  if (!resolvedOrigin) return false;

  if (env.TRUSTED_BACKEND_ORIGINS.length > 0) {
    return env.TRUSTED_BACKEND_ORIGINS.includes(resolvedOrigin) || resolvedOrigin === currentOrigin;
  }

  return resolvedOrigin === currentOrigin;
}

export function verifyBackendOriginHeaders(
  verifiedHeader: string | null | undefined,
  authorizedOriginHeader: string | null | undefined,
  responseUrl?: string | null
): { ok: boolean; reason?: string } {
  const currentOrigin = getCurrentFrontendOrigin();
  if (!currentOrigin) return { ok: true };

  if (responseUrl && !isTrustedBackendUrl(responseUrl)) {
    return {
      ok: false,
      reason: 'Response came from an untrusted backend URL and was blocked by the frontend.',
    };
  }

  if (!env.REQUIRE_ORIGIN_VERIFICATION) {
    return { ok: true };
  }

  const verified = (verifiedHeader || '').trim().toLowerCase() === 'true';
  const authorizedOrigin = normalizeOrigin(authorizedOriginHeader);

  if (!verified || !authorizedOrigin || authorizedOrigin !== currentOrigin) {
    return {
      ok: false,
      reason: `Backend did not authorize this frontend origin (${currentOrigin}). Add it to CORS_ORIGIN or ALLOWED_ORIGINS in backend/.env.`,
    };
  }

  return { ok: true };
}

export function debugLog(...args: unknown[]): void {
  if (env.ENABLE_DEBUG_LOGS) {
    console.debug(`[${env.APP_NAME}]`, ...args);
  }
}
