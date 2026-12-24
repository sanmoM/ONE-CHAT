import type { NavSection, PermissionDefinition, PermissionKey, PlatformRole } from '@/types';

export const ALL_PLATFORM_ROLES: PlatformRole[] = [
  'Workspace Owner',
  'Admin',
  'Manager',
  'Supervisor',
  'Agent',
  'Analyst',
];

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

export const SECTION_PERMISSION_MAP: Partial<Record<NavSection, PermissionKey>> = {
  dashboard: 'dashboard:view',
  inbox: 'inbox:manage',
  channels: 'channels:configure',
  contacts: 'contacts:manage',
  'ai-assistant': 'ai:manage',
  ecommerce: 'ecommerce:manage',
  analytics: 'analytics:export',
  team: 'team:invite',
  widget: 'widget:manage',
  billing: 'billing:manage',
};

export function normalizeClientRole(role: string | undefined): PlatformRole {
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

export function isOwnerClientRole(role: string | undefined): boolean {
  return normalizeClientRole(role) === 'Workspace Owner';
}

export function hasClientPermission(
  role: string | undefined,
  permissions: string[] | undefined,
  required?: PermissionKey
): boolean {
  if (!required) return true;
  if (isOwnerClientRole(role)) return true;
  if (Array.isArray(permissions) && permissions.length > 0) {
    return permissions.includes(required);
  }
  // If permissions array was explicitly sent empty (e.g. Analyst with stripped perms), respect it
  if (Array.isArray(permissions)) {
    return false;
  }
  return false;
}
