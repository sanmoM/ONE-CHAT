import { Router } from 'express';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';

const router = Router();

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120),
  industry: z.string().trim().min(2).max(120),
  timezone: z.string().trim().min(2).max(80),
  plan: z.enum(['Starter', 'Growth', 'Scale']),
});

router.get('/analytics/overview', requireAuth, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const metrics = await dataStore.getDashboardMetrics(workspaceId);
  return res.json(metrics);
});

router.get('/workspaces', requireAuth, async (_req, res) => {
  const workspaces = await dataStore.listWorkspaces();
  return res.json(workspaces);
});

router.post('/workspaces', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = createWorkspaceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid workspace payload' });
  }
  const created = await dataStore.createWorkspace(parsed.data);
  await dataStore.addAuditLog(created.id, {
    actor: req.auth!.name,
    action: 'Created workspace',
    target: created.name,
    ipAddress: req.ip || '127.0.0.1',
  });
  return res.status(201).json(created);
});

export default router;
