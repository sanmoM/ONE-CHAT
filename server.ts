import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { connectMongoDB, getMongoStatus } from './server/db';
import { verifyBearerSession } from './server/middleware/auth';
import aiRouter from './server/routes/ai';
import authRouter from './server/routes/auth';
import { createAutomationsRouter } from './server/routes/automations';
import billingRouter from './server/routes/billing';
import channelsRouter from './server/routes/channels';
import contactsRouter from './server/routes/contacts';
import { createInboxRouter } from './server/routes/inbox';
import { registerMessengerRoutes } from './server/routes/messenger';
import settingsRouter from './server/routes/settings';
import { createTeamRouter } from './server/routes/team';
import workspacesRouter from './server/routes/workspaces';
import { seedMongoIfEmpty } from './server/store/dataStore';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function isAllowedOrigin(origin: string | undefined, hostHeader?: string): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (hostHeader && parsed.host === hostHeader) {
      return true;
    }
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && appUrl !== 'MY_APP_URL') {
      try {
        if (parsed.host === new URL(appUrl).host) return true;
      } catch {
        // Ignore invalid APP_URL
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

async function startServer() {
  await connectMongoDB();
  await seedMongoIfEmpty();

  const app = express();
  app.set('trust proxy', 1);

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed'));
      },
      credentials: true,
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
      if (
        typeof workspaceId === 'string' &&
        /^[a-zA-Z0-9_-]{2,64}$/.test(workspaceId)
      ) {
        socket.join(`workspace:${workspaceId}`);
      }
    });
  });

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  // Health & DB connectivity endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'relaydesk-api',
      database: getMongoStatus(),
    });
  });

  // Core SaaS REST API (/api/v1/*)
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1', workspacesRouter);
  app.use('/api/v1/channels', channelsRouter);
  app.use('/api/v1/inbox', createInboxRouter(io));
  app.use('/api/v1/contacts', contactsRouter);
  app.use('/api/v1', createTeamRouter(io));
  app.use('/api/v1/ai', aiRouter);
  app.use('/api/v1/automations', createAutomationsRouter(io));
  app.use('/api/v1/billing', billingRouter);
  app.use('/api/v1/settings', settingsRouter);

  // Official Facebook Messenger Webhooks & Management API
  registerMessengerRoutes(app, io, PORT);

  // Return clean JSON 404 for unknown API paths
  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'API endpoint not found' });
  });

  // Vite Middleware (Dev) or Static Dist (Prod)
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        return res.sendFile(indexFile);
      }
      return res.status(404).send('App build not found.');
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`RelayDesk server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
