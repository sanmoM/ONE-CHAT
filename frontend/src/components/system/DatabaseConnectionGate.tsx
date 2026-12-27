import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  DatabaseZap,
  Loader2,
  RefreshCw,
  ServerOff,
  ShieldBan,
} from 'lucide-react';
import {
  debugLog,
  env,
  getCurrentFrontendOrigin,
  isTrustedBackendUrl,
  verifyBackendOriginHeaders,
} from '@/lib/env';
import { Button } from '@/components/ui/button';

export interface BackendDatabaseHealth {
  configured: boolean;
  connected: boolean;
  required: boolean;
  attempted?: boolean;
  mode: string;
  error: string | null;
}

export interface BackendHealthPayload {
  ok: boolean;
  code?: string;
  message?: string;
  status?: string;
  service?: string;
  environment?: string;
  uptimeSeconds?: number;
  timestamp?: string;
  database: BackendDatabaseHealth | null;
  originCheck?: {
    verified: boolean;
    authorizedOrigin: string | null;
    strictMode: boolean;
  };
}

class OriginVerificationError extends Error {
  code: string;
  constructor(message: string, code = 'ORIGIN_NOT_AUTHORIZED') {
    super(message);
    this.name = 'OriginVerificationError';
    this.code = code;
  }
}

type GateState =
  | { phase: 'checking' }
  | { phase: 'connected'; health: BackendHealthPayload; checkedAt: Date }
  | {
      phase: 'blocked';
      reason:
        | 'database-not-configured'
        | 'database-disconnected'
        | 'backend-unreachable'
        | 'origin-unauthorized';
      title: string;
      message: string;
      detail: string | null;
      health: BackendHealthPayload | null;
      checkedAt: Date;
    };

async function fetchHealthStatus(signal?: AbortSignal): Promise<BackendHealthPayload> {
  if (!isTrustedBackendUrl(env.HEALTH_CHECK_URL)) {
    throw new OriginVerificationError(
      'Configured backend health URL is not in the frontend trusted backend origins list.',
      'UNTRUSTED_BACKEND_URL'
    );
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), Math.min(env.REQUEST_TIMEOUT_MS, 8000));

  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const frontendOrigin = getCurrentFrontendOrigin();
    const response = await fetch(env.HEALTH_CHECK_URL, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(frontendOrigin ? { 'X-Frontend-Origin': frontendOrigin } : {}),
      },
      signal: controller.signal,
    });

    const text = await response.text();
    let payload: BackendHealthPayload | null = null;
    try {
      payload = JSON.parse(text) as BackendHealthPayload;
    } catch {
      throw new Error('Backend health check returned an invalid response.');
    }

    if (response.status === 403 || payload?.code?.startsWith('ORIGIN_')) {
      throw new OriginVerificationError(
        payload?.message ||
          'Backend rejected this frontend domain. Add this origin to CORS_ORIGIN or ALLOWED_ORIGINS and ensure it is not in BLOCKED_ORIGINS.',
        payload?.code || 'ORIGIN_NOT_ALLOWED'
      );
    }

    const headerCheck = verifyBackendOriginHeaders(
      response.headers.get('x-backend-origin-verified'),
      response.headers.get('x-authorized-origin'),
      response.url
    );
    if (!headerCheck.ok) {
      throw new OriginVerificationError(
        headerCheck.reason ||
          'Backend did not verify authorization for this frontend domain.',
        'ORIGIN_NOT_AUTHORIZED'
      );
    }

    if (!payload || typeof payload !== 'object' || !payload.database) {
      throw new Error('Backend health check response is missing database status.');
    }

    return payload;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDatabaseMode(mode: string | undefined): string {
  if (!mode) return 'Unknown';
  if (mode === 'mongodb') return 'MongoDB';
  if (mode === 'memory-preview') return 'Not Connected (Preview Mode)';
  return mode;
}

