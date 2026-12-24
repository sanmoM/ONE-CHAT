import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Check, Plus, Search, ShieldCheck, UserPlus, Users } from 'lucide-react';
import {
  useAgentsQuery,
  useCreateTeamMutation,
  useInviteAgentMutation,
  useTeamsQuery,
  useUpdateAgentAvailabilityMutation,
  useUpdateAgentDetailsMutation,
  useUpdateTeamMutation,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import { Agent, AgentAvailability, AgentRole, Team } from '@/types';
import { Avatar, AvatarGroup } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ColumnDef, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Drawer } from '@/components/ui/drawer';
import { Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState, StatusIndicator } from '@/components/ui/status-indicator';
import { Switch } from '@/components/ui/switch';
import { UnderlineTabs } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

const ALL_ROLES: AgentRole[] = [
  'Workspace Owner',
  'Admin',
  'Manager',
  'Supervisor',
  'Agent',
  'Analyst',
];

const PERMISSION_CATALOG: Array<{ id: string; label: string; description: string }> = [
  { id: 'inbox:manage', label: 'Manage Unified Inbox', description: 'Reply, resolve, assign, and tag customer threads' },
  { id: 'channels:configure', label: 'Configure Channels', description: 'Connect OAuth accounts, webhooks, and live chat widget' },
  { id: 'team:invite', label: 'Invite & Manage Agents', description: 'Add seats, adjust workload limits, and organize teams' },
  { id: 'analytics:export', label: 'Analytics & Reports', description: 'View performance KPIs and export CSV reports' },
  { id: 'billing:manage', label: 'Subscription & Billing', description: 'Change plans, payment methods, and view invoices' },
];

const ROLE_MATRIX: Array<{
  capability: string;
  access: Record<AgentRole, boolean>;
}> = [
  {
    capability: 'Reply & manage assigned inbox conversations',
    access: { 'Workspace Owner': true, Admin: true, Manager: true, Supervisor: true, Agent: true, Analyst: false },
  },
  {
    capability: 'View team queues, reassign threads & manage SLA',
    access: { 'Workspace Owner': true, Admin: true, Manager: true, Supervisor: true, Agent: false, Analyst: false },
  },
  {
    capability: 'Configure channels & AI copilot',
    access: { 'Workspace Owner': true, Admin: true, Manager: true, Supervisor: false, Agent: false, Analyst: false },
  },
  {
    capability: 'View analytics dashboards & export reports',
    access: { 'Workspace Owner': true, Admin: true, Manager: true, Supervisor: true, Agent: false, Analyst: true },
  },
  {
    capability: 'Invite agents, edit teams & assign permissions',
    access: { 'Workspace Owner': true, Admin: true, Manager: true, Supervisor: false, Agent: false, Analyst: false },
  },
  {
    capability: 'Manage workspace billing, plans & ownership transfer',
    access: { 'Workspace Owner': true, Admin: false, Manager: false, Supervisor: false, Agent: false, Analyst: false },
  },
];

const inviteSchema = z.object({
  name: z.string().min(2, 'Enter teammate name'),
  email: z.string().email('Enter a valid email address'),
  role: z.enum(['Workspace Owner', 'Admin', 'Manager', 'Supervisor', 'Agent', 'Analyst']),
  team: z.string().min(2, 'Select a team'),
});

const teamSchema = z.object({
  name: z.string().min(2, 'Enter team name'),
  description: z.string().min(4, 'Provide a short team scope'),
  routingStrategy: z.enum(['Round Robin', 'Load Balanced', 'Manual']),
  slaMinutes: z.number().min(1).max(1440),
});

