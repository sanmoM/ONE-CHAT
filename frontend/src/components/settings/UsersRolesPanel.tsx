import { useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  useCreateUserMutation,
  useDeleteUserMutation,
  useRolePermissionsQuery,
  useUpdateRolePermissionsMutation,
  useUpdateUserMutation,
  useUsersQuery,
} from '@/hooks/useQueries';
import {
  ALL_PERMISSION_KEYS,
  ALL_PLATFORM_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  isOwnerClientRole,
  PERMISSION_CATALOG,
} from '@/lib/rbac';
import { authApi } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { PermissionDefinition, PermissionKey, PlatformRole, PlatformUser } from '@/types';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ColumnDef, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Drawer } from '@/components/ui/drawer';
import { Input, Select } from '@/components/ui/input';
import { QueryErrorBanner, TableSkeleton } from '@/components/ui/query-state';
import { EmptyState, StatusIndicator } from '@/components/ui/status-indicator';
import { Switch } from '@/components/ui/switch';
import { formatRelativeTime } from '@/lib/utils';

const PERMISSION_GROUPS: Array<PermissionDefinition['group']> = [
  'Core',
  'Operations',
  'Administration',
];

function generateSecurePassword(length = 14): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*';
  const bytes = new Uint8Array(length);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += charset[bytes[i] % charset.length];
  }
  return out;
}

function samePermissions(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((k) => setA.has(k));
}

