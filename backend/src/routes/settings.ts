import { Router } from 'express';
import { z } from 'zod';
import { getChannelEntitlements } from '../lib/plans';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { sendSmtpTestEmail, validateSafeSmtpHost } from '../services/emailService';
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

const smtpConfigSchema = z.object({
  enabled: z.boolean(),
  host: z.string().trim().max(200),
  port: z.number().int().min(1).max(65535).default(587),
  secure: z.boolean().default(false),
  user: z.string().trim().max(200),
  password: z.string().max(400).optional(),
  clearPassword: z.boolean().optional(),
  fromName: z.string().trim().max(120).default('RelayDesk'),
  fromEmail: z.string().trim().max(200).default(''),
  appPublicUrl: z.string().trim().max(300).default(''),
});

const smtpTestSchema = z.object({
  to: z.string().trim().email('Enter a valid recipient email address for the test email.').max(200),
  host: z.string().trim().max(200).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  secure: z.boolean().optional(),
  user: z.string().trim().max(200).optional(),
  password: z.string().max(400).optional(),
  fromName: z.string().trim().max(120).optional(),
  fromEmail: z.string().trim().max(200).optional(),
});

function canManageSmtp(role: string | undefined): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  return (
    normalized === 'workspace owner' ||
    normalized === 'owner' ||
    normalized === 'admin' ||
    normalized === 'super admin'
  );
}

router.get('/smtp', requireAuth, async (req, res) => {
  if (!canManageSmtp(req.auth?.role)) {
    return res.status(403).json({ message: 'Only workspace owners or admins can view SMTP settings.' });
  }
  const workspaceId = getWorkspaceId(req);
  const config = await dataStore.getSmtpPublicConfig(workspaceId);
  return res.json(config);
});

router.put('/smtp', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  if (!canManageSmtp(req.auth?.role)) {
    return res.status(403).json({ message: 'Only workspace owners or admins can update SMTP settings.' });
  }
  const parsed = smtpConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid SMTP configuration.' });
  }

  const data = parsed.data;
  if (data.fromEmail && !z.string().email().safeParse(data.fromEmail).success) {
    return res.status(400).json({ message: 'Sender email must be a valid email address.' });
  }
  if (data.appPublicUrl) {
    try {
      const u = new URL(data.appPublicUrl);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') {
        return res.status(400).json({ message: 'Public App URL must start with https:// or http://.' });
      }
    } catch {
      return res.status(400).json({ message: 'Enter a valid Public App URL (e.g. https://app.yourdomain.com).' });
    }
  }

  const workspaceId = getWorkspaceId(req);
  const existing = await dataStore.getSmtpConfig(workspaceId);
  const effectivePassword = data.clearPassword
    ? ''
    : data.password && data.password.trim().length > 0
    ? data.password
    : existing.password;

  if (data.host) {
    try {
      await validateSafeSmtpHost(data.host);
    } catch (err) {
      return res.status(400).json({
        message: err instanceof Error ? err.message : 'Invalid SMTP host.',
      });
    }
  }

  if (data.enabled) {
    if (!data.host || !data.user || !effectivePassword) {
      return res.status(400).json({
        message: 'SMTP host, username, and password are required to enable SMTP delivery.',
      });
    }
  }

  const updated = await dataStore.updateSmtpConfig(workspaceId, {
    enabled: data.enabled,
    host: data.host,
    port: data.port,
    secure: data.secure,
    user: data.user,
    password: data.password,
    clearPassword: data.clearPassword,
    fromName: data.fromName,
    fromEmail: data.fromEmail,
    appPublicUrl: data.appPublicUrl,
  });

  await dataStore.addAuditLog(workspaceId, {
    actor: req.auth!.name,
    action: 'Updated SMTP configuration',
    target: updated.host ? `${updated.host}:${updated.port} (${updated.enabled ? 'Enabled' : 'Disabled'})` : 'SMTP cleared',
    ipAddress: req.ip || '127.0.0.1',
  });

  return res.json(updated);
});

router.post('/smtp/test', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  if (!canManageSmtp(req.auth?.role)) {
    return res.status(403).json({ message: 'Only workspace owners or admins can send SMTP test emails.' });
  }
  const parsed = smtpTestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid test email request.' });
  }

  const workspaceId = getWorkspaceId(req);
  const saved = await dataStore.getSmtpConfig(workspaceId);
  const host = (parsed.data.host ?? saved.host).trim();
  const port = parsed.data.port ?? (saved.port || 587);
  const secure = parsed.data.secure ?? (saved.secure || port === 465);
  const user = (parsed.data.user ?? saved.user).trim();
  const password =
    parsed.data.password && parsed.data.password.trim().length > 0
      ? parsed.data.password
      : saved.password;
  const fromName = (parsed.data.fromName ?? saved.fromName).trim() || 'RelayDesk';
  const fromEmail = (parsed.data.fromEmail ?? saved.fromEmail).trim();

  if (!host || !user || !password) {
    return res.status(400).json({
      message: 'Please provide SMTP host, username, and password before sending a test email.',
    });
  }
  if (fromEmail && !z.string().email().safeParse(fromEmail).success) {
    return res.status(400).json({ message: 'Sender email must be a valid email address.' });
  }

  try {
    await sendSmtpTestEmail({
      to: parsed.data.to,
      host,
      port,
      secure,
      user,
      password,
      fromName,
      fromEmail,
    });
    const config = await dataStore.recordSmtpTestResult(workspaceId, { ok: true });
    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Sent SMTP test email',
      target: `${parsed.data.to} via ${host}:${port}`,
      ipAddress: req.ip || '127.0.0.1',
    });
    return res.json({
      ok: true,
      message: `Test email sent successfully to ${parsed.data.to}.`,
      config,
    });
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'SMTP connection failed.';
    const config = await dataStore.recordSmtpTestResult(workspaceId, { ok: false, error: errorMsg });
    return res.status(400).json({
      ok: false,
      message: errorMsg,
      config,
    });
  }
});

export default router;
