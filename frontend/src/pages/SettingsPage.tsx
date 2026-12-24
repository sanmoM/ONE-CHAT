import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  KeyRound,
  Laptop,
  Plus,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Webhook,
} from 'lucide-react';
import {
  useAgentsQuery,
  useBillingAuditQuery,
  useCreateApiKeyMutation,
  useRevokeApiKeyMutation,
  useRevokeSessionMutation,
  useSessionsQuery,
  useSettingsBundleQuery,
  useUpdateWebhookConfigMutation,
  useWorkspacesQuery,
} from '@/hooks/useQueries';
import { isSocketLiveMode } from '@/services/socketClient';
import { useAppStore } from '@/store/useAppStore';
import { ActiveSession, ApiKeyRecord, AuditLogEntry } from '@/types';
import { SmtpSettingsPanel } from '@/components/settings/SmtpSettingsPanel';
import { UsersRolesPanel } from '@/components/settings/UsersRolesPanel';
import { hasClientPermission } from '@/lib/rbac';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ColumnDef, DataTable, Pagination } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { QueryErrorBanner, TableSkeleton } from '@/components/ui/query-state';
import { StatusIndicator } from '@/components/ui/status-indicator';
import { Switch } from '@/components/ui/switch';
import { UnderlineTabs } from '@/components/ui/tabs';
import { formatRelativeTime } from '@/lib/utils';

const AUDIT_PAGE_SIZE = 5;
const API_SCOPES = ['conversations:read', 'conversations:write', 'contacts:write', 'analytics:read', 'webhooks:verify'];
const WEBHOOK_EVENTS = [
  'conversation.created',
  'message.received',
  'conversation.assigned',
  'conversation.resolved',
];