export function UsersRolesPanel() {
  const { currentUser, setCurrentUserAccess, pushToast } = useAppStore();
  const callerIsOwner = isOwnerClientRole(currentUser.role);

  const usersQuery = useUsersQuery(true);
  const rolePermsQuery = useRolePermissionsQuery(true);

  const createUser = useCreateUserMutation();
  const updateUser = useUpdateUserMutation();
  const deleteUser = useDeleteUserMutation();
  const updateRolePerms = useUpdateRolePermissionsMutation();

  const users = usersQuery.data ?? [];
  const catalog = rolePermsQuery.data?.catalog ?? PERMISSION_CATALOG;
  const serverRoles = rolePermsQuery.data?.roles ?? DEFAULT_ROLE_PERMISSIONS;
  const roleOrder = rolePermsQuery.data?.roleOrder ?? ALL_PLATFORM_ROLES;

  const assignableRoles = useMemo(
    () => (callerIsOwner ? ALL_PLATFORM_ROLES : ALL_PLATFORM_ROLES.filter((r) => r !== 'Workspace Owner')),
    [callerIsOwner]
  );

  const [subTab, setSubTab] = useState<'users' | 'matrix'>('users');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | PlatformRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');

  // Create User Modal State
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<PlatformRole>('Agent');
  const [newActive, setNewActive] = useState(true);
  const [newUseCustom, setNewUseCustom] = useState(false);
  const [newPerms, setNewPerms] = useState<PermissionKey[]>([...DEFAULT_ROLE_PERMISSIONS.Agent]);
  const [createError, setCreateError] = useState('');

  // Edit User Drawer State
  const [editingUser, setEditingUser] = useState<PlatformUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<PlatformRole>('Agent');
  const [editStatus, setEditStatus] = useState<'active' | 'disabled'>('active');
  const [editPassword, setEditPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editUseCustom, setEditUseCustom] = useState(false);
  const [editPerms, setEditPerms] = useState<PermissionKey[]>([]);
  const [editError, setEditError] = useState('');

  // Delete Confirm State
  const [deletingUser, setDeletingUser] = useState<PlatformUser | null>(null);

  // Matrix Draft State (only holds roles with pending edits)
  const [roleDrafts, setRoleDrafts] = useState<Partial<Record<PlatformRole, PermissionKey[]>>>({});
  const [savingRole, setSavingRole] = useState<PlatformRole | null>(null);

  const refreshSelfPermissions = async () => {
    try {
      const me = await authApi.me();
      setCurrentUserAccess(me.role, me.permissions);
    } catch {
      // Ignore transient refresh failure
    }
  };

  const openCreateModal = () => {
    setNewName('');
    setNewEmail('');
    setNewPassword('');
    setShowNewPassword(false);
    setNewRole('Agent');
    setNewActive(true);
    setNewUseCustom(false);
    setNewPerms([...(serverRoles.Agent ?? DEFAULT_ROLE_PERMISSIONS.Agent)]);
    setCreateError('');
    setCreateOpen(true);
  };

  const openEditDrawer = (u: PlatformUser) => {
    setEditingUser(u);
    setEditName(u.name);
    setEditRole(u.role);
    setEditStatus(u.status);
    setEditPassword('');
    setShowEditPassword(false);
    setEditUseCustom(u.useCustomPermissions);
    setEditPerms(
      u.useCustomPermissions
        ? [...u.permissions]
        : [...(serverRoles[u.role] ?? DEFAULT_ROLE_PERMISSIONS[u.role] ?? [])]
    );
    setEditError('');
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    if (newName.trim().length < 2) {
      setCreateError('Full name must be at least 2 characters.');
      return;
    }
    if (!newEmail.trim().includes('@')) {
      setCreateError('Enter a valid email address.');
      return;
    }
    if (newPassword.length < 8) {
      setCreateError('Password must be at least 8 characters.');
      return;
    }

    try {
      await createUser.mutateAsync({
        name: newName.trim(),
        email: newEmail.trim().toLowerCase(),
        password: newPassword,
        role: newRole,
        status: newActive ? 'active' : 'disabled',
        useCustomPermissions: newRole !== 'Workspace Owner' && newUseCustom,
        permissions: newUseCustom ? newPerms : [],
      });
      setCreateOpen(false);
      pushToast({
        title: 'User account created',
        description: `${newName.trim()} can now sign in as ${newRole}.`,
        variant: 'success',
      });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create user account.');
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError('');
    if (editName.trim().length < 2) {
      setEditError('Full name must be at least 2 characters.');
      return;
    }
    if (editPassword && editPassword.length < 8) {
      setEditError('New password must be at least 8 characters.');
      return;
    }

    try {
      await updateUser.mutateAsync({
        id: editingUser.id,
        name: editName.trim(),
        role: editRole,
        status: editStatus,
        ...(editPassword ? { password: editPassword } : {}),
        useCustomPermissions: editRole !== 'Workspace Owner' && editUseCustom,
        permissions: editRole !== 'Workspace Owner' && editUseCustom ? editPerms : [],
      });
      if (editingUser.id === currentUser.id) {
        await refreshSelfPermissions();
      }
      setEditingUser(null);
      pushToast({
        title: 'User updated',
        description: `${editName.trim()}'s role and access permissions saved.`,
        variant: 'success',
      });
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update user account.');
    }
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter, statusFilter]);

  const userColumns: ColumnDef<PlatformUser>[] = [
    {
      key: 'user',
      header: 'User',
      render: (u) => (
        <div className="flex items-center gap-3 min-w-0">
          <Avatar src={u.avatarUrl} name={u.name} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{u.name}</p>
              {u.id === currentUser.id && (
                <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                  (You)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{u.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (u) => (
        <span className="font-medium text-slate-800 dark:text-slate-200">{u.role}</span>
      ),
    },
    {
      key: 'access',
      header: 'Access Spec',
      render: (u) =>
        u.role === 'Workspace Owner' ? (
          <span className="text-xs text-slate-600 dark:text-slate-300">Full Access</span>
        ) : u.useCustomPermissions ? (
          <span className="text-xs font-medium text-blue-700 dark:text-blue-300 tabular-nums">
            Custom ({u.effectivePermissions.length})
          </span>
        ) : (
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Role Default ({u.effectivePermissions.length})
          </span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (u) => (
        <StatusIndicator
          tone={u.status === 'active' ? 'success' : 'neutral'}
          label={u.status === 'active' ? 'Active' : 'Disabled'}
        />
      ),
    },
    {
      key: 'lastLogin',
      header: 'Last Login',
      render: (u) => (
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {u.lastLoginAt ? formatRelativeTime(u.lastLoginAt) : 'Never'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (u) => {
        const lockedForCaller = u.role === 'Workspace Owner' && !callerIsOwner;
        const isSelf = u.id === currentUser.id;
        return (
          <div
            className="inline-flex items-center justify-end gap-1"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={lockedForCaller}
              onClick={() => openEditDrawer(u)}
              aria-label={`Edit ${u.name}`}
              title={lockedForCaller ? 'Only a Workspace Owner can edit this account' : 'Edit user'}
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={lockedForCaller || isSelf}
              onClick={() => setDeletingUser(u)}
              aria-label={`Delete ${u.name}`}
              title={
                isSelf
                  ? 'You cannot delete your own account'
                  : lockedForCaller
                  ? 'Only a Workspace Owner can delete this account'
                  : 'Delete user'
              }
              className="p-1.5 rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-35 disabled:cursor-not-allowed dark:hover:bg-red-950/40 dark:hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        );
      },
    },
  ];

  const getRolePermsList = (role: PlatformRole): PermissionKey[] => {
    if (role === 'Workspace Owner') return [...ALL_PERMISSION_KEYS];
    return roleDrafts[role] ?? serverRoles[role] ?? DEFAULT_ROLE_PERMISSIONS[role] ?? [];
  };

  const isRoleDirty = (role: PlatformRole): boolean => {
    if (role === 'Workspace Owner') return false;
    const draft = roleDrafts[role];
    if (!draft) return false;
    const baseline = serverRoles[role] ?? DEFAULT_ROLE_PERMISSIONS[role] ?? [];
    return !samePermissions(draft, baseline);
  };

  const isRoleLocked = (role: PlatformRole): boolean => {
    if (role === 'Workspace Owner') return true;
    if (role === 'Admin' && !callerIsOwner) return true;
    return false;
  };

  const toggleRolePermission = (role: PlatformRole, perm: PermissionKey) => {
    if (isRoleLocked(role)) return;
    const current = getRolePermsList(role);
    const next = current.includes(perm)
      ? current.filter((p) => p !== perm)
      : [...current, perm];
    setRoleDrafts((prev) => ({ ...prev, [role]: next }));
  };

  const saveRoleSpec = async (role: PlatformRole) => {
    const perms = getRolePermsList(role);
    setSavingRole(role);
    try {
      await updateRolePerms.mutateAsync({ role, permissions: perms });
      setRoleDrafts((prev) => {
        const next = { ...prev };
        delete next[role];
        return next;
      });
      await refreshSelfPermissions();
      pushToast({
        title: `${role} permissions saved`,
        description: `${perms.length} permissions active for ${role}.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Unable to update role permissions',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setSavingRole(null);
    }
  };

  const renderPermissionPicker = (
    selected: PermissionKey[],
    onChange: (next: PermissionKey[]) => void,
    roleForReset: PlatformRole,
    disabled = false
  ) => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {selected.length} of {catalog.length} permissions enabled
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange([...ALL_PERMISSION_KEYS])}
            className="text-xs font-medium text-blue-600 hover:underline disabled:opacity-40 dark:text-blue-400 cursor-pointer"
          >
            Select All
          </button>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onChange([...(serverRoles[roleForReset] ?? DEFAULT_ROLE_PERMISSIONS[roleForReset] ?? [])])
            }
            className="text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
          >
            Reset to {roleForReset} Default
          </button>
        </div>
      </div>

      {PERMISSION_GROUPS.map((group) => {
        const items = catalog.filter((item) => item.group === group);
        if (items.length === 0) return null;
        return (
          <div key={group} className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {group}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {items.map((perm) => {
                const checked = selected.includes(perm.id);
                return (
                  <div
                    key={perm.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 p-2.5 dark:border-slate-800"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        {perm.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                        {perm.description}
                      </p>
                    </div>
                    <Checkbox
                      checked={checked}
                      disabled={disabled}
                      onCheckedChange={(nextChecked) => {
                        if (nextChecked) {
                          onChange(Array.from(new Set([...selected, perm.id])));
                        } else {
                          onChange(selected.filter((k) => k !== perm.id));
                        }
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header & View Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Users & Role Permission Specification
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Create login-ready platform accounts and customize exactly which modules each role or user can access.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setSubTab('users')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                subTab === 'users'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Users ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('matrix')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                subTab === 'matrix'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Role Permissions Spec
            </button>
          </div>
          {subTab === 'users' && (
            <Button size="sm" onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              Create User
            </Button>
          )}
        </div>
      </div>

      {subTab === 'users' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9 h-9 text-xs"
                placeholder="Search name, email, or role..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter users by role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | PlatformRole)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="all">All Roles</option>
                {ALL_PLATFORM_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter users by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'disabled')}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
          </div>

          {usersQuery.isLoading ? (
            <TableSkeleton rows={4} />
          ) : usersQuery.isError ? (
            <QueryErrorBanner error={usersQuery.error} onRetry={() => usersQuery.refetch()} />
          ) : (
            <DataTable
              data={filteredUsers}
              columns={userColumns}
              rowKey={(u) => u.id}
              onRowClick={(u) => {
                if (u.role === 'Workspace Owner' && !callerIsOwner) return;
                openEditDrawer(u);
              }}
              emptyState={
                <EmptyState
                  icon={UserPlus}
                  title="No matching users"
                  description="Create a platform user account or adjust your search filters."
                  action={
                    <Button size="sm" onClick={openCreateModal}>
                      Create User
                    </Button>
                  }
                />
              }
            />
          )}
        </div>
      )}

      {subTab === 'matrix' && (
        <div className="space-y-4">
          {rolePermsQuery.isLoading ? (
            <TableSkeleton rows={6} />
          ) : rolePermsQuery.isError ? (
            <QueryErrorBanner
              error={rolePermsQuery.error}
              onRetry={() => rolePermsQuery.refetch()}
            />
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60">
                    <th className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 min-w-[240px]">
                      Permission Specification
                    </th>
                    {roleOrder.map((role) => {
                      const dirty = isRoleDirty(role);
                      const locked = isRoleLocked(role);
                      return (
                        <th
                          key={role}
                          className="py-3 px-2.5 text-center align-top min-w-[110px]"
                        >
                          <div className="flex flex-col items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                              {role === 'Workspace Owner' ? 'Owner' : role}
                              {locked && <Lock className="h-3 w-3 text-slate-400" />}
                            </span>
                            {dirty ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={savingRole === role}
                                  onClick={() => saveRoleSpec(role)}
                                  className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                                >
                                  <Save className="h-3 w-3" />
                                  {savingRole === role ? '...' : 'Save'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRoleDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[role];
                                      return next;
                                    })
                                  }
                                  aria-label={`Discard ${role} changes`}
                                  className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] font-normal text-slate-400 tabular-nums">
                                {getRolePermsList(role).length}/{catalog.length}
                              </span>
                            )}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {PERMISSION_GROUPS.map((group) => {
                    const groupPerms = catalog.filter((c) => c.group === group);
                    if (groupPerms.length === 0) return null;
                    return [
                      <tr
                        key={`grp_${group}`}
                        className="bg-slate-50/40 dark:bg-slate-900/60"
                      >
                        <td
                          colSpan={roleOrder.length + 1}
                          className="py-1.5 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500"
                        >
                          {group}
                        </td>
                      </tr>,
                      ...groupPerms.map((perm) => (
                        <tr
                          key={perm.id}
                          className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                        >
                          <td className="py-2.5 px-4">
                            <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                              {perm.label}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                              {perm.description}
                            </p>
                          </td>
                          {roleOrder.map((role) => {
                            const locked = isRoleLocked(role);
                            const granted = getRolePermsList(role).includes(perm.id);
                            return (
                              <td key={role} className="py-2.5 px-2.5 text-center">
                                {role === 'Workspace Owner' ? (
                                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 mx-auto" />
                                ) : (
                                  <div className="inline-flex justify-center">
                                    <Checkbox
                                      checked={granted}
                                      disabled={locked}
                                      onCheckedChange={() => toggleRolePermission(role, perm.id)}
                                    />
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      )),
                    ];
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Workspace Owner always retains full platform access. Individual users with custom permissions enabled override their role default above.
          </p>
        </div>
      )}

      {/* Create User Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Platform User"
        description="Add a new login-capable account and assign its role or custom permissions."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {createError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              {createError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Full Name *
              </label>
              <Input
                placeholder="e.g. Nusrat Jahan"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Work Email *
              </label>
              <Input
                type="email"
                placeholder="user@company.com"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Initial Password *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setNewPassword(generateSecurePassword());
                    setShowNewPassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                >
                  <KeyRound className="h-3 w-3" /> Generate
                </button>
              </div>
              <div className="relative">
                <Input
                  type={showNewPassword ? 'text' : 'password'}
                  className="pr-9 font-mono text-xs"
                  placeholder="Min. 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Role
              </label>
              <Select
                value={newRole}
                onChange={(e) => {
                  const r = e.target.value as PlatformRole;
                  setNewRole(r);
                  if (!newUseCustom) {
                    setNewPerms([...(serverRoles[r] ?? DEFAULT_ROLE_PERMISSIONS[r] ?? [])]);
                  }
                }}
              >
                {assignableRoles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 py-2 border-y border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                Account Active
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Allow this user to sign in immediately after creation
              </p>
            </div>
            <Switch checked={newActive} onCheckedChange={setNewActive} />
          </div>

          {newRole !== 'Workspace Owner' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Customize permissions for this user
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Override the default {newRole} permission specification
                  </p>
                </div>
                <Switch
                  checked={newUseCustom}
                  onCheckedChange={(checked) => {
                    setNewUseCustom(checked);
                    if (checked && newPerms.length === 0) {
                      setNewPerms([...(serverRoles[newRole] ?? DEFAULT_ROLE_PERMISSIONS[newRole] ?? [])]);
                    }
                  }}
                />
              </div>

              {newUseCustom && (
                <div className="max-h-64 overflow-y-auto pr-1">
                  {renderPermissionPicker(newPerms, setNewPerms, newRole)}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createUser.isPending}>
              {createUser.isPending ? 'Creating...' : 'Create User'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Edit User Drawer */}
      <Drawer
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={editingUser ? editingUser.name : 'Edit User'}
        description={editingUser ? `${editingUser.email} · Account & RBAC permissions` : undefined}
      >
        {editingUser && (
          <form onSubmit={handleEditSubmit} className="space-y-5">
            {editError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                {editError}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Full Name
              </label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Role
                </label>
                <Select
                  value={editRole}
                  onChange={(e) => {
                    const r = e.target.value as PlatformRole;
                    setEditRole(r);
                    if (r === 'Workspace Owner') {
                      setEditUseCustom(false);
                    }
                  }}
                >
                  {assignableRoles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Account Status
                </label>
                <Select
                  value={editStatus}
                  disabled={editingUser.id === currentUser.id}
                  onChange={(e) => setEditStatus(e.target.value as 'active' | 'disabled')}
                >
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                </Select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Reset Password (optional)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setEditPassword(generateSecurePassword());
                    setShowEditPassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                >
                  <KeyRound className="h-3 w-3" /> Generate
                </button>
              </div>
              <div className="relative">
                <Input
                  type={showEditPassword ? 'text' : 'password'}
                  className="pr-9 font-mono text-xs"
                  placeholder="Leave blank to keep current password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowEditPassword((v) => !v)}
                  aria-label={showEditPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Setting a new password signs out this user&apos;s existing sessions immediately.
              </p>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              {editRole === 'Workspace Owner' ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 flex items-center gap-2">
                  <Lock className="h-4 w-4 text-slate-400 shrink-0" />
                  <span>Workspace Owner accounts always retain full platform permissions.</span>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        Custom Permission Override
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Off = inherits {editRole} role specification automatically
                      </p>
                    </div>
                    <Switch
                      checked={editUseCustom}
                      onCheckedChange={(checked) => {
                        setEditUseCustom(checked);
                        if (checked && editPerms.length === 0) {
                          setEditPerms([
                            ...(serverRoles[editRole] ?? DEFAULT_ROLE_PERMISSIONS[editRole] ?? []),
                          ]);
                        }
                      }}
                    />
                  </div>
                  {editUseCustom && renderPermissionPicker(editPerms, setEditPerms, editRole)}
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={updateUser.isPending}>
                {updateUser.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        )}
      </Drawer>

      {/* Delete User Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deletingUser)}
        onClose={() => setDeletingUser(null)}
        destructive
        confirmLabel="Delete User"
        title={`Delete "${deletingUser?.name ?? ''}"?`}
        description={`This removes ${deletingUser?.email ?? 'this account'} and revokes all active login sessions immediately.`}
        onConfirm={async () => {
          if (!deletingUser) return;
          try {
            await deleteUser.mutateAsync(deletingUser.id);
            pushToast({
              title: 'User deleted',
              description: `${deletingUser.email} removed from platform.`,
              variant: 'success',
            });
            setDeletingUser(null);
          } catch (err) {
            pushToast({
              title: 'Unable to delete user',
              description: err instanceof Error ? err.message : 'Please try again.',
              variant: 'error',
            });
            setDeletingUser(null);
          }
        }}
      />
    </div>
  );
}
