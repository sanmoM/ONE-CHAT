import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  ALL_PLATFORM_ROLES,
  isOwnerRole,
  normalizeRole,
  PERMISSION_CATALOG,
  type PlatformRole,
  sanitizePermissionList,
} from '../lib/rbac';
import {
  getWorkspaceId,
  requireAuth,
  requirePermission,
  requireSameOriginOrHeader,
} from '../middleware/auth';
import { dataStore, type StoredUser } from '../store/dataStore';
import { hashPassword } from '../utils/crypto';

const router = Router();

const roleEnum = z.enum([
  'Workspace Owner',
  'Admin',
  'Manager',
  'Supervisor',
  'Agent',
  'Analyst',
]);

const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
  email: z.string().trim().email('Enter a valid email address.').max(180),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(200),
  role: roleEnum,
  status: z.enum(['active', 'disabled']).default('active'),
  useCustomPermissions: z.boolean().default(false),
  permissions: z.array(z.string().trim().max(80)).default([]),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  role: roleEnum.optional(),
  status: z.enum(['active', 'disabled']).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(200).optional(),
  useCustomPermissions: z.boolean().optional(),
  permissions: z.array(z.string().trim().max(80)).optional(),
});

const updateRolePermsSchema = z.object({
  permissions: z.array(z.string().trim().max(80)),
});

async function toPublicUser(workspaceId: string, u: StoredUser) {
  const effectivePermissions = await dataStore.resolveUserPermissions(workspaceId, u);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: normalizeRole(u.role),
    workspaceId: u.workspaceId,
    status: u.status === 'disabled' ? 'disabled' : 'active',
    useCustomPermissions: Boolean(u.useCustomPermissions) && !isOwnerRole(u.role),
    permissions: Array.isArray(u.permissions) ? sanitizePermissionList(u.permissions) : [],
    effectivePermissions,
    lastLoginAt: u.lastLoginAt || '',
    twoFactorEnabled: Boolean(u.twoFactorEnabled),
    avatarUrl: u.avatarUrl || '',
  };
}

router.get('/users', requireAuth, requirePermission('users:manage'), async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const users = await dataStore.listUsersByWorkspace(workspaceId);
  const publicUsers = await Promise.all(users.map((u) => toPublicUser(workspaceId, u)));
  return res.json(publicUsers);
});

