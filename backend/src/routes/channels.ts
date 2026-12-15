import { Router } from 'express';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';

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
  const channels = await dataStore.listChannels(workspaceId);
  return res.json(channels);
});

router.post('/', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = createChannelSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid channel data' });
  }
  const workspaceId = getWorkspaceId(req);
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
  const updated = await dataStore.connectMetaSuite(workspaceId, parsed.data);
  return res.json(updated);
});

router.patch('/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = updateChannelSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid channel update' });
  }
  const workspaceId = getWorkspaceId(req);
  const updated = await dataStore.updateChannel(workspaceId, String(req.params.id), parsed.data);
  if (!updated) {
    return res.status(404).json({ message: 'Channel not found' });
  }
  return res.json(updated);
});

router.post('/:id/verify-webhook', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const result = await dataStore.verifyChannelWebhook(workspaceId, String(req.params.id));
  if (!result) {
    return res.status(404).json({ message: 'Channel not found' });
  }
  return res.json(result);
});

export default router;
