import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { getPlanDefinition } from '../lib/plans';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';

const roleEnum = z.enum([
  'Workspace Owner',
  'Admin',
  'Manager',
  'Supervisor',
  'Agent',
  'Analyst',
]);

const inviteAgentSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  role: roleEnum,
  team: z.string().trim().min(1).max(80),
});

const availabilitySchema = z.object({
  availability: z.enum(['online', 'away', 'offline']),
});

const updateAgentSchema = z.object({
  role: roleEnum.optional(),
  team: z.string().trim().min(1).max(80).optional(),
  maxChats: z.number().int().min(1).max(100).optional(),
  autoAssignEnabled: z.boolean().optional(),
  permissions: z.array(z.string().trim().max(60)).optional(),
});

const createTeamSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(400),
  routingStrategy: z.enum(['Round Robin', 'Load Balanced', 'Manual']),
  slaMinutes: z.number().int().min(1).max(1440),
  memberIds: z.array(z.string().trim().max(64)),
});

const updateTeamSchema = createTeamSchema.extend({
  id: z.string().trim().min(1).max(64),
});

export function createTeamRouter(io: SocketIOServer): Router {
  const router = Router();

  router.get('/agents', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const list = await dataStore.listAgents(workspaceId);
    return res.json(list);
  });

  router.post('/agents/invite', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = inviteAgentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid agent invite' });
    }
    const workspaceId = getWorkspaceId(req);
    const [planId, existingAgents] = await Promise.all([
      dataStore.getWorkspacePlan(workspaceId),
      dataStore.listAgents(workspaceId),
    ]);
    const planDef = getPlanDefinition(planId);
    if (planDef.maxAgents !== null && existingAgents.length >= planDef.maxAgents) {
      return res.status(403).json({
        message: `Your ${planDef.name} plan allows up to ${planDef.maxAgents} agent seats. Upgrade your plan in Billing to add more agents.`,
        code: 'PLAN_LIMIT_REACHED',
      });
    }
    const agent = await dataStore.inviteAgent(workspaceId, parsed.data);
    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Invited team member',
      target: agent.email,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.status(201).json(agent);
  });

  router.patch(
    '/agents/:id/availability',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const parsed = availabilitySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid availability status' });
      }
      const workspaceId = getWorkspaceId(req);
      const updated = await dataStore.updateAgent(workspaceId, String(req.params.id), {
        availability: parsed.data.availability,
      });
      if (!updated) {
        return res.status(404).json({ message: 'Agent not found' });
      }
      io.to(`workspace:${workspaceId}`).emit('agent:availability', {
        agentId: updated.id,
        availability: updated.availability,
      });
      return res.json(updated);
    }
  );

  router.patch('/agents/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = updateAgentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid agent update' });
    }
    const workspaceId = getWorkspaceId(req);
    const updated = await dataStore.updateAgent(workspaceId, String(req.params.id), parsed.data);
    if (!updated) {
      return res.status(404).json({ message: 'Agent not found' });
    }
    return res.json(updated);
  });

  router.get('/teams', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const list = await dataStore.listTeams(workspaceId);
    return res.json(list);
  });

  router.post('/teams', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = createTeamSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid team payload' });
    }
    const workspaceId = getWorkspaceId(req);
    const created = await dataStore.createTeam(workspaceId, parsed.data);
    return res.status(201).json(created);
  });

  router.put('/teams/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = updateTeamSchema.safeParse({ ...req.body, id: String(req.params.id) });
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid team update' });
    }
    const workspaceId = getWorkspaceId(req);
    const updated = await dataStore.updateTeam(workspaceId, parsed.data);
    return res.json(updated);
  });

  return router;
}
