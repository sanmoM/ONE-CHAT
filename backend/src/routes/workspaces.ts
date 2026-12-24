import { Router } from 'express';
import { getWorkspaceId, requireAuth } from '../middleware/auth';
import { dataStore } from '../store/dataStore';

const router = Router();

router.get('/analytics/overview', requireAuth, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const metrics = await dataStore.getDashboardMetrics(workspaceId);
  return res.json(metrics);
});

router.get('/workspaces', requireAuth, async (_req, res) => {
  const workspaces = await dataStore.listWorkspaces();
  return res.json(workspaces);
});

export default router;
