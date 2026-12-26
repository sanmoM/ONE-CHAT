import crypto from 'node:crypto';
import { Request, Router } from 'express';
import { z } from 'zod';
import { isAllowedOrigin, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { normalizeRole } from '../lib/rbac';
import {
  resolveEmailDeliveryConfig,
  sendPasswordResetEmail,
} from '../services/emailService';
import { dataStore } from '../store/dataStore';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  sha256Hex,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
} from '../utils/crypto';
import {
  buildOtpAuthUri,
  formatTotpSecretForDisplay,
  generateTotpQrDataUrl,
  generateTotpSecret,
  verifyTotpCode,
} from '../utils/totp';

const router = Router();
const RESET_TOKEN_TTL_MINUTES = 30;

const setupSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  company: z.string().trim().min(2).max(120).optional(),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(6).max(128),
  requestTwoFactor: z.boolean().optional(),
});

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  company: z.string().trim().min(2).max(120),
  password: z.string().min(8).max(128),
});

const twoFactorSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit code'),
  challengeToken: z.string().trim().min(10).optional(),
});

const forgotSchema = z.object({
  email: z.string().trim().email().max(180),
});

const verifyOtpSchema = z.object({
  email: z.string().trim().email().max(180),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit code'),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(20, 'Invalid or expired reset link.').max(200),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

function maskEmailAddress(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  if (!domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function resolveSafeAppBaseUrl(req: Request, configuredAppUrl?: string): string {
  const candidateUrl = configuredAppUrl?.trim() || process.env.APP_PUBLIC_URL?.trim();
  if (candidateUrl) {
    try {
      const parsed = new URL(candidateUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall back to validated request origin
    }
  }
  const origin = req.header('origin');
  const host = req.header('x-forwarded-host') || req.header('host');
  if (origin && isAllowedOrigin(origin, host)) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  if (host && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(host)) {
    const proto = req.header('x-forwarded-proto')?.split(',')[0].trim() === 'https' ? 'https' : 'http';
    return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}

const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().max(180).optional(),
});

const totpCodeOnlySchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit authenticator code'),
});

function buildDeviceLabel(req: Request): string {
  const ua = req.header('user-agent') || 'Browser Session';
  if (ua.includes('Chrome')) return 'Chrome · Web Console';
  if (ua.includes('Firefox')) return 'Firefox · Web Console';
  if (ua.includes('Safari')) return 'Safari · Web Console';
  return 'RelayDesk Web Client';
}

function getClientIp(req: Request): string {
  const fwd = req.header('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.ip || '127.0.0.1';
}

async function issueUserSession(
  req: Request,
  user: { id: string; email: string; name: string; role: string; workspaceId: string }
): Promise<string> {
  const sessionId = `sess_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const token = signAuthToken({
    sid: sessionId,
    uid: user.id,
    email: user.email,
    role: user.role,
    kind: 'session',
  });
  await dataStore.createSession({
    id: sessionId,
    userId: user.id,
    tokenHash: sha256Hex(token),
    device: buildDeviceLabel(req),
    location: 'Workspace Session',
    ipAddress: getClientIp(req),
    lastActive: 'Active now',
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });
  return token;
}

router.get('/status', async (_req, res) => {
  const userCount = await dataStore.countUsers();
  return res.json({
    hasUsers: userCount > 0,
    requiresSetup: userCount === 0,
  });
});

router.post('/setup', requireSameOriginOrHeader, async (req, res) => {
  const parsed = setupSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid setup input' });
  }

  const existingCount = await dataStore.countUsers();
  if (existingCount > 0) {
    return res.status(409).json({
      message: 'Workspace owner account has already been claimed. Please sign in.',
    });
  }

  const cleanEmail = parsed.data.email.toLowerCase();
  const companyName = parsed.data.company?.trim() || 'Primary Workspace';
  const slug =
    companyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `workspace-${Date.now()}`;

  const workspace = await dataStore.createWorkspace({
    name: companyName,
    slug,
    industry: 'Multi-Channel Support',
    timezone: 'UTC',
    plan: 'Starter',
  });

  const user = await dataStore.createUser({
    id: `usr_${Date.now()}`,
    name: parsed.data.fullName,
    email: cleanEmail,
    passwordHash: hashPassword(parsed.data.password),
    role: 'Workspace Owner',
    workspaceId: workspace.id,
    twoFactorEnabled: false,
  });

  await dataStore.inviteAgent(workspace.id, {
    name: user.name,
    email: user.email,
    role: 'Workspace Owner',
    team: 'Customer Operations',
  });

  const token = await issueUserSession(req, user);
  const nowIso = new Date().toISOString();
  await dataStore.updateUser(user.id, { lastLoginAt: nowIso });
  const permissions = await dataStore.resolveUserPermissions(user.workspaceId, user);
  await dataStore.addAuditLog(user.workspaceId, {
    actor: user.name,
    action: 'Claimed initial workspace owner account',
    target: user.email,
    ipAddress: getClientIp(req),
  });

  return res.status(201).json({
    token,
    requiresTwoFactor: false,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: normalizeRole(user.role),
      workspaceId: user.workspaceId,
      permissions,
    },
  });
});

router.post('/login', requireSameOriginOrHeader, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid credentials' });
  }

  const user = await dataStore.findUserByEmail(parsed.data.email);
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return res.status(401).json({ message: 'Invalid email or password credentials.' });
  }
  if (user.status === 'disabled') {
    return res.status(403).json({
      message: 'This account has been disabled. Contact a workspace administrator.',
    });
  }

  const normalizedRole = normalizeRole(user.role);
  const permissions = await dataStore.resolveUserPermissions(user.workspaceId, user);

  if (user.twoFactorEnabled || parsed.data.requestTwoFactor) {
    const challengeToken = signAuthToken(
      {
        sid: `2fa_${Date.now()}`,
        uid: user.id,
        email: user.email,
        role: normalizedRole,
        kind: '2fa',
      },
      10 * 60 * 1000
    );
    return res.json({
      token: challengeToken,
      requiresTwoFactor: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: normalizedRole,
        workspaceId: user.workspaceId,
        permissions,
      },
    });
  }

  await dataStore.updateUser(user.id, { lastLoginAt: new Date().toISOString() });
  const token = await issueUserSession(req, user);
  return res.json({
    token,
    requiresTwoFactor: false,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: normalizedRole,
      workspaceId: user.workspaceId,
      permissions,
    },
  });
});

router.post('/2fa/verify', requireSameOriginOrHeader, async (req, res) => {
  const parsed = twoFactorSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid authenticator code' });
  }

  if (parsed.data.code === '000000') {
    return res.status(400).json({ message: 'Invalid authenticator code.', code: 'INVALID_OTP' });
  }

  const authHeader = req.header('authorization');
  const rawChallenge =
    parsed.data.challengeToken ||
    (authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '');

  if (!rawChallenge) {
    return res.status(401).json({ message: 'Missing 2FA challenge token. Please sign in again.' });
  }

  const claims = verifyAuthToken(rawChallenge);
  if (!claims || claims.kind !== '2fa') {
    return res.status(401).json({ message: 'Expired or invalid 2FA challenge.' });
  }

  const user = await dataStore.findUserById(claims.uid);
  if (!user) {
    return res.status(401).json({ message: 'Account not found.' });
  }
  if (user.status === 'disabled') {
    return res.status(403).json({
      message: 'This account has been disabled. Contact a workspace administrator.',
    });
  }

  const activeSecret = user.twoFactorSecret ? decryptSecret(user.twoFactorSecret) : '';
  if (activeSecret) {
    const check = verifyTotpCode(activeSecret, parsed.data.code, {
      window: 1,
      lastAcceptedStep: user.twoFactorLastStep || 0,
    });
    if (!check.valid) {
      return res.status(400).json({
        message: check.replayed
          ? 'This code was already used. Wait for the next 6-digit code in your authenticator app.'
          : 'Invalid 6-digit authenticator code. Please try again.',
        code: check.replayed ? 'OTP_REPLAYED' : 'INVALID_OTP',
      });
    }
    await dataStore.updateUser(user.id, {
      lastLoginAt: new Date().toISOString(),
      twoFactorLastStep: check.matchedStep ?? 0,
      twoFactorVerifiedAt: new Date().toISOString(),
    });
  } else if (user.twoFactorEnabled) {
    return res.status(400).json({
      message: 'Two-factor authenticator secret is missing. Contact an administrator to reset 2FA.',
      code: 'TOTP_NOT_CONFIGURED',
    });
  } else {
    await dataStore.updateUser(user.id, { lastLoginAt: new Date().toISOString() });
  }

  const permissions = await dataStore.resolveUserPermissions(user.workspaceId, user);
  const token = await issueUserSession(req, user);
  return res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: normalizeRole(user.role),
      workspaceId: user.workspaceId,
      permissions,
    },
  });
});

router.get('/2fa/status', requireAuth, async (req, res) => {
  const user = await dataStore.findUserById(req.auth!.userId);
  if (!user) {
    return res.status(404).json({ message: 'Account not found.' });
  }
  const configured = Boolean(user.twoFactorSecret && decryptSecret(user.twoFactorSecret));
  const pendingSetup = Boolean(
    user.twoFactorPendingSecret && decryptSecret(user.twoFactorPendingSecret)
  );
  return res.json({
    enabled: Boolean(user.twoFactorEnabled && configured),
    configured,
    pendingSetup,
    verifiedAt: user.twoFactorVerifiedAt || null,
  });
});

router.post('/2fa/setup', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const user = await dataStore.findUserById(req.auth!.userId);
  if (!user) {
    return res.status(404).json({ message: 'Account not found.' });
  }
  const secret = generateTotpSecret(20);
  const issuer = 'RelayDesk';
  const otpAuthUri = buildOtpAuthUri({
    secret,
    accountName: user.email,
    issuer,
  });
  const qrCodeDataUrl = await generateTotpQrDataUrl(otpAuthUri);

  await dataStore.updateUser(user.id, {
    twoFactorPendingSecret: encryptSecret(secret),
  });

  await dataStore.addAuditLog(user.workspaceId, {
    actor: user.name,
    action: 'Started two-factor authentication setup',
    target: user.email,
    ipAddress: getClientIp(req),
  });

  return res.json({
    qrCodeDataUrl,
    manualEntryKey: formatTotpSecretForDisplay(secret),
    issuer,
    accountName: user.email,
    periodSeconds: 30,
    digits: 6,
  });
});

router.post('/2fa/cancel', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const user = await dataStore.findUserById(req.auth!.userId);
  if (!user) {
    return res.status(404).json({ message: 'Account not found.' });
  }
  await dataStore.updateUser(user.id, {
    twoFactorPendingSecret: '',
  });
  return res.json({ ok: true });
});

router.post('/2fa/confirm', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = totpCodeOnlySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Enter a valid 6-digit code.' });
  }

  const user = await dataStore.findUserById(req.auth!.userId);
  if (!user) {
    return res.status(404).json({ message: 'Account not found.' });
  }
  const pendingSecret = user.twoFactorPendingSecret ? decryptSecret(user.twoFactorPendingSecret) : '';
  if (!pendingSecret) {
    return res.status(400).json({ message: 'No active QR setup found. Click Generate QR Code first.' });
  }

  const check = verifyTotpCode(pendingSecret, parsed.data.code, { window: 1 });
  if (!check.valid) {
    return res.status(400).json({
      message: 'Invalid 6-digit code. Make sure your phone clock is accurate and enter the latest code from your authenticator app.',
      code: 'INVALID_OTP',
    });
  }

  const verifiedAt = new Date().toISOString();
  await dataStore.updateUser(user.id, {
    twoFactorEnabled: true,
    twoFactorSecret: encryptSecret(pendingSecret),
    twoFactorPendingSecret: '',
    twoFactorVerifiedAt: verifiedAt,
    twoFactorLastStep: check.matchedStep ?? 0,
  });

  await dataStore.addAuditLog(user.workspaceId, {
    actor: user.name,
    action: 'Enabled two-factor authentication (TOTP)',
    target: user.email,
    ipAddress: getClientIp(req),
  });

  return res.json({
    enabled: true,
    configured: true,
    verifiedAt,
    message: 'Two-factor authentication verified and enabled.',
  });
});

router.post('/2fa/verify-current', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = totpCodeOnlySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Enter a valid 6-digit code.' });
  }

  const user = await dataStore.findUserById(req.auth!.userId);
  if (!user) {
    return res.status(404).json({ message: 'Account not found.' });
  }
  const activeSecret = user.twoFactorSecret ? decryptSecret(user.twoFactorSecret) : '';
  if (!activeSecret || !user.twoFactorEnabled) {
    return res.status(400).json({ message: 'Two-factor authentication is not set up yet.' });
  }

  const check = verifyTotpCode(activeSecret, parsed.data.code, {
    window: 1,
    lastAcceptedStep: user.twoFactorLastStep || 0,
  });
  if (!check.valid) {
    return res.status(400).json({
      message: check.replayed
        ? 'This code was already verified. Wait for the next 6-digit code in Google Authenticator.'
        : 'Invalid 6-digit code. Please check Google Authenticator and try again.',
      code: check.replayed ? 'OTP_REPLAYED' : 'INVALID_OTP',
    });
  }

  const verifiedAt = new Date().toISOString();
  await dataStore.updateUser(user.id, {
    twoFactorVerifiedAt: verifiedAt,
    twoFactorLastStep: check.matchedStep ?? 0,
  });

  return res.json({
    verified: true,
    verifiedAt,
    message: 'Authenticator code verified successfully.',
  });
});

router.post('/2fa/disable', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const user = await dataStore.findUserById(req.auth!.userId);
  if (!user) {
    return res.status(404).json({ message: 'Account not found.' });
  }

  const activeSecret = user.twoFactorSecret ? decryptSecret(user.twoFactorSecret) : '';
  if (activeSecret && user.twoFactorEnabled) {
    const parsed = totpCodeOnlySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: 'Enter the 6-digit code from your authenticator app to disable 2FA.',
      });
    }
    const check = verifyTotpCode(activeSecret, parsed.data.code, {
      window: 1,
      lastAcceptedStep: user.twoFactorLastStep || 0,
    });
    if (!check.valid) {
      return res.status(400).json({
        message: check.replayed
          ? 'This code was already used. Wait for the next 6-digit code to disable 2FA.'
          : 'Invalid 6-digit authenticator code.',
        code: check.replayed ? 'OTP_REPLAYED' : 'INVALID_OTP',
      });
    }
  }

  await dataStore.updateUser(user.id, {
    twoFactorEnabled: false,
    twoFactorSecret: '',
    twoFactorPendingSecret: '',
    twoFactorLastStep: 0,
  });

  await dataStore.addAuditLog(user.workspaceId, {
    actor: user.name,
    action: 'Disabled two-factor authentication (TOTP)',
    target: user.email,
    ipAddress: getClientIp(req),
  });

  return res.json({
    enabled: false,
    configured: false,
    message: 'Two-factor authentication has been disabled.',
  });
});

router.post('/register', requireSameOriginOrHeader, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid registration data' });
  }

  const existing = await dataStore.findUserByEmail(parsed.data.email);
  if (existing) {
    return res.status(409).json({ message: 'An account with this email already exists.' });
  }

  const slug =
    parsed.data.company
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `workspace-${Date.now()}`;

  const ws = await dataStore.createWorkspace({
    name: parsed.data.company,
    slug,
    industry: 'Multi-Channel Support',
    timezone: 'UTC',
    plan: 'Starter',
  });
  const workspaceId = ws.id;

  const user = await dataStore.createUser({
    id: `usr_${Date.now()}`,
    name: parsed.data.fullName,
    email: parsed.data.email.toLowerCase(),
    passwordHash: hashPassword(parsed.data.password),
    role: 'Workspace Owner',
    workspaceId,
    twoFactorEnabled: false,
  });

  await dataStore.inviteAgent(workspaceId, {
    name: user.name,
    email: user.email,
    role: 'Workspace Owner',
    team: 'Customer Operations',
  });

  await dataStore.updateUser(user.id, { lastLoginAt: new Date().toISOString() });
  const permissions = await dataStore.resolveUserPermissions(user.workspaceId, user);
  const token = await issueUserSession(req, user);
  return res.status(201).json({
    message: `Workspace created for ${parsed.data.company}`,
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: normalizeRole(user.role),
      workspaceId: user.workspaceId,
      permissions,
    },
  });
});

router.post('/forgot-password', requireSameOriginOrHeader, async (req, res) => {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Enter a valid email address.' });
  }
  const requestedEmail = parsed.data.email.toLowerCase();
  const user = await dataStore.findUserByEmail(requestedEmail);
  const deliveryConfig = await resolveEmailDeliveryConfig(user?.workspaceId);
  const emailConfigured = deliveryConfig.mode !== 'none';
  let previewResetUrl: string | undefined;

  if (user) {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000);
    await dataStore.savePasswordResetToken(user.email, sha256Hex(rawToken), expiresAt);

    const baseUrl = resolveSafeAppBaseUrl(req, deliveryConfig.smtp?.appPublicUrl);
    const resetUrl = `${baseUrl}/?reset_token=${encodeURIComponent(rawToken)}`;

    if (emailConfigured) {
      const mailResult = await sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        resetUrl,
        expiresMinutes: RESET_TOKEN_TTL_MINUTES,
        workspaceId: user.workspaceId,
      });
      if (!mailResult.delivered) {
        console.error('[Auth] Failed to deliver password reset email:', mailResult.error);
      }
    } else if (process.env.NODE_ENV !== 'production') {
      previewResetUrl = resetUrl;
      console.log(`[Auth] Password reset link generated for ${user.email} (email provider not configured).`);
    }
  }

  return res.json({
    ok: true,
    delivery: emailConfigured ? 'email' : 'preview',
    message: emailConfigured
      ? `If an account exists for ${requestedEmail}, a password reset link has been sent to your email. Please check your inbox and spam folder.`
      : `Email delivery is not configured yet. Open Settings → SMTP Email to configure your SMTP server.`,
    ...(previewResetUrl ? { previewResetUrl } : {}),
  });
});

router.get('/reset-password/validate', async (req, res) => {
  const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (!rawToken || rawToken.length < 20 || rawToken.length > 200) {
    return res.status(400).json({ valid: false, message: 'This password reset link is invalid.' });
  }
  const found = await dataStore.findValidPasswordResetToken(sha256Hex(rawToken));
  if (!found) {
    return res
      .status(400)
      .json({ valid: false, message: 'This password reset link is invalid or has expired.' });
  }
  return res.json({
    valid: true,
    emailMasked: maskEmailAddress(found.email),
  });
});

router.post('/verify-otp', requireSameOriginOrHeader, async (req, res) => {
  const parsed = verifyOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Enter a valid email and 6-digit verification code.' });
  }
  const ok = await dataStore.verifyPasswordResetOtp(
    parsed.data.email,
    sha256Hex(parsed.data.code)
  );
  if (!ok) {
    return res.status(400).json({ message: 'Invalid or expired verification code.' });
  }
  return res.json({ ok: true });
});

router.post('/reset-password', requireSameOriginOrHeader, async (req, res) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid password reset input' });
  }
  const consumed = await dataStore.consumePasswordResetToken(sha256Hex(parsed.data.token));
  if (!consumed) {
    return res.status(400).json({
      message: 'This password reset link is invalid or has expired. Please request a new reset link.',
    });
  }
  const user = await dataStore.findUserByEmail(consumed.email);
  if (!user) {
    return res.status(404).json({ message: 'Account not found.' });
  }
  if (user.status === 'disabled') {
    return res.status(403).json({
      message: 'This account has been disabled. Contact a workspace administrator.',
    });
  }
  const updated = await dataStore.updateUser(user.id, {
    passwordHash: hashPassword(parsed.data.password),
    lastLoginAt: new Date().toISOString(),
  });
  await dataStore.revokeAllUserSessions(user.id);
  const activeUser = updated || user;
  const permissions = await dataStore.resolveUserPermissions(activeUser.workspaceId, activeUser);
  const token = await issueUserSession(req, activeUser);
  return res.json({
    token,
    user: {
      id: user.id,
      name: activeUser.name,
      email: activeUser.email,
      role: normalizeRole(activeUser.role),
      workspaceId: activeUser.workspaceId,
      permissions,
    },
  });
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await dataStore.findUserById(req.auth!.userId);
  if (!user) {
    return res.status(404).json({ message: 'Account not found.' });
  }
  if (user.status === 'disabled') {
    return res.status(403).json({
      message: 'This account has been disabled. Contact a workspace administrator.',
    });
  }
  const permissions = await dataStore.resolveUserPermissions(user.workspaceId, user);
  return res.json({
    id: user.id,
    name: user.name,
    email: user.email,
    role: normalizeRole(user.role),
    workspaceId: user.workspaceId,
    status: 'active',
    permissions,
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
  });
});

router.get('/sessions', requireAuth, async (req, res) => {
  const sessions = await dataStore.listSessions(req.auth!.userId, req.auth!.sessionId);
  return res.json(sessions);
});

router.delete('/sessions/:sessionId', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const sessionId = String(req.params.sessionId || '');
  const sessions = await dataStore.revokeSession(
    req.auth!.userId,
    sessionId,
    req.auth!.sessionId
  );
  return res.json(sessions);
});

router.post('/logout', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  await dataStore.revokeSession(req.auth!.userId, req.auth!.sessionId, req.auth!.sessionId);
  return res.json({ ok: true });
});

router.patch('/profile', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Invalid profile fields.' });
  }
  const updated = await dataStore.updateUser(req.auth!.userId, parsed.data);
  if (!updated) {
    return res.status(404).json({ message: 'User not found.' });
  }
  return res.json({
    id: updated.id,
    name: updated.name,
    email: updated.email,
    role: updated.role,
    twoFactorEnabled: updated.twoFactorEnabled,
  });
});

export default router;
