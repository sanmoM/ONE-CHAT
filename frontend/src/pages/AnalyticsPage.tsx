import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import {
  useAgentsQuery,
  useAiBundleQuery,
  useBillingAuditQuery,
  useChannelsQuery,
  useConversationsQuery,
  useDashboardQuery,
  useTeamsQuery,
  useWorkflowExecutionsQuery,
  useWorkflowsQuery,
} from '@/hooks/useQueries';
import { getChannelEntitlements } from '@/lib/plans';
import { useAppStore } from '@/store/useAppStore';
import { Agent, ChannelAccount, Team } from '@/types';
import { Button } from '@/components/ui/button';
import { ColumnDef, DataTable } from '@/components/ui/data-table';
import { QueryErrorBanner, TableSkeleton } from '@/components/ui/query-state';
import { StatusIndicator } from '@/components/ui/status-indicator';
import { SegmentedControl, UnderlineTabs } from '@/components/ui/tabs';
import { ChannelIcon } from '@/components/shared/ChannelMark';
import { downloadCsv } from '@/lib/utils';

type ReportTab = 'overview' | 'team-agent' | 'channels-sla' | 'ai-automation';

export function AnalyticsPage() {
  const { data: metrics, isLoading, isError, error, refetch } = useDashboardQuery();
  const { data: agents = [] } = useAgentsQuery();
  const { data: teams = [] } = useTeamsQuery();
  const { data: billingData } = useBillingAuditQuery();
  const { data: channels = [] } = useChannelsQuery(
    getChannelEntitlements(billingData?.subscription).packageActive
  );
  const { data: conversations = [] } = useConversationsQuery();
  const { data: aiBundle } = useAiBundleQuery();
  const { data: workflows = [] } = useWorkflowsQuery();
  const { data: executions = [] } = useWorkflowExecutionsQuery();
  const pushToast = useAppStore((s) => s.pushToast);

  const [period, setPeriod] = useState<'7d' | '30d' | '90d'>('30d');
  const [reportTab, setReportTab] = useState<ReportTab>('overview');

  const multiplier = period === '7d' ? 1 : period === '30d' ? 4 : 12;

  const conversationBreakdown = useMemo(() => {
    const statuses = { open: 0, pending: 0, resolved: 0, snoozed: 0 };
    const priorities = { low: 0, normal: 0, high: 0, urgent: 0 };
    conversations.forEach((c) => {
      statuses[c.status] = (statuses[c.status] ?? 0) + 1;
      priorities[c.priority] = (priorities[c.priority] ?? 0) + 1;
    });
    return {
      statusRows: [
        { label: 'Open', count: statuses.open * multiplier },
        { label: 'Pending', count: statuses.pending * multiplier },
        { label: 'Resolved', count: (metrics?.resolvedConversations ?? statuses.resolved) },
        { label: 'Snoozed', count: statuses.snoozed * multiplier },
      ],
      priorityRows: [
        { label: 'Urgent', count: priorities.urgent * multiplier },
        { label: 'High', count: priorities.high * multiplier },
        { label: 'Normal', count: priorities.normal * multiplier },
        { label: 'Low', count: priorities.low * multiplier },
      ],
    };
  }, [conversations, metrics, multiplier]);

  const teamPerformanceRows = useMemo(() => {
    return teams.map((t) => {
      const members = agents.filter((a) => t.memberIds.includes(a.id));
      const avgCsat =
        members.length > 0
          ? members.reduce((sum, m) => sum + m.csatScore, 0) / members.length
          : 0;
      const avgFrt =
        members.length > 0
          ? members.reduce((sum, m) => sum + m.avgResponseMinutes, 0) / members.length
          : 0;
      const activeLoad = members.reduce((sum, m) => sum + m.activeChats, 0);
      return {
        ...t,
        memberCount: members.length,
        avgCsat,
        avgFrt,
        activeLoad,
      };
    });
  }, [teams, agents]);

  if (isLoading) {
    return (
      <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
        <TableSkeleton rows={6} />
      </div>
    );
  }

  if (isError || !metrics) {
    return (
      <div className="p-5 lg:p-6 max-w-7xl mx-auto">
        <QueryErrorBanner
          title="Unable to load analytics report"
          error={error}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  const chartData = metrics.dailyVolume.map((d) => ({
    date: d.date,
    inbound: (d.whatsapp + d.instagram + d.facebook + d.webchat) * multiplier,
    resolved: d.resolved * multiplier,
  }));

  const handleExport = () => {
    if (reportTab === 'team-agent') {
      downloadCsv(
        `relaydesk-agent-team-report-${period}.csv`,
        agents.map((a) => ({
          Agent: a.name,
          Team: a.team,
          Role: a.role,
          ActiveChats: a.activeChats,
          MaxChats: a.maxChats,
          AvgResponseMinutes: a.avgResponseMinutes,
          CSATPercent: a.csatScore,
        }))
      );
    } else if (reportTab === 'channels-sla') {
      downloadCsv(
        `relaydesk-channel-sla-report-${period}.csv`,
        channels.map((ch) => ({
          Channel: ch.name,
          Handle: ch.handle,
          Status: ch.status,
          InboundVolume: ch.inboundToday * multiplier,
          AvgResponseTime: ch.avgResponseTime,
          AutoAssignTeam: ch.autoAssignTeam ?? 'Unassigned',
        }))
      );
    } else if (reportTab === 'ai-automation') {
      downloadCsv(
        `relaydesk-ai-automation-report-${period}.csv`,
        workflows.map((wf) => ({
          Workflow: wf.name,
          Enabled: wf.enabled ? 'Active' : 'Paused',
          ChannelScope: wf.channelScope,
          Executions: wf.executionsCount,
          StepsCount: wf.steps.length,
        }))
      );
    } else {
      downloadCsv(
        `relaydesk-overview-report-${period}.csv`,
        chartData.map((row) => ({
          Date: row.date,
          InboundConversations: row.inbound,
          ResolvedConversations: row.resolved,
          Period: period.toUpperCase(),
        }))
      );
    }
    pushToast({
      title: 'Analytics report exported',
      description: `Downloaded CSV for ${reportTab} (${period.toUpperCase()}).`,
      variant: 'success',
    });
  };

  const agentColumns: ColumnDef<Agent>[] = [
    {
      key: 'name',
      header: 'Agent',
      render: (ag) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{ag.name}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {ag.role} · {ag.team}
          </p>
        </div>
      ),
    },
    {
      key: 'load',
      header: 'Active Load',
      align: 'right',
      render: (ag) => (
        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
          {ag.activeChats} / {ag.maxChats}
        </span>
      ),
    },
    {
      key: 'frt',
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

  const teamColumns: ColumnDef<Team & { memberCount: number; avgCsat: number; avgFrt: number; activeLoad: number }>[] = [
    {
      key: 'team',
      header: 'Team',
      render: (t) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{t.name}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.routingStrategy} · {t.memberCount} members
          </p>
        </div>
      ),
    },
    {
      key: 'sla',
      header: 'SLA Target',
      align: 'right',
      render: (t) => (
        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
          {t.slaMinutes}m
        </span>
      ),
    },
    {
      key: 'frt',
      header: 'Avg FRT',
      align: 'right',
      render: (t) => (
        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
          {t.avgFrt ? `${t.avgFrt.toFixed(1)}m` : '—'}
        </span>
      ),
    },
    {
      key: 'csat',
      header: 'Team CSAT',
      align: 'right',
      render: (t) => (
        <span className="font-mono tabular-nums font-medium text-emerald-600 dark:text-emerald-400">
          {t.avgCsat ? `${t.avgCsat.toFixed(1)}%` : '—'}
        </span>
      ),
    },
  ];

  const channelColumns: ColumnDef<ChannelAccount>[] = [
    {
      key: 'channel',
      header: 'Channel',
      render: (ch) => (
        <span className="inline-flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
          <ChannelIcon channel={ch.type} className="h-4 w-4" />
          <span>{ch.name}</span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Health',
      render: (ch) => (
        <StatusIndicator
          tone={ch.status === 'connected' ? 'success' : ch.status === 'attention' ? 'warning' : 'danger'}
          label={ch.status === 'connected' ? 'Healthy' : ch.status === 'attention' ? 'Attention' : 'Disconnected'}
        />
      ),
    },
    {
      key: 'volume',
      header: 'Period Volume',
      align: 'right',
      render: (ch) => (
        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
          {(ch.inboundToday * multiplier).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'speed',
      header: 'Avg Response',
      align: 'right',
      render: (ch) => (
        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
          {ch.avgResponseTime}
        </span>
      ),
    },
  ];

  const totalWorkflowRuns = workflows.reduce((sum, w) => sum + w.executionsCount, 0);
  const activeWorkflowsCount = workflows.filter((w) => w.enabled).length;
  const executionSuccessRate =
    executions.length > 0
      ? ((executions.filter((e) => e.status === 'Executed').length / executions.length) * 100).toFixed(1)
      : '0.0';

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Analytics & Reports
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Overview, conversation volume, team & agent SLA scorecards, AI efficiency, and automation throughput.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <SegmentedControl
            value={period}
            onChange={setPeriod}
            options={[
              { id: '7d', label: '7D' },
              { id: '30d', label: '30D' },
              { id: '90d', label: '90D' },
            ]}
          />
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </div>

      <UnderlineTabs
        value={reportTab}
        onChange={setReportTab}
        tabs={[
          { id: 'overview', label: 'Overview & Conversations' },
          { id: 'team-agent', label: 'Team & Agent Performance' },
          { id: 'channels-sla', label: 'Channels & Response Time' },
          { id: 'ai-automation', label: 'AI & Automation Performance' },
        ]}
      />

      {reportTab === 'overview' && (
        <div className="space-y-5">
          {/* Overview KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Conversations ({period.toUpperCase()})
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {(metrics.totalConversations * Math.max(1, multiplier / 4)).toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                {metrics.resolutionRate}% resolution rate
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Avg First Response Time
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {metrics.avgFirstResponseSec}s
              </p>
              <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                {metrics.responseDelta}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Avg Resolution Time
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {metrics.avgResolutionMin}m
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Across {channels.length} channels
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Customer Satisfaction (CSAT)
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {metrics.csatScore.toFixed(2)} / 5
              </p>
              <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                {metrics.csatDelta}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Conversation Report — Inbound vs Resolved
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                Daily throughput ({period.toUpperCase()})
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="inbound" name="Inbound" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="resolved" name="Resolved" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Queue Status & Priority Split
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Conversation distribution by state
                </p>
              </div>
              <div className="space-y-2.5">
                {conversationBreakdown.statusRows.map((row) => (
                  <div key={row.label} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                    <span className="text-slate-600 dark:text-slate-300">{row.label}</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {row.count.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Priority Distribution
                </p>
                {conversationBreakdown.priorityRows.map((row) => (
                  <div key={row.label} className="flex items-center justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-300">{row.label}</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {row.count.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {reportTab === 'team-agent' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Team Performance Report
            </h3>
            <DataTable
              data={teamPerformanceRows}
              columns={teamColumns}
              rowKey={(t) => t.id}
            />
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Agent Performance Report
            </h3>
            <DataTable
              data={agents}
              columns={agentColumns}
              rowKey={(ag) => ag.id}
            />
          </div>
        </div>
      )}

      {reportTab === 'channels-sla' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Channel Performance Report
            </h3>
            <DataTable
              data={channels}
              columns={channelColumns}
              rowKey={(ch) => ch.id}
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Response Time Report (Seconds)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Hourly first response velocity vs 180s SLA target
            </p>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={metrics.responseTrend} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis dataKey="hour" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: 'none',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Line type="monotone" dataKey="seconds" name="Actual (s)" stroke="#2563eb" strokeWidth={2.5} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="slaTarget" name="SLA Target (s)" stroke="#d97706" strokeDasharray="4 4" strokeWidth={1.5} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {reportTab === 'ai-automation' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                AI Drafts & Auto-Replies
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {(aiBundle?.usage.repliesGenerated ?? 0).toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {aiBundle?.usage.autoResolvedCount ?? 0} auto-resolved
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Avg Agent Time Saved
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {aiBundle?.usage.avgTimeSavedSec ?? 0}s
              </p>
              <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                Per summarized thread
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Automation Total Runs
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {totalWorkflowRuns.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {activeWorkflowsCount} of {workflows.length} rules active
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Execution Success Rate
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {executionSuccessRate}%
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {executions.length} recent audited runs
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                AI Credit & Auto-Reply Performance
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                7-day copilot utilization
              </p>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={aiBundle?.usage.dailyCredits ?? []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Area type="monotone" dataKey="credits" name="Credits" stroke="#2563eb" fill="#2563eb" fillOpacity={0.14} />
                    <Area type="monotone" dataKey="autoReplies" name="Auto-Replies" stroke="#16a34a" fill="#16a34a" fillOpacity={0.1} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Automation Performance by Workflow
                </h3>
              </div>
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                    <th className="py-2.5 px-4 font-medium">Workflow</th>
                    <th className="py-2.5 px-4 font-medium">State</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total Runs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {workflows.map((wf) => (
                    <tr key={wf.id}>
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {wf.name}
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusIndicator
                          tone={wf.enabled ? 'success' : 'neutral'}
                          label={wf.enabled ? 'Active' : 'Paused'}
                        />
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {wf.executionsCount.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
