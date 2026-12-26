import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { connectMongoDB, getMongoStatus } from './db';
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

const backendEnvPath = path.resolve(__dirname, '..', '.env');
dotenv.config({ path: backendEnvPath });
dotenv.config();
if (fs.existsSync(backendEnvPath)) {
  const parsedEnv = dotenv.parse(fs.readFileSync(backendEnvPath, 'utf8'));
  for (const [key, value] of Object.entries(parsedEnv)) {
    if (value && value.trim().length > 0) {
      process.env[key] = value.trim();
    }
  }
}

const PORT = Number(process.env.PORT) || 4000;

async function startServer() {
  await connectMongoDB();

  const app = express();
  app.set('trust proxy', 1);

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
      return callback(new Error('Origin not allowed by CORS'));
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

  app.get('/api/health', (_req, res) => {
    const ngrokStatus = getNgrokStatus();
    res.json({
      ok: true,
      service: 'relaydesk-backend',
      database: getMongoStatus(),
      ngrok: {
        active: ngrokStatus.active,
        url: ngrokStatus.url,
      },
    });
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

  app.use((_req, res) => {
    res.status(404).json({ message: 'API endpoint not found' });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`RelayDesk backend listening on http://0.0.0.0:${PORT}`);
    void initNgrokFromEnv(PORT);
  });

  const shutdown = async () => {
    await stopNgrokTunnel().catch(() => {});
    httpServer.close(() => {
      process.exit(0);
    });
  };
  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });
}

startServer().catch((err) => {
  console.error('Failed to start backend server:', err);
  process.exit(1);
});
