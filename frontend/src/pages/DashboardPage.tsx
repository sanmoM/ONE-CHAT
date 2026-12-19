import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Inbox, Plus, Radio } from 'lucide-react';
import {
  useAgentsQuery,
  useBillingAuditQuery,
  useChannelsQuery,
  useConversationsQuery,
  useDashboardQuery,
} from '@/hooks/useQueries';
import { getChannelEntitlements } from '@/lib/plans';
import { useAppStore } from '@/store/useAppStore';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { AvatarGroup } from '@/components/ui/avatar';
import { DatePicker } from '@/components/ui/date-picker';
import { SegmentedControl } from '@/components/ui/tabs';
import { StatusIndicator } from '@/components/ui/status-indicator';
import { ChannelIcon, CHANNEL_META } from '@/components/shared/ChannelMark';
import { formatRelativeTime } from '@/lib/utils';

export function DashboardPage() {
  const { data: metrics, isLoading } = useDashboardQuery();
  const { data: billingData } = useBillingAuditQuery();
  const { data: channels = [] } = useChannelsQuery(
    getChannelEntitlements(billingData?.subscription).packageActive
  );
  const { data: conversations = [] } = useConversationsQuery();
  const { data: agents = [] } = useAgentsQuery();
  const { setActiveSection, setSelectedConversationId, setOnboardingOpen } = useAppStore();

  const [range, setRange] = useState<'7d' | '30d'>('7d');
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));

  if (isLoading || !metrics) {
    return (
      <div className="p-6 space-y-6 max-w-7xl mx-auto">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  const volumeData =
    range === '7d'
      ? metrics.dailyVolume
      : metrics.dailyVolume.map((d, idx) => ({
          ...d,
          date: `Wk ${idx + 1}`,
          whatsapp: d.whatsapp * 4,
          instagram: d.instagram * 4,
          facebook: d.facebook * 4,
          webchat: d.webchat * 4,
        }));

  const openCount = metrics.openConversations;
  const unreadCount = metrics.unreadConversations;
  const resolvedCount = metrics.resolvedConversations;
  const onlineAgents = agents.filter((a) => a.availability === 'online');

  const volumeCards = [
    { label: 'Total Conversations', value: metrics.totalConversations.toLocaleString(), note: 'Last 30 days' },
    { label: 'Open Conversations', value: String(openCount), note: metrics.openDelta },
    { label: 'Unread Conversations', value: String(unreadCount), note: 'Awaiting first reply' },
    { label: 'Resolved Conversations', value: resolvedCount.toLocaleString(), note: `${metrics.resolutionRate.toFixed(1)}% resolution rate` },
  ];

  const slaCards = [
    {
      label: 'Avg Response Time',
      value: `${Math.floor(metrics.avgFirstResponseSec / 60)}m ${metrics.avgFirstResponseSec % 60}s`,
      sub: metrics.responseDelta,
    },
    {
      label: 'Avg Resolution Time',
      value: `${metrics.avgResolutionMin.toFixed(1)}m`,
      sub: 'Across all queues',
    },
  ];

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Operations Overview
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Live queue performance across {channels.filter((c) => c.status === 'connected').length} connected messaging channels.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          <DatePicker value={selectedDate} onChange={setSelectedDate} />
          <Button variant="outline" size="sm" onClick={() => setOnboardingOpen(true)}>
            <Plus className="h-4 w-4" />
            New Workspace
          </Button>
          <Button size="sm" onClick={() => setActiveSection('inbox')}>
            <Inbox className="h-4 w-4" />
            Open Inbox
          </Button>
        </div>
      </div>

      {/* 4-Column Conversation Count Widgets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {volumeCards.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {kpi.label}
            </p>
            <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {kpi.value}
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {kpi.note}
            </p>
          </div>
        ))}
      </div>

      {/* SLA & Active Agents Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {slaCards.map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 flex items-center justify-between"
          >
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {item.label}
              </p>
              <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {item.value}
              </p>
            </div>
            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
              {item.sub}
            </span>
          </div>
        ))}

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Active Agents
            </p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {onlineAgents.length} / {agents.length}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('team')}
            className="cursor-pointer"
            title="View team availability"
          >
            <AvatarGroup
              items={onlineAgents.map((a) => ({ name: a.name, src: a.avatarUrl }))}
              max={4}
              size="sm"
            />
          </button>
        </div>
      </div>

      {/* Charts Row: Conversation Trends & Response SLA */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Conversation Trends by Channel
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                WhatsApp, Instagram, Messenger, and Website Live Chat
              </p>
            </div>
            <SegmentedControl
              value={range}
              onChange={setRange}
              options={[
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
              ]}
            />
          </div>
          <div className="h-72 w-full">
            {volumeData.length === 0 ||
            volumeData.every((d) => d.whatsapp + d.instagram + d.facebook + d.webchat === 0) ? (
              <div className="h-full flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                No conversation volume recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={volumeData} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="whatsapp" name="WhatsApp" stackId="a" fill="#16a34a" />
                  <Bar dataKey="instagram" name="Instagram" stackId="a" fill="#e11d48" />
                  <Bar dataKey="facebook" name="Messenger" stackId="a" fill="#2563eb" />
                  <Bar dataKey="webchat" name="Web Chat" stackId="a" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              First Response Time Trend
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Target SLA threshold: 180 seconds
            </p>
          </div>
          <div className="h-56 w-full mt-4">
            {metrics.responseTrend.length === 0 ? (
              <div className="h-full flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                No response time data yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics.responseTrend} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="respFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis dataKey="hour" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="seconds"
                    name="Response (sec)"
                    stroke="#2563eb"
                    strokeWidth={2}
                    fill="url(#respFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">CSAT Score</span>
            <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {metrics.csatScore.toFixed(2)} / 5.0
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Split: Channel Performance & Recent Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Channel Performance
            </h3>
            <button
              type="button"
              onClick={() => setActiveSection('channels')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
            >
              <Radio className="h-3.5 w-3.5" /> Manage Channels
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {channels.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No channels connected yet. Configure a channel to see live metrics.
              </p>
            ) : (
              channels.slice(0, 5).map((ch) => (
                <div key={ch.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <ChannelIcon channel={ch.type} />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {ch.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {ch.handle} · Avg reply {ch.avgResponseTime}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <StatusIndicator
                      tone={ch.status === 'connected' ? 'success' : ch.status === 'attention' ? 'warning' : 'neutral'}
                      label={ch.status === 'connected' ? 'Healthy' : ch.status === 'attention' ? 'API Pending' : 'Paused'}
                    />
                    <span className="font-mono text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums w-16 text-right">
                      {ch.inboundToday} msgs
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Activities & Priority Queue
            </h3>
            <button
              type="button"
              onClick={() => setActiveSection('inbox')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
            >
              View inbox <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {conversations.length === 0 && metrics.recentActivities.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No conversations or recent activity yet.
              </p>
            ) : (
              <>
                {conversations.slice(0, 3).map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      setSelectedConversationId(conv.id);
                      setActiveSection('inbox');
                    }}
                    className="w-full px-5 py-3 flex items-start justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <ChannelIcon channel={conv.channel} className="h-3.5 w-3.5" />
                        <span>{CHANNEL_META[conv.channel].label}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{conv.status}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatRelativeTime(conv.lastMessageAt)}</span>
                      </div>
                      <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {conv.subject}
                      </p>
                    </div>
                    {conv.unreadCount > 0 && (
                      <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                        {conv.unreadCount} new
                      </span>
                    )}
                  </button>
                ))}
                {metrics.recentActivities.slice(0, 2).map((act) => (
                  <div
                    key={act.id}
                    className="px-5 py-3 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-slate-600 dark:text-slate-300 truncate">
                      <strong className="font-medium text-slate-900 dark:text-slate-100">{act.actor}</strong>{' '}
                      {act.summary}
                    </span>
                    <span className="text-slate-400 tabular-nums shrink-0">
                      {formatRelativeTime(act.timestamp)}
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
