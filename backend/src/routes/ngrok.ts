import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import {
  getNgrokStatus,
  startNgrokTunnel,
  stopNgrokTunnel,
} from '../services/ngrokTunnel';

const startTunnelSchema = z.object({
  authtoken: z.string().trim().min(10, 'Invalid ngrok authtoken format').max(512).optional(),
  domain: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9.-]{3,253}$/, 'Enter a valid domain hostname')
    .optional(),
});

export function createNgrokRouter(io: SocketIOServer, port: number): Router {
  const router = Router();

  router.get('/status', requireAuth, (_req, res) => {
    return res.json(getNgrokStatus());
  });

  router.post('/start', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
    const normalizedBody = {
      authtoken:
        typeof rawBody.authtoken === 'string' && rawBody.authtoken.trim()
          ? rawBody.authtoken.trim()
          : undefined,
      domain:
        typeof rawBody.domain === 'string' && rawBody.domain.trim()
          ? rawBody.domain.trim()
          : undefined,
    };

    const parsed = startTunnelSchema.safeParse(normalizedBody);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.issues[0]?.message || 'Invalid ngrok tunnel parameters',
      });
    }

    try {
      const status = await startNgrokTunnel({
        port,
        authtoken: parsed.data.authtoken,
        domain: parsed.data.domain,
      });

      io.emit('ngrok:status', status);
      io.emit('messenger:webhook', {
        kind: 'tunnel',
        ok: true,
        timestamp: new Date().toISOString(),
      });

      return res.json(status);
    } catch (err) {
      const statusCode =
        typeof (err as { statusCode?: unknown })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 500;
      const message = err instanceof Error ? err.message : 'Unable to start ngrok tunnel';
      io.emit('ngrok:status', getNgrokStatus());
      return res.status(statusCode).json({ message, status: getNgrokStatus() });
    }
  });

  router.post('/stop', requireAuth, requireSameOriginOrHeader, async (_req, res) => {
    const status = await stopNgrokTunnel();
    io.emit('ngrok:status', status);
    io.emit('messenger:webhook', {
      kind: 'tunnel',
      ok: false,
      timestamp: new Date().toISOString(),
    });
    return res.json(status);
  });

  return router;
}
