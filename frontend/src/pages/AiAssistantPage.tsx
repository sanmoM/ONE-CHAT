import { useMemo, useState } from 'react';
import {
  BookOpen,
  Bot,
  Coins,
  Loader2,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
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
import {
  useAddKnowledgeMutation,
  useAiBrainQuery,
  useAiBundleQuery,
  useAiProvidersQuery,
  useAiSandboxMutation,
  useConversationsQuery,
  useDeleteKnowledgeMutation,
  useTeamsQuery,
  useUpdateAiSettingsMutation,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import { AiBrainTab } from '@/components/shared/AiBrainTab';
import { AiProvidersTab } from '@/components/shared/AiProvidersTab';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { StatusIndicator } from '@/components/ui/status-indicator';
import { Switch } from '@/components/ui/switch';
import { UnderlineTabs } from '@/components/ui/tabs';
import { formatRelativeTime } from '@/lib/utils';

export function AiAssistantPage() {
  const { data: aiData } = useAiBundleQuery();
  const { data: brainData } = useAiBrainQuery();
  const { data: providersData } = useAiProvidersQuery();
  const { data: conversations = [] } = useConversationsQuery();
  const { data: teams = [] } = useTeamsQuery();
  const updateSettings = useUpdateAiSettingsMutation();
  const addKnowledge = useAddKnowledgeMutation();
  const deleteKnowledge = useDeleteKnowledgeMutation();
  const runAiSandbox = useAiSandboxMutation();
  const pushToast = useAppStore((s) => s.pushToast);

  const [activeTab, setActiveTab] = useState<'dashboard' | 'brain' | 'providers' | 'settings' | 'sandbox'>('dashboard');
  const [selectedConvId, setSelectedConvId] = useState('');
  const [sandboxTask, setSandboxTask] = useState<
    'summary' | 'reply' | 'translate' | 'sentiment' | 'intent'
  >('summary');
  const [sandboxOutput, setSandboxOutput] = useState('');

  const [newKeyword, setNewKeyword] = useState('');
  const [draftThreshold, setDraftThreshold] = useState<number | null>(null);
  const [kbTitle, setKbTitle] = useState('');
  const [kbCategory, setKbCategory] = useState('Logistics');
  const [kbContent, setKbContent] = useState('');

  const settings = aiData?.settings;
  const knowledge = aiData?.knowledge ?? [];
  const usage = aiData?.usage;

  const teamOptions = useMemo(() => {
    const set = new Set<string>();
    teams.forEach((t) => {
      if (t.name?.trim()) set.add(t.name.trim());
    });
    if (settings?.handoffTeam?.trim()) {
      set.add(settings.handoffTeam.trim());
    }
    if (set.size === 0) {
      set.add('Customer Operations');
    }
    return Array.from(set);
  }, [teams, settings?.handoffTeam]);

  const effectiveHandoffTeam =
    settings?.handoffTeam && teamOptions.includes(settings.handoffTeam)
      ? settings.handoffTeam
      : teamOptions[0] || 'Customer Operations';

  const displayedThreshold = draftThreshold ?? settings?.confidenceThreshold ?? 0.85;

  const saveSettings = (next: typeof settings, toastTitle?: string) => {
    if (!next) return;
    const payload = {
      ...next,
      handoffTeam: next.handoffTeam?.trim() || effectiveHandoffTeam,
      targetLanguage: next.targetLanguage?.trim() || 'English',
      handoffKeywords: Array.from(
        new Set((next.handoffKeywords || []).map((k) => k.trim().toLowerCase()).filter(Boolean))
      ),
    };
    updateSettings.mutate(payload, {
      onSuccess: () => {
        if (toastTitle) {
          pushToast({ title: toastTitle });
        }
      },
      onError: (err) => {
        pushToast({
          title: 'Could not save AI settings',
          description: err instanceof Error ? err.message : 'Please try again.',
          variant: 'error',
        });
      },
    });
  };

  const addHandoffKeyword = () => {
    if (!settings) return;
    const cleaned = newKeyword.trim().toLowerCase();
    if (!cleaned) return;
    if (settings.handoffKeywords.some((k) => k.toLowerCase() === cleaned)) {
      setNewKeyword('');
      pushToast({ title: `"${cleaned}" is already in the list` });
      return;
    }
    saveSettings(
      {
        ...settings,
        handoffKeywords: [...settings.handoffKeywords, cleaned],
      },
      `Added handoff keyword "${cleaned}"`
    );
    setNewKeyword('');
  };

  const sentimentSummary = useMemo(() => {
    const counts = { Positive: 0, Neutral: 0, Negative: 0 };
    conversations.forEach((c) => {
      counts[c.sentiment] = (counts[c.sentiment] ?? 0) + 1;
    });
    return counts;
  }, [conversations]);

  const runSandbox = async () => {
    const conv = conversations.find((c) => c.id === selectedConvId) ?? conversations[0];
    if (!conv) return;
    if (!settings?.enabled) {
      pushToast({
        title: 'AI Copilot is paused',
        description: 'Turn on the AI Copilot toggle at the top right to run live AI previews.',
        variant: 'error',
      });
      return;
    }
    try {
      const res = await runAiSandbox.mutateAsync({
        conversationId: conv.id,
        task: sandboxTask,
      });
      setSandboxOutput(res.output);
    } catch (err) {
      pushToast({
        title: 'AI preview failed',
        description: err instanceof Error ? err.message : 'Unable to generate AI preview.',
        variant: 'error',
      });
    }
  };

  if (!settings || !usage) return null;

  const creditPct = Math.min(100, Math.round((usage.creditsUsed / Math.max(1, usage.creditsLimit)) * 100));

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            AI Assistant & Copilot
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Monitor AI credit consumption, intent classification, auto-reply thresholds, translation, and human handoff rules.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <StatusIndicator
            tone={settings.enabled ? 'success' : 'neutral'}
            label={settings.enabled ? 'Copilot Active' : 'Copilot Paused'}
          />
          <Switch
            checked={settings.enabled}
            aria-label="Enable AI Copilot"
            onCheckedChange={(enabled) =>
              saveSettings({ ...settings, enabled }, `AI Copilot ${enabled ? 'enabled' : 'disabled'}`)
            }
          />
        </div>
      </div>

      <UnderlineTabs
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'dashboard', label: 'AI Dashboard & Credits' },
          {
            id: 'brain',
            label: `AI Brain & User DB (${(brainData?.entries.length ?? 0) + (brainData?.userProfiles.length ?? 0)})`,
          },
          {
            id: 'providers',
            label: `AI Models & APIs (${providersData?.providers.length ?? 0})`,
          },
          { id: 'settings', label: 'AI Settings & Handoff' },
          { id: 'sandbox', label: `Copilot Sandbox & Knowledge (${knowledge.length})` },
        ]}
      />

      {activeTab === 'brain' && <AiBrainTab />}
      {activeTab === 'providers' && <AiProvidersTab />}

      {activeTab === 'dashboard' && (
        <div className="space-y-5">
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Reply Suggestions Used
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {usage.repliesGenerated.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400 tabular-nums">
                Generated across workspace
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Auto-Resolved Threads
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {usage.autoResolvedCount.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Threshold {(settings.confidenceThreshold * 100).toFixed(0)}%
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Conversation Summaries
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {usage.summariesGenerated.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Avg {usage.avgTimeSavedSec}s saved/thread
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Monthly AI Credits
                </p>
                <Coins className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {usage.creditsUsed.toLocaleString()}
                <span className="text-xs font-normal text-slate-400">
                  {' '}
                  / {usage.creditsLimit.toLocaleString()}
                </span>
              </p>
              <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                  style={{ width: `${creditPct}%` }}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Credit Usage Trend Chart */}
            <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    AI Usage & Credit Consumption
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Daily AI credits consumed vs automated replies dispatched
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {creditPct}% of quota used
                </span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={usage.dailyCredits}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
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
                    <Area
                      type="monotone"
                      dataKey="credits"
                      name="AI Credits"
                      stroke="#2563eb"
                      fill="#2563eb"
                      fillOpacity={0.12}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="autoReplies"
                      name="Auto-Replies"
                      stroke="#10b981"
                      fill="#10b981"
                      fillOpacity={0.08}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Intent Detection Breakdown + Sentiment Snapshot */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Intent Detection Breakdown
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Top classified customer intents (7 days)
                </p>
              </div>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={usage.intentBreakdown} layout="vertical" margin={{ left: 10 }}>
                    <XAxis type="number" hide />
                    <YAxis
                      type="category"
                      dataKey="intent"
                      width={110}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" fill="#2563eb" radius={[0, 4, 4, 0]} barSize={14} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Live Queue Sentiment
                </p>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 p-2">
                    <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {sentimentSummary.Positive}
                    </p>
                    <p className="text-[11px] text-slate-500">Positive</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2">
                    <p className="font-mono font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                      {sentimentSummary.Neutral}
                    </p>
                    <p className="text-[11px] text-slate-500">Neutral</p>
                  </div>
                  <div className="rounded-lg bg-red-50 dark:bg-red-950/30 p-2">
                    <p className="font-mono font-bold text-red-700 dark:text-red-400 tabular-nums">
                      {sentimentSummary.Negative}
                    </p>
                    <p className="text-[11px] text-slate-500">Negative</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Copilot & Reply Configuration */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-5">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Reply Suggestions, Auto-Reply & Translation
              </h3>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Inbox Reply Suggestions
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Generate one-click draft responses inside the Unified Inbox composer
                  </p>
                </div>
                <Switch
                  checked={settings.replySuggestions}
                  aria-label="Enable inbox reply suggestions"
                  onCheckedChange={(replySuggestions) =>
                    saveSettings(
                      { ...settings, replySuggestions },
                      `Reply suggestions ${replySuggestions ? 'enabled' : 'disabled'}`
                    )
                  }
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Default Reply Tone
                </label>
                <Select
                  value={settings.tone}
                  onChange={(e) =>
                    saveSettings(
                      {
                        ...settings,
                        tone: e.target.value as typeof settings.tone,
                      },
                      `Reply tone set to ${e.target.value}`
                    )
                  }
                >
                  <option value="Professional">Professional</option>
                  <option value="Friendly">Friendly</option>
                  <option value="Concise">Concise</option>
                </Select>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Autonomous Auto-Reply
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Automatically read previous messages and reply to new inbound messages in the user’s language
                    </p>
                  </div>
                  <Switch
                    checked={settings.autoReplyEnabled}
                    aria-label="Enable autonomous auto-reply"
                    onCheckedChange={(autoReplyEnabled) =>
                      saveSettings(
                        {
                          ...settings,
                          enabled: autoReplyEnabled ? true : settings.enabled,
                          autoReplyEnabled,
                        },
                        `Auto-reply ${autoReplyEnabled ? 'enabled' : 'disabled'}`
                      )
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Auto-Collect Name, Mobile & Email
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Politely ask chatting users for missing details and save them to the AI Brain User Database (never using * in replies)
                    </p>
                  </div>
                  <Switch
                    checked={settings.collectLeadInfo !== false}
                    aria-label="Enable auto-collect lead info"
                    onCheckedChange={(collectLeadInfo) =>
                      saveSettings(
                        { ...settings, collectLeadInfo },
                        `Lead info collection ${collectLeadInfo ? 'enabled' : 'paused'}`
                      )
                    }
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Auto-Reply Confidence Threshold
                    </span>
                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                      {(displayedThreshold * 100).toFixed(0)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={0.98}
                    step={0.02}
                    aria-label="Auto-reply confidence threshold"
                    value={displayedThreshold}
                    onChange={(e) => setDraftThreshold(Number(e.target.value))}
                    onPointerUp={(e) => {
                      const next = Number((e.target as HTMLInputElement).value);
                      setDraftThreshold(null);
                      if (next !== settings.confidenceThreshold) {
                        saveSettings(
                          { ...settings, confidenceThreshold: next },
                          `Confidence threshold set to ${(next * 100).toFixed(0)}%`
                        );
                      }
                    }}
                    onKeyUp={(e) => {
                      const next = Number((e.target as HTMLInputElement).value);
                      setDraftThreshold(null);
                      if (next !== settings.confidenceThreshold) {
                        saveSettings(
                          { ...settings, confidenceThreshold: next },
                          `Confidence threshold set to ${(next * 100).toFixed(0)}%`
                        );
                      }
                    }}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Auto-Translate Foreign Messages
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Translate customer messages inline for agents
                    </p>
                  </div>
                  <Switch
                    checked={settings.autoTranslate}
                    aria-label="Enable auto-translate foreign messages"
                    onCheckedChange={(autoTranslate) =>
                      saveSettings(
                        { ...settings, autoTranslate },
                        `Auto-translate ${autoTranslate ? 'enabled' : 'disabled'}`
                      )
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Target Agent Language
                  </label>
                  <Select
                    value={settings.targetLanguage}
                    onChange={(e) =>
                      saveSettings(
                        { ...settings, targetLanguage: e.target.value },
                        `Target language set to ${e.target.value}`
                      )
                    }
                  >
                    <option value="English">English</option>
                    <option value="Bengali">Bengali</option>
                    <option value="Spanish">Spanish</option>
                    <option value="French">French</option>
                    <option value="German">German</option>
                    <option value="Arabic">Arabic</option>
                    <option value="Hindi">Hindi</option>
                  </Select>
                </div>
              </div>
            </div>
          </div>

          {/* Intelligence & Human Handoff Settings */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-5">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Summaries, Sentiment, Intent & Human Handoff
              </h3>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Automatic Conversation Summaries
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Generate handoff recaps when conversations exceed 6 messages
                  </p>
                </div>
                <Switch
                  checked={settings.autoSummary}
                  aria-label="Enable automatic conversation summaries"
                  onCheckedChange={(autoSummary) =>
                    saveSettings(
                      { ...settings, autoSummary },
                      `Auto summaries ${autoSummary ? 'enabled' : 'disabled'}`
                    )
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Real-Time Sentiment Alerts
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Highlight frustrated or urgent threads in supervisor queues
                  </p>
                </div>
                <Switch
                  checked={settings.sentimentAlerts}
                  aria-label="Enable real-time sentiment alerts"
                  onCheckedChange={(sentimentAlerts) =>
                    saveSettings(
                      { ...settings, sentimentAlerts },
                      `Sentiment alerts ${sentimentAlerts ? 'enabled' : 'disabled'}`
                    )
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Intent Detection Tagging
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Classify incoming threads for automation triggers & reporting
                  </p>
                </div>
                <Switch
                  checked={settings.intentDetection}
                  aria-label="Enable intent detection tagging"
                  onCheckedChange={(intentDetection) =>
                    saveSettings(
                      { ...settings, intentDetection },
                      `Intent detection ${intentDetection ? 'enabled' : 'disabled'}`
                    )
                  }
                />
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Smart Human Handoff
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Bypass AI auto-reply and route directly to a human specialist queue
                    </p>
                  </div>
                  <Switch
                    checked={settings.humanHandoffEnabled}
                    aria-label="Enable smart human handoff"
                    onCheckedChange={(humanHandoffEnabled) =>
                      saveSettings(
                        { ...settings, humanHandoffEnabled },
                        `Smart human handoff ${humanHandoffEnabled ? 'enabled' : 'disabled'}`
                      )
                    }
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Escalation Destination Team
                  </label>
                  <Select
                    value={effectiveHandoffTeam}
                    onChange={(e) =>
                      saveSettings(
                        { ...settings, handoffTeam: e.target.value },
                        `Escalation team set to ${e.target.value}`
                      )
                    }
                  >
                    {teamOptions.map((teamName) => (
                      <option key={teamName} value={teamName}>
                        {teamName}
                      </option>
                    ))}
                  </Select>
                  {teams.length === 0 && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Using the default queue. Create custom teams under Agents & Teams to add more options.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Handoff Trigger Keywords
                  </label>
                  {settings.handoffKeywords.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {settings.handoffKeywords.map((kw) => (
                        <span
                          key={kw}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {kw}
                          <button
                            type="button"
                            aria-label={`Remove keyword ${kw}`}
                            onClick={() =>
                              saveSettings(
                                {
                                  ...settings,
                                  handoffKeywords: settings.handoffKeywords.filter((k) => k !== kw),
                                },
                                `Removed keyword "${kw}"`
                              )
                            }
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
                      No trigger keywords added yet. Add phrases like &ldquo;refund&rdquo;, &ldquo;chargeback&rdquo;, or &ldquo;human agent&rdquo;.
                    </p>
                  )}
                  <div className="flex gap-2">
                    <Input
                      className="h-8 text-xs"
                      placeholder="Add escalation phrase (e.g. chargeback)..."
                      value={newKeyword}
                      onChange={(e) => setNewKeyword(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addHandoffKeyword();
                        }
                      }}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!newKeyword.trim()}
                      onClick={addHandoffKeyword}
                    >
                      Add
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'sandbox' && (
        <div className="space-y-6">
          {/* Interactive AI Sandbox */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Interactive Copilot Sandbox
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Test AI summaries, draft replies, translations, sentiment, and intent classification on live threads.
                </p>
              </div>
              <select
                aria-label="Select conversation to test"
                value={selectedConvId}
                onChange={(e) => setSelectedConvId(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 max-w-xs"
              >
                {conversations.length === 0 && <option value="">No conversations available</option>}
                {conversations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.subject}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
              {(
                [
                  { id: 'summary', label: 'Summarize Thread' },
                  { id: 'reply', label: 'Draft Reply' },
                  { id: 'translate', label: 'Translate' },
                  { id: 'sentiment', label: 'Sentiment Check' },
                  { id: 'intent', label: 'Detect Intent' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSandboxTask(t.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    sandboxTask === t.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 min-h-[140px] text-sm text-slate-700 whitespace-pre-line dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              {sandboxOutput || 'Select a thread and click "Run AI Preview" to inspect generated output.'}
            </div>

            <div className="flex justify-end">
              <Button
                onClick={() => void runSandbox()}
                disabled={conversations.length === 0 || runAiSandbox.isPending}
              >
                {runAiSandbox.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {runAiSandbox.isPending ? 'Generating...' : 'Run AI Preview'}
              </Button>
            </div>
          </div>

          {/* Knowledge Base Snippets */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-5">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Training Knowledge Snippets ({knowledge.length})
              </h3>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Add FAQ / Policy Snippet
                </h4>
                <Input
                  placeholder="Policy title..."
                  value={kbTitle}
                  onChange={(e) => setKbTitle(e.target.value)}
                />
                <Select value={kbCategory} onChange={(e) => setKbCategory(e.target.value)}>
                  <option value="Logistics">Logistics</option>
                  <option value="Hardware Support">Hardware Support</option>
                  <option value="Billing">Billing</option>
                  <option value="Returns">Returns</option>
                </Select>
                <Textarea
                  rows={3}
                  placeholder="Write verified answer content..."
                  value={kbContent}
                  onChange={(e) => setKbContent(e.target.value)}
                />
                <Button
                  size="sm"
                  className="w-full"
                  disabled={!kbTitle.trim() || !kbContent.trim()}
                  onClick={async () => {
                    await addKnowledge.mutateAsync({
                      title: kbTitle.trim(),
                      category: kbCategory,
                      content: kbContent.trim(),
                    });
                    setKbTitle('');
                    setKbContent('');
                    pushToast({ title: 'Knowledge snippet added', variant: 'success' });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Snippet
                </Button>
              </div>

              <div className="lg:col-span-2 divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {knowledge.map((item) => (
                  <div key={item.id} className="p-4 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <span className="font-medium text-blue-600 dark:text-blue-400">
                          {item.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Updated {formatRelativeTime(item.updatedAt)}</span>
                      </div>
                      <h5 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </h5>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.content}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteKnowledge.mutate(item.id)}
                      aria-label={`Delete ${item.title}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
