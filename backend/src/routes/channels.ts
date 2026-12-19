import { Router } from 'express';
import { z } from 'zod';
import {
  ALL_SOCIAL_CHANNELS,
  checkChannelAllowed,
  getChannelEntitlements,
  getPlanDefinition,
} from '../lib/plans';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';
import type { ChannelType } from '../types';

const router = Router();

const channelTypeEnum = z.enum([
  'whatsapp',
  'instagram',
  'facebook',
  'telegram',
  'tiktok',
  'linkedin',
  'webchat',
]);

const createChannelSchema = z.object({
  type: channelTypeEnum,
  name: z.string().trim().min(2).max(120),
  handle: z.string().trim().min(1).max(120),
  autoAssignTeam: z.string().trim().min(1).max(80),
  oauthConnectedAs: z.string().trim().max(160).optional(),
  platformIdLabel: z.string().trim().max(80).optional(),
  platformIdValue: z.string().trim().max(120).optional(),
  businessAccountId: z.string().trim().max(120).optional(),
  metaAppId: z.string().trim().max(80).optional(),
  verifyTokenHint: z.string().trim().max(120).optional(),
  oauthScopes: z.array(z.string().trim().max(80)).optional(),
  webhookEvents: z.array(z.string().trim().max(80)).optional(),
  metaSuiteLinked: z.boolean().optional(),
});

const updateChannelSchema = z.object({
  status: z.enum(['connected', 'disconnected', 'attention']).optional(),
  handle: z.string().trim().max(120).optional(),
  name: z.string().trim().max(120).optional(),
  autoAssignTeam: z.string().trim().max(80).optional(),
  platformIdValue: z.string().trim().max(120).optional(),
  businessAccountId: z.string().trim().max(120).optional(),
  metaAppId: z.string().trim().max(80).optional(),
  verifyTokenHint: z.string().trim().max(120).optional(),
  webhookUrl: z.string().trim().max(300).optional(),
  oauthConnectedAs: z.string().trim().max(160).optional(),
  webhookHealthy: z.boolean().optional(),
  metaSuiteLinked: z.boolean().optional(),
});

const metaSuiteSchema = z
  .object({
    metaAppId: z.string().trim().max(80).optional().default(''),
    businessPortfolioId: z.string().trim().max(120).optional().default(''),
    verifyTokenHint: z.string().trim().max(120).optional().default(''),
    autoAssignTeam: z
      .string()
      .trim()
      .max(80)
      .optional()
      .transform((val) => val || 'Customer Operations'),
    enableFacebook: z.boolean(),
    facebookPageId: z.string().trim().max(80).optional().default(''),
    facebookPageName: z.string().trim().max(120).optional().default(''),
    enableInstagram: z.boolean(),
    instagramAccountId: z.string().trim().max(120).optional().default(''),
    instagramHandle: z.string().trim().max(120).optional().default(''),
    enableWhatsapp: z.boolean(),
    whatsappPhoneId: z.string().trim().max(120).optional().default(''),
    whatsappDisplayPhone: z.string().trim().max(120).optional().default(''),
  })
  .refine(
    (data) =>
      Boolean(
        data.metaAppId ||
          data.businessPortfolioId ||
          data.whatsappPhoneId ||
          data.whatsappDisplayPhone ||
          data.instagramAccountId ||
          data.instagramHandle ||
          data.facebookPageId ||
          data.facebookPageName
      ),
    {
      message:
        'Enter your Meta App ID or at least one WhatsApp, Instagram, or Messenger account identifier.',
    }
  );

router.get('/', requireAuth, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const sub = await dataStore.getWorkspaceSubscription(workspaceId);
  const ent = getChannelEntitlements(sub);
  if (!ent.packageActive) {
    return res.status(403).json({
      message: 'No active package found. Activate Starter, Growth, or Scale Pro in Billing to access channels.',
      code: 'NO_ACTIVE_PACKAGE',
      entitlements: ent,
    });
  }
  const channels = await dataStore.listChannels(workspaceId);
  return res.json(channels);
});

router.post('/', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = createChannelSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid channel data' });
  }
  const workspaceId = getWorkspaceId(req);
  const [sub, activeSocialTypes] = await Promise.all([
    dataStore.getWorkspaceSubscription(workspaceId),
    dataStore.getActiveSocialChannelTypes(workspaceId),
  ]);
  const check = checkChannelAllowed(sub, parsed.data.type, activeSocialTypes);
  if (!check.allowed) {
    return res.status(403).json({
      message: check.message,
      code: check.code,
      requiredPlan: check.requiredPlan,
    });
  }
  const created = await dataStore.createChannel(workspaceId, parsed.data);
  await dataStore.addAuditLog(workspaceId, {
    actor: req.auth!.name,
    action: `Connected ${created.name}`,
    target: created.handle,
    ipAddress: req.ip || '127.0.0.1',
  });
  return res.status(201).json(created);
});

