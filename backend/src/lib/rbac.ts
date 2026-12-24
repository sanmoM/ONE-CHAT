export type PlatformRole =
  | 'Workspace Owner'
  | 'Admin'
  | 'Manager'
  | 'Supervisor'
  | 'Agent'
  | 'Analyst';

export const ALL_PLATFORM_ROLES: PlatformRole[] = [
  'Workspace Owner',
  'Admin',
  'Manager',
  'Supervisor',
  'Agent',
  'Analyst',
];

export type PermissionKey =
  | 'dashboard:view'
  | 'inbox:manage'
  | 'contacts:manage'
  | 'channels:configure'
  | 'ai:manage'
  | 'ecommerce:manage'
  | 'analytics:export'
  | 'team:invite'
  | 'users:manage'
  | 'widget:manage'
  | 'billing:manage'
  | 'settings:smtp';

export interface PermissionDefinition {
  id: PermissionKey;
  label: string;
  description: string;
  group: 'Core' | 'Operations' | 'Administration';
}

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  {
    id: 'dashboard:view',
    label: 'Dashboard Overview',
    description: 'View live queue metrics, SLA overview, and channel status cards',
    group: 'Core',
  },
  {
    id: 'inbox:manage',
    label: 'Unified Inbox',
    description: 'Read, reply, assign, tag, and resolve customer conversations',
    group: 'Core',
  },
  {
    id: 'contacts:manage',
    label: 'Contacts & CRM',
    description: 'View, create, edit, and tag customer contact profiles',
    group: 'Core',
  },
  {
    id: 'channels:configure',
    label: 'Channels & Integrations',
    description: 'Connect Messenger, Telegram, WhatsApp, Instagram, and webhook settings',
    group: 'Operations',
  },
  {
    id: 'ai:manage',
    label: 'AI Copilot & Brain',
    description: 'Configure AI replies, knowledge entries, and auto-reply behavior',
    group: 'Operations',
  },
  {
    id: 'ecommerce:manage',
    label: 'Ecommerce & Orders',
    description: 'Manage product catalog, orders, stock levels, and payment history',
    group: 'Operations',
  },
  {
    id: 'analytics:export',
    label: 'Analytics & Reports',
    description: 'View team/channel reports and export CSV analytics data',
    group: 'Operations',
  },
  {
    id: 'team:invite',
    label: 'Team & Agents',
    description: 'Manage routing teams, SLA targets, and agent seat workload limits',
    group: 'Administration',
  },
  {
    id: 'users:manage',
    label: 'Users & Role Permissions',
    description: 'Create login accounts, disable users, and customize role specifications',
    group: 'Administration',
  },
  {
    id: 'widget:manage',
    label: 'Live Chat Widget',
    description: 'Customize the embeddable website chat widget and allowed domains',
    group: 'Administration',
  },
  {
    id: 'billing:manage',
    label: 'Billing & Invoices',
    description: 'View invoices, payment history, and manage subscription plans',
    group: 'Administration',
  },
  {
    id: 'settings:smtp',
    label: 'SMTP, API & Security Settings',
    description: 'Manage SMTP email server, API keys, webhooks, and audit logs',
    group: 'Administration',
  },
];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_CATALOG.map((p) => p.id);

export const DEFAULT_ROLE_PERMISSIONS: Record<PlatformRole, PermissionKey[]> = {
  'Workspace Owner': [...ALL_PERMISSION_KEYS],
  Admin: [
    'dashboard:view',
    'inbox:manage',
    'contacts:manage',
    'channels:configure',
    'ai:manage',
    'ecommerce:manage',
    'analytics:export',
    'team:invite',
    'users:manage',
    'widget:manage',
    'settings:smtp',
  ],
  Manager: [
    'dashboard:view',
    'inbox:manage',
    'contacts:manage',
    'channels:configure',
    'ai:manage',
    'ecommerce:manage',
    'analytics:export',
    'team:invite',
    'widget:manage',
  ],
  Supervisor: [
    'dashboard:view',
    'inbox:manage',
    'contacts:manage',
    'ecommerce:manage',
    'analytics:export',
  ],
  Agent: ['dashboard:view', 'inbox:manage', 'contacts:manage'],
  Analyst: ['dashboard:view', 'analytics:export'],
};

export function normalizeRole(role: string | undefined): PlatformRole {
  const lower = String(role || '').trim().toLowerCase();
  if (lower === 'workspace owner' || lower === 'owner' || lower === 'super admin') {
    return 'Workspace Owner';
  }
  if (lower === 'admin') return 'Admin';
  if (lower === 'manager') return 'Manager';
  if (lower === 'supervisor') return 'Supervisor';
  if (lower === 'analyst') return 'Analyst';
  return 'Agent';
}

export function isOwnerRole(role: string | undefined): boolean {
  return normalizeRole(role) === 'Workspace Owner';
}

export function sanitizePermissionList(input: string[] | undefined): PermissionKey[] {
  if (!Array.isArray(input)) return [];
  const validSet = new Set<string>(ALL_PERMISSION_KEYS);
  const out = new Set<PermissionKey>();
  for (const item of input) {
    if (typeof item === 'string' && validSet.has(item)) {
      out.add(item as PermissionKey);
    }
  }
  return Array.from(out);
}

export function getDefaultPermissionsForRole(role: string | undefined): PermissionKey[] {
  const normalized = normalizeRole(role);
  return [...DEFAULT_ROLE_PERMISSIONS[normalized]];
}

export function hasPermission(
  role: string | undefined,
  permissions: string[] | undefined,
  required: PermissionKey
): boolean {
  if (isOwnerRole(role)) return true;
  if (!Array.isArray(permissions)) return false;
  return permissions.includes(required);
}