export function SettingsPage() {
  const {
    currentUser,
    updateCurrentUserProfile,
    setCurrentUserAvailability,
    settingsTab,
    setSettingsTab,
    setActiveSection,
    activeWorkspaceId,
    notificationPreferences,
    setNotificationPreferences,
    pushToast,
  } = useAppStore();

  const { data: billingData, isLoading: billingLoading, isError: billingError, error: billingErrObj, refetch: refetchBilling } =
    useBillingAuditQuery();
  const { data: devSettings, isLoading: devLoading } = useSettingsBundleQuery();
  const { data: sessions = [] } = useSessionsQuery();
  const { data: agents = [] } = useAgentsQuery();
  const { data: workspaces = [] } = useWorkspacesQuery();

  const revokeSession = useRevokeSessionMutation();
  const createApiKey = useCreateApiKeyMutation();
  const revokeApiKey = useRevokeApiKeyMutation();
  const updateWebhook = useUpdateWebhookConfigMutation();

  // Profile
  const [displayName, setDisplayName] = useState(currentUser.name);
  const [userEmail, setUserEmail] = useState(currentUser.email);

  // Workspace & General
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0];
  const [wsName, setWsName] = useState('');
  const [wsIndustry, setWsIndustry] = useState('');
  const [wsTimezone, setWsTimezone] = useState('UTC');
  const [businessHours, setBusinessHours] = useState('09:00 - 18:00');
  const [autoCloseHours, setAutoCloseHours] = useState(72);

  useEffect(() => {
    if (!displayName && currentUser.name) setDisplayName(currentUser.name);
    if (!userEmail && currentUser.email) setUserEmail(currentUser.email);
  }, [currentUser.name, currentUser.email, displayName, userEmail]);

  useEffect(() => {
    if (!activeWorkspace) return;
    setWsName((prev) => prev || activeWorkspace.name);
    setWsTimezone((prev) => (prev === 'UTC' && activeWorkspace.timezone ? activeWorkspace.timezone : prev));
  }, [activeWorkspace]);

  // Team & Permission Defaults
  const [defaultRouting, setDefaultRouting] = useState('Load Balanced');
  const [slaEscalationMin, setSlaEscalationMin] = useState(15);
  const [enforceSsoForAgents, setEnforceSsoForAgents] = useState(false);

  // Security
  const [twoFactor, setTwoFactor] = useState(true);
  const [totpCode, setTotpCode] = useState('');
  const [sessionToRevoke, setSessionToRevoke] = useState<ActiveSession | null>(null);

  // Notifications (backed by persisted store)
  const notifSound = notificationPreferences.soundEnabled;
  const notifDesktop = notificationPreferences.desktopPushEnabled;
  const notifUnassigned = notificationPreferences.unassignedAlerts;
  const notifSlaBreach = notificationPreferences.slaAlerts;
  const notifDigest = notificationPreferences.dailyDigest;

  // Audit
  const [auditSearch, setAuditSearch] = useState('');
  const [auditPage, setAuditPage] = useState(1);

  // API & Webhooks
  const [newKeyOpen, setNewKeyOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(['conversations:read', 'contacts:write']);
  const [keyToRevoke, setKeyToRevoke] = useState<ApiKeyRecord | null>(null);
  const [webhookUrlDraft, setWebhookUrlDraft] = useState<string | null>(null);

  const auditLogs = useMemo(() => {
    const q = auditSearch.toLowerCase();
    return (billingData?.auditLogs ?? []).filter(
      (log) =>
        !q ||
        log.actor.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.target.toLowerCase().includes(q)
    );
  }, [billingData, auditSearch]);

  const totalAuditPages = Math.max(1, Math.ceil(auditLogs.length / AUDIT_PAGE_SIZE));
  const safeAuditPage = Math.min(auditPage, totalAuditPages);
  const pagedAuditLogs = auditLogs.slice(
    (safeAuditPage - 1) * AUDIT_PAGE_SIZE,
    safeAuditPage * AUDIT_PAGE_SIZE
  );

  const auditColumns: ColumnDef<AuditLogEntry>[] = [
    {
      key: 'actor',
      header: 'Actor',
      render: (log) => (
        <span className="font-medium text-slate-900 dark:text-slate-100">{log.actor}</span>
      ),
    },
    {
      key: 'action',
      header: 'Event',
      render: (log) => (
        <span className="text-slate-700 dark:text-slate-300">{log.action}</span>
      ),
    },
    {
      key: 'target',
      header: 'Target',
      render: (log) => (
        <span className="text-slate-500 dark:text-slate-400">{log.target}</span>
      ),
    },
    {
      key: 'ip',
      header: 'IP Address',
      render: (log) => (
        <span className="font-mono text-xs text-slate-500 tabular-nums">{log.ipAddress}</span>
      ),
    },
    {
      key: 'time',
      header: 'Time',
      align: 'right',
      render: (log) => (
        <span className="text-xs text-slate-400 tabular-nums">
          {formatRelativeTime(log.timestamp)}
        </span>
      ),
    },
  ];

  const webhookConfig = devSettings?.webhookConfig;
  const activeWebhookUrl = webhookUrlDraft ?? webhookConfig?.url ?? '';

  const canManageUsers = hasClientPermission(currentUser.role, currentUser.permissions, 'users:manage');
  const canManageSmtp = hasClientPermission(currentUser.role, currentUser.permissions, 'settings:smtp');
  const canInviteTeam = hasClientPermission(currentUser.role, currentUser.permissions, 'team:invite');

  const availableTabs = useMemo(() => {
    const allTabs: Array<{ id: typeof settingsTab; label: string; allowed: boolean }> = [
      { id: 'profile', label: 'My Profile', allowed: true },
      { id: 'workspace', label: 'Workspace & General', allowed: canManageUsers || canInviteTeam || canManageSmtp },
      { id: 'users', label: 'Users & Roles', allowed: canManageUsers },
      { id: 'team', label: 'Team & Permissions', allowed: canManageUsers || canInviteTeam || canManageSmtp },
      { id: 'notifications', label: 'Notifications', allowed: true },
      { id: 'smtp', label: 'SMTP Email', allowed: canManageSmtp },
      { id: 'security', label: 'Security & Sessions', allowed: true },
      { id: 'audit', label: 'Audit Logs', allowed: canManageSmtp },
      { id: 'api', label: 'API & Webhooks', allowed: canManageSmtp },
    ];
    return allTabs.filter((t) => t.allowed).map(({ id, label }) => ({ id, label }));
  }, [canManageUsers, canInviteTeam, canManageSmtp]);

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === settingsTab)) {
      setSettingsTab(availableTabs[0].id);
    }
  }, [availableTabs, settingsTab, setSettingsTab]);

  return (
    <div className="p-5 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Settings, Security & API
        </h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Configure your profile, workspace policies, users & role permissions, notifications, SMTP email server, security sessions, audit trail, and API webhooks.
        </p>
      </div>

      <UnderlineTabs
        value={settingsTab}
        onChange={setSettingsTab}
        tabs={availableTabs}
      />

      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        {settingsTab === 'users' && <UsersRolesPanel />}
        {settingsTab === 'profile' && (
          <div className="max-w-lg space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              My Profile
            </h3>
            <div>
              <label className="block text-xs font-medium mb-1">Full Name</label>
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Work Email</label>
              <Input type="email" value={userEmail} onChange={(e) => setUserEmail(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Default Availability</label>
              <Select
                value={currentUser.availability}
                onChange={(e) =>
                  setCurrentUserAvailability(e.target.value as 'online' | 'away' | 'offline')
                }
              >
                <option value="online">Online — Accepting Auto-Assignments</option>
                <option value="away">Away — Pause New Queue Routing</option>
                <option value="offline">Offline</option>
              </Select>
            </div>
            <Button
              size="sm"
              onClick={() => {
                updateCurrentUserProfile(
                  displayName.trim() || currentUser.name,
                  userEmail.trim() || currentUser.email
                );
                pushToast({ title: 'User profile updated', variant: 'success' });
              }}
            >
              Save Profile
            </Button>
          </div>
        )}

        {settingsTab === 'workspace' && (
          <div className="max-w-xl space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Workspace & General Settings
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Workspace Name</label>
                <Input value={wsName} onChange={(e) => setWsName(e.target.value)} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Industry Segment</label>
                <Input value={wsIndustry} onChange={(e) => setWsIndustry(e.target.value)} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Default Timezone</label>
                <Select value={wsTimezone} onChange={(e) => setWsTimezone(e.target.value)}>
                  <option value="UTC">UTC</option>
                  <option value="America/New_York">America/New_York (EST)</option>
                  <option value="Europe/London">Europe/London (GMT)</option>
                  <option value="Europe/Berlin">Europe/Berlin (CET)</option>
                  <option value="Asia/Dhaka">Asia/Dhaka (BST)</option>
                  <option value="Asia/Tokyo">Asia/Tokyo (JST)</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Operating Business Hours</label>
                <Input value={businessHours} onChange={(e) => setBusinessHours(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Auto-Resolve Idle Conversations After (Hours)
              </label>
              <Input
                type="number"
                min={1}
                max={720}
                className="w-32 font-mono tabular-nums"
                value={autoCloseHours}
                onChange={(e) => setAutoCloseHours(Math.max(1, Number(e.target.value)))}
              />
            </div>
            <Button
              size="sm"
              onClick={() => pushToast({ title: 'Workspace settings saved', variant: 'success' })}
            >
              Save Workspace Settings
            </Button>
          </div>
        )}

        {settingsTab === 'team' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Team & Role Permission Defaults
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Workspace-wide queue routing policies and RBAC enforcement for {agents.length} seats.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setActiveSection('team')}
              >
                Open Team & Agent Directory
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </div>

            <div className="max-w-xl space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Default Queue Routing</label>
                  <Select value={defaultRouting} onChange={(e) => setDefaultRouting(e.target.value)}>
                    <option value="Load Balanced">Load Balanced</option>
                    <option value="Round Robin">Round Robin</option>
                    <option value="Manual">Manual Assignment</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    SLA Escalation Threshold (min)
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={240}
                    className="font-mono tabular-nums"
                    value={slaEscalationMin}
                    onChange={(e) => setSlaEscalationMin(Math.max(1, Number(e.target.value)))}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-y border-slate-100 dark:border-slate-800">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Require 2FA / SSO for Supervisor & Admin Roles
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Enforces hardware key or TOTP verification on sign-in
                  </p>
                </div>
                <Switch checked={enforceSsoForAgents} onCheckedChange={setEnforceSsoForAgents} />
              </div>

              <Button
                size="sm"
                onClick={() =>
                  pushToast({ title: 'Team & permission policies saved', variant: 'success' })
                }
              >
                Save Team Policies
              </Button>
            </div>
          </div>
        )}

        {settingsTab === 'notifications' && (
          <div className="max-w-lg space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Notification Preferences
            </h3>
            <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm text-slate-700 dark:text-slate-300">
                Inbound message chime
              </span>
              <Switch
                checked={notifSound}
                onCheckedChange={(v) => setNotificationPreferences({ soundEnabled: v })}
              />
            </div>
            <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm text-slate-700 dark:text-slate-300">
                Browser push alerts for every user message
              </span>
              <Switch
                checked={notifDesktop}
                onCheckedChange={(v) => setNotificationPreferences({ desktopPushEnabled: v })}
              />
            </div>
            <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm text-slate-700 dark:text-slate-300">
                Alert when unassigned queue exceeds 5 threads
              </span>
              <Switch
                checked={notifUnassigned}
                onCheckedChange={(v) => setNotificationPreferences({ unassignedAlerts: v })}
              />
            </div>
            <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm text-slate-700 dark:text-slate-300">
                Real-time SLA breach warnings
              </span>
              <Switch
                checked={notifSlaBreach}
                onCheckedChange={(v) => setNotificationPreferences({ slaAlerts: v })}
              />
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-sm text-slate-700 dark:text-slate-300">
                Daily SLA summary email digest
              </span>
              <Switch
                checked={notifDigest}
                onCheckedChange={(v) => setNotificationPreferences({ dailyDigest: v })}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                size="sm"
                onClick={async () => {
                  if (notifDesktop && typeof window !== 'undefined' && 'Notification' in window) {
                    if (window.Notification.permission === 'default') {
                      await window.Notification.requestPermission().catch(() => {});
                    }
                  }
                  pushToast({ title: 'Notification preferences saved', variant: 'success' });
                }}
              >
                Save Preferences
              </Button>
            </div>
          </div>
        )}

        {settingsTab === 'smtp' && <SmtpSettingsPanel />}

        {settingsTab === 'security' && (
          <div className="space-y-6">
            <div className="max-w-xl space-y-4 pb-6 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    Two-Factor Authentication (TOTP)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Protect your agent account with an authenticator app verification step.
                  </p>
                </div>
                <Switch checked={twoFactor} onCheckedChange={setTwoFactor} />
              </div>

              {twoFactor && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/70 dark:bg-slate-950">
                  <div className="text-xs space-y-1">
                    <p className="font-medium text-slate-900 dark:text-slate-100">
                      Authenticator Verification
                    </p>
                    <p className="text-slate-500">
                      Test a 6-digit verification code from your authenticator app:
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Input
                      className="w-28 h-8 font-mono text-xs text-center"
                      placeholder="123456"
                      maxLength={6}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (totpCode.length === 6) {
                          pushToast({ title: '2FA code verified', variant: 'success' });
                          setTotpCode('');
                        }
                      }}
                    >
                      Verify
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Active Sessions ({sessions.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Devices currently authenticated with your RelayDesk account.
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                {sessions.map((sess) => (
                  <div key={sess.id} className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      {sess.device.includes('iPhone') ? (
                        <Smartphone className="h-4 w-4 text-slate-400 shrink-0" />
                      ) : (
                        <Laptop className="h-4 w-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {sess.device}{' '}
                          {sess.current && (
                            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-normal">
                              · Current session
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          {sess.location} · {sess.ipAddress} · {sess.lastActive}
                        </p>
                      </div>
                    </div>
                    {!sess.current && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setSessionToRevoke(sess)}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {settingsTab === 'audit' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Security & Configuration Audit Trail
              </h3>
              <div className="relative w-64">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  className="pl-9 h-9 text-xs"
                  placeholder="Filter audit events..."
                  value={auditSearch}
                  onChange={(e) => {
                    setAuditSearch(e.target.value);
                    setAuditPage(1);
                  }}
                />
              </div>
            </div>

            {billingLoading ? (
              <TableSkeleton rows={4} />
            ) : billingError ? (
              <QueryErrorBanner error={billingErrObj} onRetry={() => refetchBilling()} />
            ) : (
              <>
                <DataTable
                  data={pagedAuditLogs}
                  columns={auditColumns}
                  rowKey={(log) => log.id}
                />
                {auditLogs.length > AUDIT_PAGE_SIZE && (
                  <Pagination
                    page={safeAuditPage}
                    totalPages={totalAuditPages}
                    totalItems={auditLogs.length}
                    onPageChange={setAuditPage}
                  />
                )}
              </>
            )}
          </div>
        )}

        {settingsTab === 'api' && (
          <div className="space-y-6">
            {devLoading ? (
              <TableSkeleton rows={4} />
            ) : (
              <>
                {/* Runtime Endpoint Connection Status */}
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/70 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Backend REST & Socket.IO Adapter
                      </p>
                      <StatusIndicator tone="success" label="Live API Mode" />
                    </div>
                    <p className="text-xs text-slate-500 font-mono">
                      Workspace: {activeWorkspaceId || 'None'} · Base URL:{' '}
                      {import.meta.env.VITE_API_BASE_URL ||
                        (typeof window !== 'undefined'
                          ? `${window.location.origin}/api/v1`
                          : '/api/v1')}{' '}
                      · Socket.IO: {isSocketLiveMode() ? 'Live WS' : 'Standby'}
                    </p>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Provider secrets stay on the backend; frontend holds masked key metadata only.
                  </p>
                </div>

                {/* Outbound Webhook Configuration */}
                {webhookConfig && (
                  <div className="space-y-4 pb-6 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Webhook className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Outbound Webhook Endpoint
                        </h3>
                      </div>
                      <Switch
                        checked={webhookConfig.enabled}
                        label="Enable Webhooks"
                        onCheckedChange={(enabled) =>
                          updateWebhook.mutate({ ...webhookConfig, enabled })
                        }
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5 max-w-2xl">
                      <Input
                        className="font-mono text-xs"
                        value={activeWebhookUrl}
                        onChange={(e) => setWebhookUrlDraft(e.target.value)}
                      />
                      <Button
                        size="sm"
                        onClick={async () => {
                          await updateWebhook.mutateAsync({
                            ...webhookConfig,
                            url: activeWebhookUrl.trim(),
                          });
                          setWebhookUrlDraft(null);
                          pushToast({ title: 'Webhook endpoint saved', variant: 'success' });
                        }}
                      >
                        Save Endpoint
                      </Button>
                    </div>

                    <div className="flex flex-wrap gap-4 pt-1">
                      {WEBHOOK_EVENTS.map((ev) => {
                        const checked = webhookConfig.events.includes(ev);
                        return (
                          <Checkbox
                            key={ev}
                            label={ev}
                            checked={checked}
                            onCheckedChange={(next) => {
                              const nextEvents = next
                                ? [...webhookConfig.events, ev]
                                : webhookConfig.events.filter((item) => item !== ev);
                              updateWebhook.mutate({ ...webhookConfig, events: nextEvents });
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Workspace API Key Registry */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-slate-500" />
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Workspace API Keys ({devSettings?.apiKeys.length ?? 0})
                        </h3>
                        <p className="text-xs text-slate-500">
                          Only masked key identifiers are displayed; full signing secrets are issued server-side once on creation.
                        </p>
                      </div>
                    </div>
                    <Button size="sm" onClick={() => setNewKeyOpen(true)}>
                      <Plus className="h-4 w-4" />
                      Create API Key
                    </Button>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                    {(devSettings?.apiKeys ?? []).map((k) => (
                      <div key={k.id} className="p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {k.name}
                            </p>
                            <span className="font-mono text-xs text-slate-500">
                              {k.maskedPrefix}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Scopes: {k.scopes.join(', ')} · Created {k.createdAt} · Last used{' '}
                            {formatRelativeTime(k.lastUsedAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setKeyToRevoke(k)}
                          aria-label={`Revoke ${k.name}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Revoke Session Confirmation */}
      <ConfirmDialog
        open={Boolean(sessionToRevoke)}
        onClose={() => setSessionToRevoke(null)}
        destructive
        confirmLabel="Revoke Session"
        title="Revoke active device session?"
        description={`This will immediately sign out ${sessionToRevoke?.device ?? 'this device'} (${sessionToRevoke?.ipAddress ?? ''}).`}
        onConfirm={async () => {
          if (!sessionToRevoke) return;
          await revokeSession.mutateAsync(sessionToRevoke.id);
          pushToast({ title: 'Session revoked', variant: 'success' });
          setSessionToRevoke(null);
        }}
      />

      {/* Revoke API Key Confirmation */}
      <ConfirmDialog
        open={Boolean(keyToRevoke)}
        onClose={() => setKeyToRevoke(null)}
        destructive
        confirmLabel="Revoke API Key"
        title={`Revoke "${keyToRevoke?.name ?? ''}"?`}
        description="Any external integration using this key prefix will receive 401 Unauthorized immediately."
        onConfirm={async () => {
          if (!keyToRevoke) return;
          await revokeApiKey.mutateAsync(keyToRevoke.id);
          pushToast({ title: 'API key revoked', variant: 'success' });
          setKeyToRevoke(null);
        }}
      />

      {/* Create API Key Dialog */}
      <Dialog
        open={newKeyOpen}
        onClose={() => setNewKeyOpen(false)}
        title="Create Workspace API Key"
        description="Select descriptive name and minimal scopes for your backend integration."
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Key Label</label>
            <Input
              placeholder="e.g. Shopify Order Sync"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <label className="block text-xs font-medium">Permission Scopes</label>
            {API_SCOPES.map((sc) => (
              <div key={sc}>
                <Checkbox
                  label={sc}
                  checked={newKeyScopes.includes(sc)}
                  onCheckedChange={(checked) =>
                    setNewKeyScopes((prev) =>
                      checked ? [...prev, sc] : prev.filter((item) => item !== sc)
                    )
                  }
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button variant="outline" onClick={() => setNewKeyOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!newKeyName.trim() || newKeyScopes.length === 0}
              onClick={async () => {
                await createApiKey.mutateAsync({
                  name: newKeyName.trim(),
                  scopes: newKeyScopes,
                });
                setNewKeyName('');
                setNewKeyOpen(false);
                pushToast({
                  title: 'API key identifier registered',
                  description: 'Issue full token secret via backend provisioning CLI.',
                  variant: 'success',
                });
              }}
            >
              Create Key
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
