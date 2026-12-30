import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { Server as SocketIOServer } from 'socket.io';
import {
  connectMongoDB,
  disconnectMongoDB,
  getMongoStatus,
  isMongoConfigured,
  isMongoConnected,
  isMongoRequired,
} from './db';
import {
  enforceOriginPolicy,
  evaluateRequestOrigin,
  extractOriginFromUrl,
  isAllowedOrigin,
  isOriginBlocked,
  isOriginExemptPath,
  isStrictOriginCheckEnabled,
  verifyBearerSession,
} from './middleware/auth';
import { createAiRouter } from './routes/ai';
import authRouter from './routes/auth';
import { createBillingRouter } from './routes/billing';
import channelsRouter from './routes/channels';
import contactsRouter from './routes/contacts';
import { createEcommerceRouter } from './routes/ecommerce';
import { createInboxRouter } from './routes/inbox';
import { registerMessengerRoutes } from './routes/messenger';
import { createNgrokRouter } from './routes/ngrok';
import { createPaymentLinksRouter } from './routes/paymentLinks';
import settingsRouter from './routes/settings';
import { createTeamRouter } from './routes/team';
import { registerTelegramRoutes } from './routes/telegram';
import usersRouter from './routes/users';
import workspacesRouter from './routes/workspaces';
import { getNgrokStatus, initNgrokFromEnv, stopNgrokTunnel } from './services/ngrokTunnel';

// Load local .env files without overriding environment variables provided by the live host.
const backendEnvPath = path.resolve(__dirname, '..', '.env');
const rootEnvPath = path.resolve(__dirname, '..', '..', '.env');
if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath, override: false });
}
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath, override: false });
}

const PORT = Number(process.env.PORT) || 4000;
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';
const IS_VERCEL = Boolean(process.env.VERCEL);