router.post('/meta-suite', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = metaSuiteSchema.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const pathLabel = firstIssue?.path?.length ? `${firstIssue.path.join('.')}: ` : '';
    return res
      .status(400)
      .json({ message: firstIssue ? `${pathLabel}${firstIssue.message}` : 'Invalid Meta suite config' });
  }
  const workspaceId = getWorkspaceId(req);
  const [sub, activeSocialTypes] = await Promise.all([
    dataStore.getWorkspaceSubscription(workspaceId),
    dataStore.getActiveSocialChannelTypes(workspaceId),
  ]);
  const ent = getChannelEntitlements(sub);
  if (!ent.packageActive || !ent.planId) {
    return res.status(403).json({
      message: 'No active package found. Activate a package in Billing before connecting Meta channels.',
      code: 'NO_ACTIVE_PACKAGE',
    });
  }

  const requestedTypes: ChannelType[] = [];
  if (parsed.data.enableFacebook) requestedTypes.push('facebook');
  if (parsed.data.enableInstagram) requestedTypes.push('instagram');
  if (parsed.data.enableWhatsapp) requestedTypes.push('whatsapp');

  const projected = new Set<ChannelType>(activeSocialTypes);
  for (const t of requestedTypes) {
    if (!ent.allowedChannelTypes.includes(t)) {
      return res.status(403).json({
        message: `${t} is not included in your current ${ent.planName} plan.`,
        code: 'PLAN_UPGRADE_REQUIRED',
        requiredPlan: 'Scale',
      });
    }
    projected.add(t);
  }
  if (ent.maxSocialChannels !== null && projected.size > ent.maxSocialChannels) {
    const nextPlan = ent.planId === 'Starter' ? 'Growth' : 'Scale';
    return res.status(403).json({
      message: `Your ${ent.planName} plan allows up to ${ent.maxSocialChannels} active social channels. Select fewer channels or upgrade to ${getPlanDefinition(nextPlan).name} in Billing.`,
      code: 'PLAN_LIMIT_REACHED',
      requiredPlan: nextPlan,
    });
  }

  const updated = await dataStore.connectMetaSuite(workspaceId, parsed.data);
  return res.json(updated);
});

router.patch('/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = updateChannelSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid channel update' });
  }
  const workspaceId = getWorkspaceId(req);
  const id = String(req.params.id);
  const [sub, allChannels, activeSocialTypes] = await Promise.all([
    dataStore.getWorkspaceSubscription(workspaceId),
    dataStore.listChannels(workspaceId, true),
    dataStore.getActiveSocialChannelTypes(workspaceId),
  ]);
  const ent = getChannelEntitlements(sub);
  if (!ent.packageActive) {
    return res.status(403).json({
      message: 'No active package found. Activate a package in Billing to manage channels.',
      code: 'NO_ACTIVE_PACKAGE',
    });
  }
  const existing = allChannels.find((c) => c.id === id);
  if (!existing) {
    return res.status(404).json({ message: 'Channel not found' });
  }
  const isActivating =
    parsed.data.status !== undefined &&
    parsed.data.status !== 'disconnected' &&
    existing.status === 'disconnected';
  if (isActivating || (ALL_SOCIAL_CHANNELS.includes(existing.type) && !ent.allowedChannelTypes.includes(existing.type) && parsed.data.status !== 'disconnected')) {
    const check = checkChannelAllowed(sub, existing.type, activeSocialTypes);
    if (!check.allowed) {
      return res.status(403).json({
        message: check.message,
        code: check.code,
        requiredPlan: check.requiredPlan,
      });
    }
  }
  const updated = await dataStore.updateChannel(workspaceId, id, parsed.data);
  if (!updated) {
    return res.status(404).json({ message: 'Channel not found' });
  }
  return res.json(updated);
});

router.post('/:id/verify-webhook', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const id = String(req.params.id);
  const [sub, allChannels] = await Promise.all([
    dataStore.getWorkspaceSubscription(workspaceId),
    dataStore.listChannels(workspaceId, true),
  ]);
  const ent = getChannelEntitlements(sub);
  if (!ent.packageActive) {
    return res.status(403).json({
      message: 'No active package found. Activate a package in Billing to verify webhooks.',
      code: 'NO_ACTIVE_PACKAGE',
    });
  }
  const existing = allChannels.find((c) => c.id === id);
  if (!existing) {
    return res.status(404).json({ message: 'Channel not found' });
  }
  if (!ent.allowedChannelTypes.includes(existing.type)) {
    return res.status(403).json({
      message: `This channel requires upgrading to the Scale Pro plan.`,
      code: 'PLAN_UPGRADE_REQUIRED',
      requiredPlan: 'Scale',
    });
  }
  const result = await dataStore.verifyChannelWebhook(workspaceId, id);
  if (!result) {
    return res.status(404).json({ message: 'Channel not found' });
  }
  return res.json(result);
});

export default router;
