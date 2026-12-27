import type { Listener } from '@ngrok/ngrok';

async function loadNgrok() {
  return import('@ngrok/ngrok');
}

export interface NgrokTunnelStatus {
  active: boolean;
  url: string | null;
  domain: string | null;
  hasEnvAuthtoken: boolean;
  autostartEnabled: boolean;
  startedAt: string | null;
  error: string | null;
}

export interface StartNgrokOptions {
  port: number;
  authtoken?: string;
  domain?: string;
}

let activeListener: Listener | null = null;
let publicUrl: string | null = null;
let activeDomain: string | null = null;
let startedAt: string | null = null;
let lastError: string | null = null;
let startInFlight: Promise<NgrokTunnelStatus> | null = null;

function isEnvAutostartEnabled(): boolean {
  const raw = (process.env.NGROK_AUTOSTART || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

function sanitizeNgrokError(err: unknown, usedToken?: string): string {
  const raw = err instanceof Error ? err.message : String(err || 'Failed to start ngrok tunnel');
  if (usedToken && usedToken.length >= 6) {
    return raw.split(usedToken).join('[REDACTED]');
  }
  return raw;
}

export function getPublicNgrokUrl(): string | null {
  return publicUrl;
}

export function getNgrokStatus(): NgrokTunnelStatus {
  return {
    active: Boolean(activeListener && publicUrl),
    url: publicUrl,
    domain: activeDomain,
    hasEnvAuthtoken: Boolean(process.env.NGROK_AUTHTOKEN?.trim()),
    autostartEnabled: isEnvAutostartEnabled(),
    startedAt,
    error: lastError,
  };
}

export async function stopNgrokTunnel(options?: { preserveError?: boolean }): Promise<NgrokTunnelStatus> {
  const listener = activeListener;
  activeListener = null;
  publicUrl = null;
  activeDomain = null;
  startedAt = null;
  if (!options?.preserveError) {
    lastError = null;
  }

  if (listener) {
    try {
      await listener.close();
    } catch {
      // Best-effort close on stale listener
    }
  }

  if (!process.env.VERCEL) {
    try {
      const ngrok = await loadNgrok();
      await ngrok.disconnect();
    } catch {
      // Ignore if no active sessions remain or native addon unavailable
    }
  }

  return getNgrokStatus();
}

export async function startNgrokTunnel(options: StartNgrokOptions): Promise<NgrokTunnelStatus> {
  if (startInFlight) {
    return startInFlight;
  }

  startInFlight = (async () => {
    const resolvedToken = options.authtoken?.trim() || process.env.NGROK_AUTHTOKEN?.trim() || '';
    const resolvedDomain = options.domain?.trim() || process.env.NGROK_DOMAIN?.trim() || undefined;

    if (!resolvedToken) {
      lastError =
        'NGROK_AUTHTOKEN is missing. Add it to backend/.env or provide an ngrok authtoken.';
      const err = new Error(lastError) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    if (resolvedDomain && !/^[a-zA-Z0-9.-]{3,253}$/.test(resolvedDomain)) {
      lastError = 'Invalid ngrok custom domain hostname.';
      const err = new Error(lastError) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    if (process.env.VERCEL) {
      lastError = 'ngrok tunnels are not supported in serverless environments.';
      const err = new Error(lastError) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    await stopNgrokTunnel({ preserveError: true });

    try {
      const ngrok = await loadNgrok();
      const listener = await ngrok.forward({
        addr: options.port,
        authtoken: resolvedToken,
        domain: resolvedDomain,
        proto: 'http',
        onStatusChange: (status) => {
          if (status === 'closed' && activeListener === listener) {
            activeListener = null;
            publicUrl = null;
            startedAt = null;
          }
        },
      });

      const resolvedUrl = listener.url();
      if (!resolvedUrl) {
        await listener.close().catch(() => {});
        throw new Error('ngrok connected without returning a public HTTPS URL.');
      }

      activeListener = listener;
      publicUrl = resolvedUrl.replace(/\/+$/, '');
      activeDomain = resolvedDomain || null;
      startedAt = new Date().toISOString();
      lastError = null;

      return getNgrokStatus();
    } catch (err) {
      const safeMessage = sanitizeNgrokError(err, resolvedToken);
      lastError = safeMessage;
      const wrapped = new Error(safeMessage) as Error & { statusCode?: number };
      wrapped.statusCode = 502;
      throw wrapped;
    }
  })();

  try {
    return await startInFlight;
  } finally {
    startInFlight = null;
  }
}

export async function initNgrokFromEnv(port: number): Promise<void> {
  if (process.env.VERCEL || !isEnvAutostartEnabled()) {
    return;
  }

  if (!process.env.NGROK_AUTHTOKEN?.trim()) {
    console.warn(
      'NGROK_AUTOSTART=true is set, but NGROK_AUTHTOKEN is empty. Skipping automatic ngrok tunnel startup.'
    );
    return;
  }

  try {
    const status = await startNgrokTunnel({ port });
    console.log(`ngrok webhook tunnel active: ${status.url}`);
  } catch (err) {
    console.error(
      'Automatic ngrok tunnel startup failed:',
      err instanceof Error ? err.message : 'Unknown error'
    );
  }
}
