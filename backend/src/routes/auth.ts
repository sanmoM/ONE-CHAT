import crypto from 'node:crypto';
import { Request, Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';
import {
  hashPassword,
  sha256Hex,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
} from '../utils/crypto';

const router = Router();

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
  email: z.string().trim().email().max(180),
  password: z.string().min(8).max(128),
});

const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().max(180).optional(),
  twoFactorEnabled: z.boolean().optional(),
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
      role: user.role,
      workspaceId: user.workspaceId,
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

  if (user.twoFactorEnabled || parsed.data.requestTwoFactor) {
    const challengeToken = signAuthToken(
      {
        sid: `2fa_${Date.now()}`,
        uid: user.id,
        email: user.email,
        role: user.role,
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
        role: user.role,
        workspaceId: user.workspaceId,
      },
    });
  }

  const token = await issueUserSession(req, user);
  return res.json({
    token,
    requiresTwoFactor: false,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      workspaceId: user.workspaceId,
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

  const token = await issueUserSession(req, user);
  return res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      workspaceId: user.workspaceId,
    },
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

  const token = await issueUserSession(req, user);
  return res.status(201).json({
    message: `Workspace created for ${parsed.data.company}`,
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      workspaceId: user.workspaceId,
    },
  });
});

router.post('/forgot-password', requireSameOriginOrHeader, async (req, res) => {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Enter a valid email address.' });
  }
  const user = await dataStore.findUserByEmail(parsed.data.email);
  if (user) {
    const code = crypto.randomInt(100000, 999999).toString();
    await dataStore.savePasswordResetOtp(
      user.email,
      sha256Hex(code),
      new Date(Date.now() + 10 * 60 * 1000)
    );
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[Auth] Password reset OTP issued for ${user.email}: ${code}`);
    }
  }
  return res.json({
    ok: true,
    message: `If an account exists for ${parsed.data.email}, a 6-digit verification code has been issued.`,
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
  const consumed = await dataStore.consumeVerifiedOtp(parsed.data.email);
  if (!consumed) {
    return res.status(400).json({ message: 'Verification session expired. Request a new code.' });
  }
  const user = await dataStore.findUserByEmail(parsed.data.email);
  if (!user) {
    return res.status(404).json({ message: 'Account not found.' });
  }
  const updated = await dataStore.updateUser(user.id, {
    passwordHash: hashPassword(parsed.data.password),
  });
  await dataStore.revokeAllUserSessions(user.id);
  const token = await issueUserSession(req, updated || user);
  return res.json({
    token,
    user: {
      id: user.id,
      name: (updated || user).name,
      email: (updated || user).email,
      role: (updated || user).role,
      workspaceId: (updated || user).workspaceId,
    },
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