export function DatabaseConnectionGate({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<GateState>({ phase: 'checking' });
  const [isRetrying, setIsRetrying] = useState(false);
  const wasBlockedRef = useRef(false);
  const inFlightRef = useRef(false);

  const runHealthCheck = useCallback(
    async (manual = false) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      if (manual) setIsRetrying(true);

      try {
        const health = await fetchHealthStatus();
        const checkedAt = new Date();
        const dbConnected = health.database?.connected === true;

        debugLog('Health check', {
          status: health.status,
          dbConnected,
          mode: health.database?.mode,
          configured: health.database?.configured,
          originVerified: health.originCheck?.verified,
        });

        if (dbConnected || !env.REQUIRE_DB_CONNECTION) {
          if (wasBlockedRef.current) {
            wasBlockedRef.current = false;
            queryClient.invalidateQueries();
          }
          setState({ phase: 'connected', health, checkedAt });
          return;
        }

        wasBlockedRef.current = true;

        if (!health.database?.configured) {
          setState({
            phase: 'blocked',
            reason: 'database-not-configured',
            title: 'Database Not Connected',
            message:
              'A database connection URL has not been configured yet. Connect your MongoDB database on the backend to unlock the application.',
            detail:
              'Set MONGODB_URI (or DATABASE_URL) in backend/.env for local development or in your hosting environment variables for live deployment, then restart the backend server.',
            health,
            checkedAt,
          });
          return;
        }

        setState({
          phase: 'blocked',
          reason: 'database-disconnected',
          title: 'Database Connection Error',
          message:
            'The backend server is running, but it could not connect to the database. This screen will clear automatically as soon as the database connection is restored.',
          detail:
            health.database.error ||
            'Verify your MONGODB_URI credentials, network access, and database server status.',
          health,
          checkedAt,
        });
      } catch (err) {
        const checkedAt = new Date();

        if (err instanceof OriginVerificationError) {
          wasBlockedRef.current = true;
          const isBlockedByPolicy = err.code === 'ORIGIN_BLOCKED';
          setState({
            phase: 'blocked',
            reason: 'origin-unauthorized',
            title: isBlockedByPolicy
              ? 'Domain Blocked by Backend'
              : 'Frontend Domain Not Authorized',
            message: isBlockedByPolicy
              ? 'Requests from this domain are explicitly blocked by the backend environment policy, so no API data is passed to this frontend.'
              : 'Cross-check failed between the frontend URL and the backend authorization list. No API response data is accepted until both sides match.',
            detail: err.message,
            health: null,
            checkedAt,
          });
          return;
        }

        if (!env.REQUIRE_DB_CONNECTION) {
          setState((prev) =>
            prev.phase === 'connected'
              ? prev
              : {
                  phase: 'blocked',
                  reason: 'backend-unreachable',
                  title: 'Backend API Unreachable',
                  message:
                    'The frontend could not reach the backend API server. Start the backend server or verify your API URL configuration.',
                  detail: err instanceof Error ? err.message : 'Network request failed.',
                  health: null,
                  checkedAt,
                }
          );
          return;
        }

        wasBlockedRef.current = true;
        setState({
          phase: 'blocked',
          reason: 'backend-unreachable',
          title: 'Backend & Database Unreachable',
          message:
            'Unable to reach the backend health service to verify the database connection. Once the server and database are online, access will resume automatically.',
          detail:
            err instanceof Error
              ? err.message
              : 'Confirm the backend service is running and VITE_HEALTH_CHECK_URL points to the right origin.',
          health: null,
          checkedAt,
        });
      } finally {
        inFlightRef.current = false;
        if (manual) setIsRetrying(false);
      }
    },
    [queryClient]
  );

  useEffect(() => {
    runHealthCheck(false);
  }, [runHealthCheck]);

  useEffect(() => {
    const intervalMs =
      state.phase === 'connected' ? env.DB_HEARTBEAT_INTERVAL_MS : env.DB_CHECK_INTERVAL_MS;

    const timer = window.setInterval(() => {
      runHealthCheck(false);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [state.phase, runHealthCheck]);

  useEffect(() => {
    const onOnline = () => runHealthCheck(false);
    const onFocus = () => runHealthCheck(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocus);
    };
  }, [runHealthCheck]);

  if (state.phase === 'connected') {
    return <>{children}</>;
  }

  if (state.phase === 'checking') {
    return (
      <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 flex items-center justify-center px-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
          <h1 className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {env.APP_NAME}
          </h1>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            Verifying domain authorization and database connection...
          </p>
        </div>
      </div>
    );
  }

  const isOriginError = state.reason === 'origin-unauthorized';
  const isBackendDown = state.reason === 'backend-unreachable';
  const Icon = isOriginError ? ShieldBan : isBackendDown ? ServerOff : DatabaseZap;
  const retrySeconds = Math.round(env.DB_CHECK_INTERVAL_MS / 1000);
  const currentOrigin = getCurrentFrontendOrigin() || 'Unknown';

  return (
    <div
      role="alert"
      aria-live="polite"
      className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center px-6 py-12"
    >
      <div className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-8 space-y-6">
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400 border border-red-200/70 dark:border-red-900/60">
              <Icon className="h-5 w-5" />
            </div>
            <div className="space-y-1.5 min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {env.APP_NAME} · {env.APP_ENV === 'production' ? 'Production' : 'Local Development'}
              </p>
              <h1 className="font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                {state.title}
              </h1>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {state.message}
              </p>
            </div>
          </div>

          {state.detail && (
            <div className="rounded-lg border border-red-200/80 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/30 px-4 py-3 flex items-start gap-3">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
              <p className="text-xs leading-relaxed text-red-800 dark:text-red-200 break-words">
                {state.detail}
              </p>
            </div>
          )}

          <dl className="divide-y divide-slate-100 dark:divide-slate-800 border-y border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">
                {isOriginError ? 'Domain Authorization' : 'Database Status'}
              </dt>
              <dd className="font-mono font-medium text-red-600 dark:text-red-400 tabular-nums">
                {isOriginError
                  ? 'Rejected (403)'
                  : state.health?.database?.connected
                  ? 'Connected'
                  : state.reason === 'database-not-configured'
                  ? 'Not Configured'
                  : 'Disconnected'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">Frontend Origin</dt>
              <dd className="font-mono text-slate-700 dark:text-slate-200 truncate max-w-[300px]">
                {currentOrigin}
              </dd>
            </div>
            {!isOriginError && (
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Database Mode</dt>
                <dd className="font-mono text-slate-700 dark:text-slate-200">
                  {formatDatabaseMode(state.health?.database?.mode)}
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">Health Endpoint</dt>
              <dd className="font-mono text-slate-700 dark:text-slate-200 truncate max-w-[300px]">
                {env.HEALTH_CHECK_URL}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">Last Checked</dt>
              <dd className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                {formatTime(state.checkedAt)}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Auto-rechecking every {retrySeconds}s. Error clears automatically once verified.
            </p>
            <Button
              type="button"
              onClick={() => runHealthCheck(true)}
              disabled={isRetrying}
              className="whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${isRetrying ? 'animate-spin' : ''}`} />
              {isRetrying ? 'Checking...' : 'Retry Connection'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