export function createBackendApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers via Helmet (CSP, HSTS in production, MIME-sniff protection, referrer policy)
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: [
            "'self'",
            'https:',
            'wss:',
            ...(!IS_PROD ? ['http:', 'ws:'] : []),
          ],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: [
            "'self'",
            ...(!IS_PROD ? ['https://*.google.com', 'https://*.run.app'] : []),
          ],
          upgradeInsecureRequests: IS_PROD ? [] : null,
        },
      },
      hsts: IS_PROD
        ? { maxAge: 31536000, includeSubDomains: true, preload: false }
        : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginEmbedderPolicy: false,
      frameguard: IS_PROD ? { action: 'sameorigin' } : false,
      noSniff: true,
      hidePoweredBy: true,
    })
  );
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(
    cors((req, callback) => {
      const cleanPath = (req.originalUrl || req.path || '').split('?')[0];
      if (isOriginExemptPath(cleanPath)) {
        // Payment gateway and webhook callbacks are verified server-side; do not grant credentials/CORS access.
        return callback(null, { origin: false });
      }
      const originCheck = evaluateRequestOrigin(req);
      if (originCheck.allowed || originCheck.code === 'ORIGIN_REQUIRED') {
        return callback(null, {
          origin: originCheck.callerOrigin ? originCheck.callerOrigin : false,
          credentials: Boolean(originCheck.callerOrigin),
          methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
          allowedHeaders: [
            'Content-Type',
            'Authorization',
            'X-Workspace-Id',
            'X-Requested-With',
            'X-Frontend-Origin',
          ],
          exposedHeaders: [
            'X-Backend-Origin-Verified',
            'X-Authorized-Origin',
            'X-Strict-Origin-Check',
            'RateLimit',
            'RateLimit-Policy',
            'Retry-After',
          ],
        });
      }
      const err = new Error(originCheck.message || 'Origin not allowed by CORS') as Error & {
        status?: number;
        code?: string;
      };
      err.status = 403;
      err.code = originCheck.code || 'ORIGIN_NOT_ALLOWED';
      return callback(err);
    })
  );

  // Enforce strict domain/origin cross-check (allowlist + BLOCKED_ORIGINS) before passing any API data.
  app.use(enforceOriginPolicy);

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, !isStrictOriginCheckEnabled());
        if (isOriginBlocked(origin) || !isAllowedOrigin(origin)) {
          return callback(new Error('Origin not allowed by CORS'), false);
        }
        return callback(null, true);
      },
      credentials: true,
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      const referer = req.headers.referer;
      const fwdHost = req.headers['x-forwarded-host'];
      const host = Array.isArray(fwdHost) ? fwdHost[0] : fwdHost || req.headers.host;
      if (isOriginBlocked(origin) || isOriginBlocked(referer)) {
        return callback(null, false);
      }
      if (!origin && !referer) {
        return callback(null, !isStrictOriginCheckEnabled());
      }
      const candidate = origin || extractOriginFromUrl(referer) || undefined;
      return callback(null, isAllowedOrigin(candidate, host));
    },
  });

  io.use(async (socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
    if (!token) {
      return next(new Error('Unauthorized socket connection'));
    }
    const ctx = await verifyBearerSession(token);
    if (!ctx) {
      return next(new Error('Invalid or expired session token'));
    }
    socket.data.auth = ctx;
    return next();
  });

  io.on('connection', (socket) => {
    socket.on('workspace:join', (workspaceId: string) => {
      if (typeof workspaceId === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(workspaceId)) {
        socket.join(`workspace:${workspaceId}`);
      }
    });
  });

  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  const buildHealthPayload = (req: Request) => {
    const ngrokStatus = getNgrokStatus();
    const db = getMongoStatus();
    const ready = !isMongoRequired() ? !(db.configured && !db.connected) : db.connected;
    const originCheck = evaluateRequestOrigin(req);
    return {
      ok: true,
      status: ready ? 'ok' : 'degraded',
      service: 'relaydesk-backend',
      environment: NODE_ENV,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database: db,
      originCheck: {
        verified: Boolean(originCheck.allowed && originCheck.callerOrigin),
        authorizedOrigin: originCheck.allowed ? originCheck.callerOrigin : null,
        strictMode: isStrictOriginCheckEnabled(),
      },
      ngrok: {
        active: ngrokStatus.active,
        url: ngrokStatus.url,
      },
    };
  };

  // Ensure MongoDB connection is established on serverless cold starts (e.g. Vercel)
  app.use(async (req, res, next) => {
    if (isMongoConnected() || (!IS_VERCEL && !isMongoConfigured())) {
      return next();
    }
    const cleanPath = (req.originalUrl || req.path || '').split('?')[0];
    if (
      cleanPath === '/health' ||
      cleanPath === '/api/health' ||
      cleanPath === '/api/v1/health' ||
      cleanPath === '/api/health/ready'
    ) {
      await connectMongoDB().catch(() => false);
      return next();
    }
    const ok = await connectMongoDB().catch(() => false);
    if (isMongoRequired() && !ok) {
      return res.status(503).json({
        ok: false,
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database connection unavailable. Verify MONGODB_URI and network access.',
      });
    }
    return next();
  });

  // API health & readiness checks (for local monitoring, Docker, Render, Railway, Cloud Run, Vercel)
  app.get('/health', (req, res) => res.json(buildHealthPayload(req)));
  app.get('/api/health', (req, res) => res.json(buildHealthPayload(req)));
  app.get('/api/v1/health', (req, res) => res.json(buildHealthPayload(req)));
  app.get('/api/health/ready', (req, res) => {
    const dbReady = isMongoRequired()
      ? isMongoConnected()
      : !isMongoConfigured() || isMongoConnected();
    const payload = buildHealthPayload(req);
    return res.status(dbReady ? 200 : 503).json({ ...payload, ok: dbReady });
  });

  // Tiered API rate limiting (protects against brute-force, scraping, and burst abuse)
  const parsePositiveInt = (raw: string | undefined, fallback: number): number => {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  };
  const globalWindowMs = parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000);
  const globalMax = parsePositiveInt(process.env.RATE_LIMIT_MAX, IS_PROD ? 600 : 2000);
  const authWindowMs = parsePositiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000);
  const authMax = parsePositiveInt(process.env.AUTH_RATE_LIMIT_MAX, IS_PROD ? 30 : 120);
  const aiMax = parsePositiveInt(process.env.AI_RATE_LIMIT_MAX, IS_PROD ? 40 : 120);

  const apiLimiter = rateLimit({
    windowMs: globalWindowMs,
    limit: globalMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => {
      if (req.method === 'OPTIONS') return true;
      const cleanPath = (req.originalUrl || req.path || '').split('?')[0];
      return (
        cleanPath === '/api/health' ||
        cleanPath === '/api/v1/health' ||
        cleanPath === '/api/health/ready' ||
        cleanPath.startsWith('/api/webhooks/') ||
        cleanPath === '/api/messenger/webhook' ||
        cleanPath === '/api/telegram/webhook'
      );
    },
    message: {
      ok: false,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests. Please slow down and try again shortly.',
    },
  });

  const authLimiter = rateLimit({
    windowMs: authWindowMs,
    limit: authMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      ok: false,
      code: 'AUTH_RATE_LIMIT_EXCEEDED',
      message: 'Too many authentication attempts. Please wait a few minutes and try again.',
    },
  });

  const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: aiMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      ok: false,
      code: 'AI_RATE_LIMIT_EXCEEDED',
      message: 'AI request rate limit reached. Please retry in a minute.',
    },
  });

  app.use('/api', apiLimiter);
  app.use(
    [
      '/api/v1/auth/login',
      '/api/v1/auth/register',
      '/api/v1/auth/forgot-password',
      '/api/v1/auth/verify-otp',
      '/api/v1/auth/reset-password',
      '/api/v1/auth/2fa',
    ],
    authLimiter
  );
  app.use(
    ['/api/v1/ai/sandbox', '/api/v1/ai/conversations', '/api/v1/ai/providers'],
    (req, res, next) => {
      if (req.method === 'POST') return aiLimiter(req, res, next);
      return next();
    }
  );

  // Core SaaS REST API (/api/v1/*)
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1', workspacesRouter);
  app.use('/api/v1', usersRouter);
  app.use('/api/v1/channels', channelsRouter);
  app.use('/api/v1/inbox', createInboxRouter(io));
  app.use('/api/v1/contacts', contactsRouter);
  app.use('/api/v1', createTeamRouter(io));
  app.use('/api/v1/ai', createAiRouter(io));
  app.use('/api/v1/ecommerce', createEcommerceRouter(io));
  app.use('/api/v1/payments', createPaymentLinksRouter(io));
  app.use('/api/v1/billing', createBillingRouter(io));
  app.use('/api/v1/settings', settingsRouter);
  app.use('/api/v1/ngrok', createNgrokRouter(io, PORT));

  // Official Facebook Messenger Webhooks & Management API
  registerMessengerRoutes(app, io, PORT);

  // Official Telegram Bot API Polling, Webhooks & Management API
  registerTelegramRoutes(app, io);

  // Optional single-server static frontend hosting (set SERVE_FRONTEND=true for all-in-one live deploys)
  const serveFrontend = process.env.SERVE_FRONTEND?.trim().toLowerCase() === 'true';
  const frontendDistPath = path.resolve(__dirname, '..', '..', 'frontend', 'dist');
  const frontendIndex = path.join(frontendDistPath, 'index.html');
  if (serveFrontend && fs.existsSync(frontendIndex)) {
    app.use(express.static(frontendDistPath, { index: false, maxAge: IS_PROD ? '7d' : 0 }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) {
        return next();
      }
      return res.sendFile(frontendIndex);
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ message: 'API endpoint not found' });
  });

  // Clean JSON error handler (prevents leaking stack traces in production)
  app.use(
    (
      err: Error & { status?: number; statusCode?: number; code?: string },
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      void _next;
      const status = err.status || err.statusCode || 500;
      if (status >= 500) {
        console.error('[Server] Unhandled error:', err.message);
      }
      const message =
        IS_PROD && status >= 500
          ? 'Internal server error'
          : err.message || 'Internal server error';
      res.status(status).json({
        ...(err.code ? { code: err.code } : {}),
        message,
      });
    }
  );

  return { app, httpServer, io };
}

const { app, httpServer, io } = createBackendApp();

async function startServer() {
  const connected = await connectMongoDB();
  if (isMongoRequired() && !connected) {
    throw new Error('MongoDB connection failed while REQUIRE_MONGODB=true');
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `RelayDesk backend listening on http://0.0.0.0:${PORT} (${NODE_ENV}) | Health: /api/health`
    );
    void initNgrokFromEnv(PORT);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Server] Received ${signal}. Shutting down gracefully...`);
    const forceTimer = setTimeout(() => process.exit(1), 5000);
    forceTimer.unref();

    await stopNgrokTunnel().catch(() => {});
    await new Promise<void>((resolve) => io.close(() => resolve())).catch(() => {});
    await new Promise<void>((resolve) => httpServer.close(() => resolve())).catch(() => {});
    await disconnectMongoDB().catch(() => {});
    clearTimeout(forceTimer);
    process.exit(0);
  };
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

if (!IS_VERCEL && require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start backend server:', err);
    process.exit(1);
  });
}

export default app;
