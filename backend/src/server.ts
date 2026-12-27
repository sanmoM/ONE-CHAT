import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import {
  connectMongoDB,
  disconnectMongoDB,
  getMongoStatus,
  isMongoConfigured,
  isMongoConnected,
  isMongoRequired,
} from './db';
import { isAllowedOrigin, verifyBearerSession } from './middleware/auth';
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

async function startServer() {
  const connected = await connectMongoDB();
  if (isMongoRequired() && !connected) {
    throw new Error('MongoDB connection failed while REQUIRE_MONGODB=true');
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(
    cors((req, callback) => {
      const cleanPath = (req.originalUrl || req.path || '').split('?')[0];
      if (cleanPath === '/api/v1/payments/checkout/ssl/callback') {
        // Payment gateway form-POST callback is verified server-side via val_id & tran_id; do not grant credentials/CORS access.
        return callback(null, { origin: false });
      }
      const origin = req.header('origin');
      const host = req.header('x-forwarded-host') || req.header('host');
      if (isAllowedOrigin(origin, host)) {
        return callback(null, {
          origin: true,
          credentials: true,
          methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
          allowedHeaders: ['Content-Type', 'Authorization', 'X-Workspace-Id', 'X-Requested-With'],
        });
      }
      const err = new Error('Origin not allowed by CORS') as Error & { status?: number };
      err.status = 403;
      return callback(err);
    })
  );

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin: true,
      credentials: true,
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      const fwdHost = req.headers['x-forwarded-host'];
      const host = Array.isArray(fwdHost) ? fwdHost[0] : fwdHost || req.headers.host;
      callback(null, isAllowedOrigin(origin, host));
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

  const buildHealthPayload = () => {
    const ngrokStatus = getNgrokStatus();
    const db = getMongoStatus();
    const ready = !isMongoRequired() ? !(db.configured && !db.connected) : db.connected;
    return {
      ok: true,
      status: ready ? 'ok' : 'degraded',
      service: 'relaydesk-backend',
      environment: NODE_ENV,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database: db,
      ngrok: {
        active: ngrokStatus.active,
        url: ngrokStatus.url,
      },
    };
  };

  // API health & readiness checks (for local monitoring, Docker, Render, Railway, Cloud Run, UptimeRobot)
  app.get('/health', (_req, res) => res.json(buildHealthPayload()));
  app.get('/api/health', (_req, res) => res.json(buildHealthPayload()));
  app.get('/api/v1/health', (_req, res) => res.json(buildHealthPayload()));
  app.get('/api/health/ready', (_req, res) => {
    const dbReady = isMongoRequired()
      ? isMongoConnected()
      : !isMongoConfigured() || isMongoConnected();
    const payload = buildHealthPayload();
    return res.status(dbReady ? 200 : 503).json({ ...payload, ok: dbReady });
  });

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
  app.use((err: Error & { status?: number; statusCode?: number }, _req: Request, res: Response, _next: NextFunction) => {
    void _next;
    const status = err.status || err.statusCode || 500;
    if (status >= 500) {
      console.error('[Server] Unhandled error:', err.message);
    }
    const message =
      IS_PROD && status >= 500
        ? 'Internal server error'
        : err.message || 'Internal server error';
    res.status(status).json({ message });
  });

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

startServer().catch((err) => {
  console.error('Failed to start backend server:', err);
  process.exit(1);
});