export function TeamPage() {
  const { data: agents = [] } = useAgentsQuery();
  const { data: teams = [] } = useTeamsQuery();
  const inviteAgent = useInviteAgentMutation();
  const updateAvailability = useUpdateAgentAvailabilityMutation();
  const updateAgentDetails = useUpdateAgentDetailsMutation();
  const createTeam = useCreateTeamMutation();
  const updateTeam = useUpdateTeamMutation();
  const pushToast = useAppStore((s) => s.pushToast);
  const setActiveSection = useAppStore((s) => s.setActiveSection);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);

  const [activeTab, setActiveTab] = useState<'agents' | 'teams' | 'permissions'>('agents');
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState<'all' | AgentRole>('all');

  const [inviteOpen, setInviteOpen] = useState(false);
  const [createTeamOpen, setCreateTeamOpen] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);

  // Local edits for Agent Profile Drawer
  const selectedAgent = agents.find((a) => a.id === selectedAgentId) ?? null;
  const [agentDraft, setAgentDraft] = useState<{
    role: AgentRole;
    team: string;
    maxChats: number;
    autoAssignEnabled: boolean;
    permissions: string[];
  } | null>(null);

  // Local edits for Team Details Drawer
  const selectedTeam = teams.find((t) => t.id === selectedTeamId) ?? null;
  const [teamDraft, setTeamDraft] = useState<Team | null>(null);

  const openAgentProfile = (agent: Agent) => {
    setSelectedAgentId(agent.id);
    setAgentDraft({
      role: agent.role,
      team: agent.team,
      maxChats: agent.maxChats,
      autoAssignEnabled: agent.autoAssignEnabled ?? true,
      permissions: [...agent.permissions],
    });
  };

  const openTeamDetails = (team: Team) => {
    setSelectedTeamId(team.id);
    setTeamDraft({ ...team, memberIds: [...team.memberIds] });
  };

  const inviteForm = useForm<z.infer<typeof inviteSchema>>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { name: '', email: '', role: 'Agent', team: 'Customer Operations' },
  });

  const teamForm = useForm<z.infer<typeof teamSchema>>({
    resolver: zodResolver(teamSchema),
    defaultValues: {
      name: '',
      description: '',
      routingStrategy: 'Load Balanced',
      slaMinutes: 15,
    },
  });

  const handleInvite = inviteForm.handleSubmit(async (values) => {
    await inviteAgent.mutateAsync({
      name: values.name,
      email: values.email,
      role: values.role as AgentRole,
      team: values.team,
    });
    setInviteOpen(false);
    inviteForm.reset();
    pushToast({
      title: 'Team invitation sent',
      description: `${values.name} added as ${values.role}.`,
      variant: 'success',
    });
  });

  const handleCreateTeam = teamForm.handleSubmit(async (values) => {
    const created = await createTeam.mutateAsync({
      name: values.name,
      description: values.description,
      routingStrategy: values.routingStrategy,
      slaMinutes: Number(values.slaMinutes),
      memberIds: [],
    });
    setCreateTeamOpen(false);
    teamForm.reset();
    openTeamDetails(created);
    pushToast({
      title: 'Team created',
      description: `${created.name} is ready for member assignment.`,
      variant: 'success',
    });
  });

  const teamNames = useMemo(() => {
    const set = new Set([...teams.map((t) => t.name), ...agents.map((a) => a.team)]);
    const list = Array.from(set).filter(Boolean);
    return list.length > 0 ? list : ['Customer Operations'];
  }, [teams, agents]);

  const visibleAgents = useMemo(() => {
    const q = search.toLowerCase();
    return agents.filter((a) => {
      const matchesTeam = teamFilter === 'all' || a.team === teamFilter;
      const matchesRole = roleFilter === 'all' || a.role === roleFilter;
      const matchesQuery =
        !q ||
        a.name.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.team.toLowerCase().includes(q);
      return matchesTeam && matchesRole && matchesQuery;
    });
  }, [agents, search, teamFilter, roleFilter]);

  const agentColumns: ColumnDef<Agent>[] = [
    {
      key: 'agent',
      header: 'Agent',
      render: (ag) => (
        <div className="flex items-center gap-3">
          <Avatar src={ag.avatarUrl} name={ag.name} size="sm" />
          <div className="min-w-0">
            <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{ag.name}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{ag.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role & Team',
      render: (ag) => (
        <div>
          <p className="font-medium text-slate-800 dark:text-slate-200">{ag.role}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{ag.team}</p>
        </div>
      ),
    },
    {
      key: 'availability',
      header: 'Availability',
      render: (ag) => (
        <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-2">
          <select
            aria-label={`Availability for ${ag.name}`}
            value={ag.availability}
            onChange={(e) =>
              updateAvailability.mutate({
                agentId: ag.id,
                availability: e.target.value as AgentAvailability,
              })
            }
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium capitalize text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="online">Online</option>
            <option value="away">Away</option>
            <option value="offline">Offline</option>
          </select>
        </div>
      ),
    },
    {
      key: 'load',
      header: 'Workload',
      align: 'right',
      render: (ag) => {
        const pct = ag.maxChats > 0 ? Math.min(100, Math.round((ag.activeChats / ag.maxChats) * 100)) : 0;
        return (
          <div className="inline-flex flex-col items-end gap-1 min-w-[92px]">
            <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
              {ag.activeChats} / {ag.maxChats}
            </span>
            <div className="w-20 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={cn(
                  'h-full rounded-full transition-all',
                  pct >= 85 ? 'bg-amber-500' : 'bg-blue-600 dark:bg-blue-500'
                )}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: 'response',
      header: 'Avg Response',
      align: 'right',
      render: (ag) => (
        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
          {ag.avgResponseMinutes ? `${ag.avgResponseMinutes.toFixed(1)}m` : '—'}
        </span>
      ),
    },
    {
      key: 'csat',
      header: 'CSAT',
      align: 'right',
      render: (ag) => (
        <span className="font-mono tabular-nums font-medium text-emerald-600 dark:text-emerald-400">
          {ag.csatScore.toFixed(1)}%
        </span>
      ),
    },
  ];

  const teamColumns: ColumnDef<Team>[] = [
    {
      key: 'team',
      header: 'Team',
      render: (t) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">{t.name}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">{t.description}</p>
        </div>
      ),
    },
    {
      key: 'members',
      header: 'Members',
      render: (t) => {
        const members = agents.filter((a) => t.memberIds.includes(a.id));
        return members.length > 0 ? (
          <div className="flex items-center gap-2.5">
            <AvatarGroup
              items={members.map((m) => ({ name: m.name, src: m.avatarUrl }))}
              max={4}
            />
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {members.length} assigned
            </span>
          </div>
        ) : (
          <span className="text-xs text-slate-400">No members yet</span>
        );
      },
    },
    {
      key: 'routing',
      header: 'Routing Strategy',
      render: (t) => (
        <StatusIndicator
          tone={t.routingStrategy === 'Manual' ? 'neutral' : 'info'}
          label={t.routingStrategy}
        />
      ),
    },
    {
      key: 'sla',
      header: 'First Response SLA',
      align: 'right',
      render: (t) => (
        <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
          {t.slaMinutes} min
        </span>
      ),
    },
  ];

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Team & Agent Management
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Organize routing teams, balance agent seat capacity, and configure workspace role permissions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" size="sm" onClick={() => setCreateTeamOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Team
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSettingsTab('users');
              setActiveSection('settings');
            }}
          >
            <ShieldCheck className="h-4 w-4" />
            Users & Roles
          </Button>
          <Button
            size="sm"
            onClick={() => {
              inviteForm.setValue('team', teamNames[0] || 'Customer Operations');
              setInviteOpen(true);
            }}
          >
            <UserPlus className="h-4 w-4" />
            Invite Agent
          </Button>
        </div>
      </div>

      <UnderlineTabs
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'agents', label: `Agents (${agents.length})` },
          { id: 'teams', label: `Teams (${teams.length})` },
          { id: 'permissions', label: 'Role Permissions Matrix' },
        ]}
      />

      {activeTab === 'agents' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9 h-9 text-xs"
                placeholder="Search agent name or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | AgentRole)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="all">All Roles</option>
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by team"
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="all">All Teams</option>
                {teamNames.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <DataTable
            data={visibleAgents}
            columns={agentColumns}
            rowKey={(ag) => ag.id}
            onRowClick={openAgentProfile}
            emptyState={
              <EmptyState
                icon={Users}
                title="No matching agents"
                description="Adjust your role, team, or search filters to view teammates."
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearch('');
                      setRoleFilter('all');
                      setTeamFilter('all');
                    }}
                  >
                    Reset Filters
                  </Button>
                }
              />
            }
          />
        </div>
      )}

      {activeTab === 'teams' && (
        <DataTable
          data={teams}
          columns={teamColumns}
          rowKey={(t) => t.id}
          onRowClick={openTeamDetails}
          emptyState={
            <EmptyState
              icon={Users}
              title="No teams configured"
              description="Create a routing team to distribute inbound social conversations by SLA."
              action={
                <Button size="sm" onClick={() => setCreateTeamOpen(true)}>
                  Create First Team
                </Button>
              }
            />
          }
        />
      )}

      {activeTab === 'permissions' && (
        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Role Permissions Matrix
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Default RBAC baseline across all 6 workspace roles. Click any agent in the Agents tab to customize individual grants.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5 font-medium">Capability</th>
                  {ALL_ROLES.map((role) => (
                    <th key={role} className="py-3 px-3 font-medium text-center whitespace-nowrap">
                      {role}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {ROLE_MATRIX.map((row) => (
                  <tr key={row.capability} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-5 text-slate-700 dark:text-slate-300">{row.capability}</td>
                    {ALL_ROLES.map((r) => (
                      <td key={r} className="py-3 px-3 text-center">
                        {row.access[r] ? (
                          <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 mx-auto" />
                        ) : (
                          <span className="text-slate-300 dark:text-slate-700">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Agent Profile, Workload & Permissions Drawer */}
      <Drawer
        open={Boolean(selectedAgent && agentDraft)}
        onClose={() => {
          setSelectedAgentId(null);
          setAgentDraft(null);
        }}
        title={selectedAgent ? selectedAgent.name : 'Agent Profile'}
        description={selectedAgent ? `${selectedAgent.email} · Seat & permission settings` : undefined}
      >
        {selectedAgent && agentDraft && (
          <div className="space-y-6">
            <div className="flex items-center gap-3.5 pb-4 border-b border-slate-100 dark:border-slate-800">
              <Avatar src={selectedAgent.avatarUrl} name={selectedAgent.name} size="lg" />
              <div className="grid grid-cols-3 gap-4 flex-1 text-center">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-2.5 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500">Active Chats</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {selectedAgent.activeChats}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-2.5 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500">Avg FRT</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {selectedAgent.avgResponseMinutes ? `${selectedAgent.avgResponseMinutes}m` : '—'}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-2.5 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500">CSAT</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {selectedAgent.csatScore.toFixed(1)}%
                  </p>
                </div>
              </div>
            </div>

            {/* Role & Team */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Role
                </label>
                <Select
                  value={agentDraft.role}
                  onChange={(e) =>
                    setAgentDraft({ ...agentDraft, role: e.target.value as AgentRole })
                  }
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Primary Team
                </label>
                <Select
                  value={agentDraft.team}
                  onChange={(e) => setAgentDraft({ ...agentDraft, team: e.target.value })}
                >
                  {teamNames.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {/* Workload Management */}
            <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Workload Management
              </h4>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Concurrent Chat Cap
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Maximum open threads routed simultaneously
                  </p>
                </div>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  className="w-20 text-right font-mono tabular-nums"
                  value={agentDraft.maxChats}
                  onChange={(e) =>
                    setAgentDraft({ ...agentDraft, maxChats: Math.max(0, Number(e.target.value)) })
                  }
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Auto-Assignment Eligible
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Include agent in round-robin & load-balanced queues
                  </p>
                </div>
                <Switch
                  checked={agentDraft.autoAssignEnabled}
                  onCheckedChange={(autoAssignEnabled) =>
                    setAgentDraft({ ...agentDraft, autoAssignEnabled })
                  }
                />
              </div>
            </div>

            {/* Assign Permissions */}
            <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Assign Granular Permissions
              </h4>
              <div className="space-y-2.5">
                {PERMISSION_CATALOG.map((perm) => {
                  const granted = agentDraft.permissions.includes(perm.id);
                  return (
                    <div
                      key={perm.id}
                      className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                          {perm.label}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {perm.description}
                        </p>
                      </div>
                      <Checkbox
                        checked={granted}
                        onCheckedChange={(checked) => {
                          const next = checked
                            ? [...agentDraft.permissions, perm.id]
                            : agentDraft.permissions.filter((p) => p !== perm.id);
                          setAgentDraft({ ...agentDraft, permissions: next });
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
              <Button
                variant="outline"
                onClick={() => {
                  setSelectedAgentId(null);
                  setAgentDraft(null);
                }}
              >
                Cancel
              </Button>
              <Button
                disabled={updateAgentDetails.isPending}
                onClick={async () => {
                  await updateAgentDetails.mutateAsync({
                    agentId: selectedAgent.id,
                    ...agentDraft,
                  });
                  setSelectedAgentId(null);
                  setAgentDraft(null);
                  pushToast({
                    title: 'Agent profile updated',
                    description: `${selectedAgent.name}'s workload and permissions saved.`,
                    variant: 'success',
                  });
                }}
              >
                Save Agent Settings
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* Team Details Drawer */}
      <Drawer
        open={Boolean(selectedTeam && teamDraft)}
        onClose={() => {
          setSelectedTeamId(null);
          setTeamDraft(null);
        }}
        title={selectedTeam ? selectedTeam.name : 'Team Details'}
        description="Configure routing behavior, SLA target, and assigned team members."
      >
        {selectedTeam && teamDraft && (
          <div className="space-y-5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Team Name
              </label>
              <Input
                value={teamDraft.name}
                onChange={(e) => setTeamDraft({ ...teamDraft, name: e.target.value })}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Description
              </label>
              <Textarea
                rows={2}
                value={teamDraft.description}
                onChange={(e) => setTeamDraft({ ...teamDraft, description: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Routing Strategy
                </label>
                <Select
                  value={teamDraft.routingStrategy}
                  onChange={(e) =>
                    setTeamDraft({
                      ...teamDraft,
                      routingStrategy: e.target.value as Team['routingStrategy'],
                    })
                  }
                >
                  <option value="Load Balanced">Load Balanced</option>
                  <option value="Round Robin">Round Robin</option>
                  <option value="Manual">Manual</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  First Response SLA (min)
                </label>
                <Input
                  type="number"
                  min={1}
                  max={1440}
                  value={teamDraft.slaMinutes}
                  onChange={(e) =>
                    setTeamDraft({ ...teamDraft, slaMinutes: Math.max(1, Number(e.target.value)) })
                  }
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-4 border-t border-slate-100 dark:border-slate-800">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Team Members ({teamDraft.memberIds.length})
              </h4>
              <div className="space-y-2">
                {agents.map((ag) => {
                  const assigned = teamDraft.memberIds.includes(ag.id);
                  return (
                    <div
                      key={ag.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-2.5 dark:border-slate-800"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={ag.avatarUrl} name={ag.name} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {ag.name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{ag.role}</p>
                        </div>
                      </div>
                      <Checkbox
                        checked={assigned}
                        onCheckedChange={(checked) => {
                          const nextIds = checked
                            ? [...teamDraft.memberIds, ag.id]
                            : teamDraft.memberIds.filter((id) => id !== ag.id);
                          setTeamDraft({ ...teamDraft, memberIds: nextIds });
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
              <Button
                variant="outline"
                onClick={() => {
                  setSelectedTeamId(null);
                  setTeamDraft(null);
                }}
              >
                Cancel
              </Button>
              <Button
                disabled={updateTeam.isPending}
                onClick={async () => {
                  await updateTeam.mutateAsync(teamDraft);
                  setSelectedTeamId(null);
                  setTeamDraft(null);
                  pushToast({
                    title: 'Team updated',
                    description: `${teamDraft.name} configuration saved.`,
                    variant: 'success',
                  });
                }}
              >
                Save Team
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* Invite Agent Dialog */}
      <Dialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Team Member"
        description="Provision a workspace seat with one of 6 role tiers and a primary routing team."
      >
        <form onSubmit={handleInvite} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Full Name
            </label>
            <Input placeholder="Full name" {...inviteForm.register('name')} />
            {inviteForm.formState.errors.name && (
              <p className="mt-1 text-xs text-red-600">{inviteForm.formState.errors.name.message}</p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Work Email
            </label>
            <Input type="email" placeholder="teammate@company.com" {...inviteForm.register('email')} />
            {inviteForm.formState.errors.email && (
              <p className="mt-1 text-xs text-red-600">{inviteForm.formState.errors.email.message}</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Role
              </label>
              <Select {...inviteForm.register('role')}>
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Routing Team
              </label>
              <Select {...inviteForm.register('team')}>
                {teamNames.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={inviteAgent.isPending}>
              Send Invitation
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Create Team Dialog */}
      <Dialog
        open={createTeamOpen}
        onClose={() => setCreateTeamOpen(false)}
        title="Create Routing Team"
        description="Group agents by specialty and define queue routing & SLA expectations."
      >
        <form onSubmit={handleCreateTeam} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Team Name
            </label>
            <Input placeholder="Enterprise Escalations" {...teamForm.register('name')} />
            {teamForm.formState.errors.name && (
              <p className="mt-1 text-xs text-red-600">{teamForm.formState.errors.name.message}</p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Scope & Purpose
            </label>
            <Textarea
              rows={2}
              placeholder="Handles priority SLA accounts and technical escalations."
              {...teamForm.register('description')}
            />
            {teamForm.formState.errors.description && (
              <p className="mt-1 text-xs text-red-600">
                {teamForm.formState.errors.description.message}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Routing Strategy
              </label>
              <Select {...teamForm.register('routingStrategy')}>
                <option value="Load Balanced">Load Balanced</option>
                <option value="Round Robin">Round Robin</option>
                <option value="Manual">Manual</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                First Response SLA (min)
              </label>
              <Input
                type="number"
                min={1}
                max={1440}
                {...teamForm.register('slaMinutes', { valueAsNumber: true })}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setCreateTeamOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createTeam.isPending}>
              Create Team
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
