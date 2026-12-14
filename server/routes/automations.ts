import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';

const stepSchema = z.object({
  id: z.string().trim().min(1).max(64),
  kind: z.enum(['trigger', 'condition', 'action']),
  title: z.string().trim().min(1).max(160),
  detail: z.string().trim().max(400),
  field: z.string().trim().max(80).optional(),
  operator: z.string().trim().max(40).optional(),
  value: z.string().trim().max(160).optional(),
});

const workflowSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500),
  enabled: z.boolean(),
  channelScope: z.enum([
    'all',
    'whatsapp',
    'instagram',
    'facebook',
    'telegram',
    'tiktok',
    'linkedin',
    'webchat',
  ]),
  executionsCount: z.number().int().min(0),
  lastTriggeredAt: z.string().trim().min(1).max(80),
  steps: z.array(stepSchema),
});

const executionSchema = z.object({
  workflowId: z.string().trim().min(1).max(64),
  workflowName: z.string().trim().min(1).max(160),
  contactName: z.string().trim().min(1).max(120),
  channel: z.enum([
    'whatsapp',
    'instagram',
    'facebook',
    'telegram',
    'tiktok',
    'linkedin',
    'webchat',
  ]),
  status: z.enum(['Executed', 'Skipped', 'Failed']),
  durationMs: z.number().int().min(0).max(60000),
  summary: z.string().trim().max(400),
});

export function createAutomationsRouter(io: SocketIOServer): Router {
  const router = Router();

  router.get('/workflows', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const list = await dataStore.listWorkflows(workspaceId);
    return res.json(list);
  });

  router.put('/workflows/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = workflowSchema.safeParse({ ...req.body, id: String(req.params.id) });
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid workflow payload' });
    }
    const workspaceId = getWorkspaceId(req);
    const saved = await dataStore.saveWorkflow(workspaceId, parsed.data);
    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: `${saved.enabled ? 'Enabled' : 'Updated'} automation workflow`,
      target: saved.name,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json(saved);
  });

  router.get('/executions', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const list = await dataStore.listWorkflowExecutions(workspaceId);
    return res.json(list);
  });

  router.post('/executions', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = executionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid execution entry' });
    }
    const workspaceId = getWorkspaceId(req);
    const created = await dataStore.logWorkflowExecution(workspaceId, parsed.data);
    io.to(`workspace:${workspaceId}`).emit('workflow:executed', { workflowId: created.workflowId });
    return res.status(201).json(created);
  });

  return router;
}