router.post(
  '/users',
  requireAuth,
  requireSameOriginOrHeader,
  requirePermission('users:manage'),
  async (req, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid user details.' });
    }

    const data = parsed.data;
    const workspaceId = getWorkspaceId(req);
    const callerIsOwner = isOwnerRole(req.auth!.role);

    if (data.role === 'Workspace Owner' && !callerIsOwner) {
      return res.status(403).json({
        message: 'Only a Workspace Owner can assign the Workspace Owner role.',
      });
    }

    const existing = await dataStore.findUserByEmail(data.email);
    if (existing) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    const cleanCustomPerms = data.useCustomPermissions
      ? sanitizePermissionList(data.permissions)
      : [];

    const user = await dataStore.createUser({
      id: `usr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      name: data.name,
      email: data.email.toLowerCase(),
      passwordHash: hashPassword(data.password),
      role: data.role,
      workspaceId,
      status: data.status,
      useCustomPermissions: !isOwnerRole(data.role) && data.useCustomPermissions,
      permissions: cleanCustomPerms,
      lastLoginAt: '',
      twoFactorEnabled: false,
    });

    // Also add matching Agent seat record so created users appear in Inbox assignment/Team lists
    try {
      const existingAgents = await dataStore.listAgents(workspaceId);
      const alreadyAgent = existingAgents.some(
        (a) => a.email.toLowerCase() === user.email.toLowerCase()
      );
      if (!alreadyAgent) {
        const effectivePerms = await dataStore.resolveUserPermissions(workspaceId, user);
        const createdAgent = await dataStore.inviteAgent(workspaceId, {
          name: user.name,
          email: user.email,
          role: data.role,
          team: 'Customer Operations',
        });
        await dataStore.updateAgent(workspaceId, createdAgent.id, {
          permissions: effectivePerms,
        });
      }
    } catch {
      // Keep user creation succeeding even if agent list sync fails
    }

    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Created user account',
      target: `${user.email} (${data.role})`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.status(201).json(await toPublicUser(workspaceId, user));
  }
);

router.patch(
  '/users/:id',
  requireAuth,
  requireSameOriginOrHeader,
  requirePermission('users:manage'),
  async (req, res) => {
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid user update.' });
    }

    const workspaceId = getWorkspaceId(req);
    const targetId = String(req.params.id);
    const target = await dataStore.findUserById(targetId);
    if (!target || target.workspaceId !== workspaceId) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const callerIsOwner = isOwnerRole(req.auth!.role);
    const targetIsOwner = isOwnerRole(target.role);

    if (targetIsOwner && !callerIsOwner) {
      return res.status(403).json({
        message: 'Only a Workspace Owner can modify a Workspace Owner account.',
      });
    }
    if (parsed.data.role === 'Workspace Owner' && !callerIsOwner) {
      return res.status(403).json({
        message: 'Only a Workspace Owner can promote a user to Workspace Owner.',
      });
    }
    if (target.id === req.auth!.userId && parsed.data.status === 'disabled') {
      return res.status(400).json({ message: 'You cannot disable your own account.' });
    }

    // Prevent removing/disabling the last active Workspace Owner
    if (
      targetIsOwner &&
      ((parsed.data.role && parsed.data.role !== 'Workspace Owner') ||
        parsed.data.status === 'disabled')
    ) {
      const wsUsers = await dataStore.listUsersByWorkspace(workspaceId);
      const otherActiveOwners = wsUsers.filter(
        (u) => u.id !== target.id && isOwnerRole(u.role) && u.status !== 'disabled'
      );
      if (otherActiveOwners.length === 0) {
        return res.status(400).json({
          message: 'At least one active Workspace Owner account must remain.',
        });
      }
    }

    const nextRole = parsed.data.role ? normalizeRole(parsed.data.role) : normalizeRole(target.role);
    const patch: Parameters<typeof dataStore.updateUser>[1] = {};
    if (parsed.data.name !== undefined) patch.name = parsed.data.name;
    if (parsed.data.role !== undefined) patch.role = nextRole;
    if (parsed.data.status !== undefined) patch.status = parsed.data.status;
    if (parsed.data.password && parsed.data.password.length >= 8) {
      patch.passwordHash = hashPassword(parsed.data.password);
    }
    if (nextRole === 'Workspace Owner') {
      patch.useCustomPermissions = false;
      patch.permissions = [];
    } else {
      if (parsed.data.useCustomPermissions !== undefined) {
        patch.useCustomPermissions = parsed.data.useCustomPermissions;
      }
      if (parsed.data.permissions !== undefined) {
        patch.permissions = sanitizePermissionList(parsed.data.permissions);
      }
    }

    const updated = await dataStore.updateUser(target.id, patch);
    if (!updated) {
      return res.status(404).json({ message: 'User not found.' });
    }

    // Revoke existing sessions immediately if disabled or password reset
    if (parsed.data.status === 'disabled' || parsed.data.password) {
      await dataStore.revokeAllSessionsForUser(updated.id);
    }

    // Sync role/permissions to matching Agent record
    try {
      const agents = await dataStore.listAgents(workspaceId);
      const matchingAgent = agents.find(
        (a) => a.email.toLowerCase() === updated.email.toLowerCase()
      );
      if (matchingAgent) {
        const effectivePerms = await dataStore.resolveUserPermissions(workspaceId, updated);
        await dataStore.updateAgent(workspaceId, matchingAgent.id, {
          role: nextRole,
          permissions: effectivePerms,
        });
      }
    } catch {
      // Non-fatal sync
    }

    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Updated user role & permissions',
      target: `${updated.email} (${nextRole}${updated.status === 'disabled' ? ' · Disabled' : ''})`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json(await toPublicUser(workspaceId, updated));
  }
);

router.delete(
  '/users/:id',
  requireAuth,
  requireSameOriginOrHeader,
  requirePermission('users:manage'),
  async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const targetId = String(req.params.id);
    const target = await dataStore.findUserById(targetId);
    if (!target || target.workspaceId !== workspaceId) {
      return res.status(404).json({ message: 'User not found.' });
    }
    if (target.id === req.auth!.userId) {
      return res.status(400).json({ message: 'You cannot delete your own account.' });
    }
    if (isOwnerRole(target.role) && !isOwnerRole(req.auth!.role)) {
      return res.status(403).json({
        message: 'Only a Workspace Owner can delete a Workspace Owner account.',
      });
    }
    if (isOwnerRole(target.role)) {
      const wsUsers = await dataStore.listUsersByWorkspace(workspaceId);
      const otherOwners = wsUsers.filter((u) => u.id !== target.id && isOwnerRole(u.role));
      if (otherOwners.length === 0) {
        return res.status(400).json({
          message: 'At least one Workspace Owner account must remain.',
        });
      }
    }

    const ok = await dataStore.deleteUser(workspaceId, target.id);
    if (!ok) {
      return res.status(404).json({ message: 'User not found.' });
    }

    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Deleted user account',
      target: target.email,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ ok: true });
  }
);

router.get('/roles/permissions', requireAuth, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const roles = await dataStore.getRolePermissions(workspaceId);
  return res.json({
    catalog: PERMISSION_CATALOG,
    roles,
    roleOrder: ALL_PLATFORM_ROLES,
  });
});

router.put(
  '/roles/:role/permissions',
  requireAuth,
  requireSameOriginOrHeader,
  requirePermission('users:manage'),
  async (req, res) => {
    const rawRole = decodeURIComponent(String(req.params.role || ''));
    if (!ALL_PLATFORM_ROLES.includes(rawRole as PlatformRole)) {
      return res.status(400).json({ message: 'Invalid role name.' });
    }
    const role = rawRole as PlatformRole;
    if (role === 'Workspace Owner') {
      return res.status(400).json({
        message: 'Workspace Owner always retains full platform permissions.',
      });
    }
    if (role === 'Admin' && !isOwnerRole(req.auth!.role)) {
      return res.status(403).json({
        message: 'Only a Workspace Owner can customize Admin permissions.',
      });
    }
    const parsed = updateRolePermsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid permissions payload.' });
    }
    const workspaceId = getWorkspaceId(req);
    const updated = await dataStore.updateRolePermissions(
      workspaceId,
      role,
      parsed.data.permissions
    );

    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Updated role permission specification',
      target: `${role} (${updated[role].length} permissions)`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({
      catalog: PERMISSION_CATALOG,
      roles: updated,
      roleOrder: ALL_PLATFORM_ROLES,
    });
  }
);

export default router;
