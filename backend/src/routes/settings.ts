import { Router } from 'express';
import { z } from 'zod';
import { getChannelEntitlements } from '../lib/plans';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';

const router = Router();

const createApiKeySchema = z.object({
  name: z.string().trim().min(2).max(120),
  scopes: z.array(z.string().trim().min(1).max(60)).min(1),
});

const webhookConfigSchema = z.object({
  url: z.string().trim().max(400),
  events: z.array(z.string().trim().min(1).max(80)),
  enabled: z.boolean(),
});

const widgetConfigSchema = z.object({
  brandName: z.string().trim().min(1).max(120),
  logoMark: z.enum(['bubble', 'spark', 'shield', 'bolt']),
  welcomeHeading: z.string().trim().min(1).max(200),
  welcomeSubtext: z.string().trim().max(400),
  accentColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/),
  position: z.enum(['bottom-right', 'bottom-left']),
  requirePreChatEmail: z.boolean(),
  preChatFields: z.object({
    name: z.boolean(),
    email: z.boolean(),
    department: z.boolean(),
  }),
  showAgentAvatars: z.boolean(),
  offlineHeading: z.string().trim().min(1).max(160),
  offlineMessage: z.string().trim().max(600),
  language: z.string().trim().min(2).max(60),
  allowedDomains: z.array(z.string().trim().max(160)),
});

router.get('/developer', requireAuth, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const bundle = await dataStore.getSettingsBundle(workspaceId);
  return res.json(bundle);
});

router.post('/api-keys', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = createApiKeySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid API key request' });
  }
  const workspaceId = getWorkspaceId(req);
  const created = await dataStore.createApiKey(workspaceId, parsed.data);
  await dataStore.addAuditLog(workspaceId, {
    actor: req.auth!.name,
    action: 'Created API key',
    target: `${created.name} (${created.maskedPrefix})`,
    ipAddress: req.ip || '127.0.0.1',
  });
  return res.status(201).json(created);
});

router.delete('/api-keys/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const id = String(req.params.id);
  await dataStore.revokeApiKey(workspaceId, id);
  await dataStore.addAuditLog(workspaceId, {
    actor: req.auth!.name,
    action: 'Revoked API key',
    target: id,
    ipAddress: req.ip || '127.0.0.1',
  });
  return res.json({ ok: true });
});

router.put('/webhooks', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = webhookConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid webhook config' });
  }
  const workspaceId = getWorkspaceId(req);
  const updated = await dataStore.updateWebhookConfig(workspaceId, parsed.data);
  return res.json(updated);
});

router.get('/widget', requireAuth, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const sub = await dataStore.getWorkspaceSubscription(workspaceId);
  const ent = getChannelEntitlements(sub);
  if (!ent.packageActive) {
    return res.status(403).json({
      message: 'No active package found. Activate Scale Pro in Billing to access the Website Live Chat Widget.',
      code: 'NO_ACTIVE_PACKAGE',
      requiredPlan: 'Scale',
    });
  }
  if (!ent.widgetAccess) {
    return res.status(403).json({
      message: 'Website Live Chat Widget is exclusively available on the Scale Pro plan (5,000 BDT/month).',
      code: 'PLAN_UPGRADE_REQUIRED',
      requiredPlan: 'Scale',
      currentPlan: sub.planId,
    });
  }
  const config = await dataStore.getWidgetConfig(workspaceId);
  return res.json(config);
});

router.put('/widget', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const sub = await dataStore.getWorkspaceSubscription(workspaceId);
  const ent = getChannelEntitlements(sub);
  if (!ent.packageActive) {
    return res.status(403).json({
      message: 'No active package found. Activate Scale Pro in Billing to access the Website Live Chat Widget.',
      code: 'NO_ACTIVE_PACKAGE',
      requiredPlan: 'Scale',
    });
  }
  if (!ent.widgetAccess) {
    return res.status(403).json({
      message: 'Website Live Chat Widget is exclusively available on the Scale Pro plan (5,000 BDT/month).',
      code: 'PLAN_UPGRADE_REQUIRED',
      requiredPlan: 'Scale',
      currentPlan: sub.planId,
    });
  }
  const parsed = widgetConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid widget configuration' });
  }
  const updated = await dataStore.updateWidgetConfig(workspaceId, parsed.data);
  await dataStore.addAuditLog(workspaceId, {
    actor: req.auth!.name,
    action: 'Updated Live Chat Widget',
    target: updated.brandName,
    ipAddress: req.ip || '127.0.0.1',
  });
  return res.json(updated);
});

export default router;
