import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Cpu,
  Edit3,
  KeyRound,
  Loader2,
  Play,
  Plus,
  Server,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  useAiBundleQuery,
  useAiProvidersQuery,
  useCreateAiProviderMutation,
  useDeleteAiProviderMutation,
  useTestAiProviderMutation,
  useToggleAiAutoReplyMutation,
  useUpdateAiProviderMutation,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import { AiProviderConfigPublic, AiProviderKind, AiProviderPreset } from '@/types';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { EmptyState, StatusIndicator } from '@/components/ui/status-indicator';
import { Switch } from '@/components/ui/switch';
import { formatRelativeTime } from '@/lib/utils';

interface ProviderFormState {
  label: string;
  provider: AiProviderKind;
  model: string;
  baseUrl: string;
  apiKey: string;
  clearApiKey: boolean;
  enabled: boolean;
  priority: number;
  isFreeTier: boolean;
}

const DEFAULT_FORM: ProviderFormState = {
  label: '',
  provider: 'gemini',
  model: 'gemini-3.5-flash-lite',
  baseUrl: '',
  apiKey: '',
  clearApiKey: false,
  enabled: true,
  priority: 10,
  isFreeTier: true,
};

export function AiProvidersTab() {
  const { data: aiBundle } = useAiBundleQuery();
  const { data, isLoading } = useAiProvidersQuery();
  const toggleAutoReply = useToggleAiAutoReplyMutation();
  const createProvider = useCreateAiProviderMutation();
  const updateProvider = useUpdateAiProviderMutation();
  const deleteProvider = useDeleteAiProviderMutation();
  const testProvider = useTestAiProviderMutation();
  const pushToast = useAppStore((s) => s.pushToast);

  const aiAutoChatEnabled = Boolean(
    aiBundle?.settings?.enabled && aiBundle?.settings?.autoReplyEnabled
  );

  const handleToggleAutoChat = async () => {
    const nextEnabled = !aiAutoChatEnabled;
    try {
      const res = await toggleAutoReply.mutateAsync({ enabled: nextEnabled });
      pushToast({
        title: nextEnabled ? 'AI with Auto Chat enabled' : 'AI Auto Chat paused',
        description: res.warning || (nextEnabled ? 'AI will now reply automatically using your failover chain.' : 'Automatic replies are paused.'),
        variant: res.warning ? 'default' : 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Could not toggle AI Auto Chat',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    }
  };

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<AiProviderConfigPublic | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AiProviderConfigPublic | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProviderFormState>(DEFAULT_FORM);

  const providers = data?.providers ?? [];
  const presets = data?.presets ?? [];
  const serverDefaultGeminiConfigured = data?.serverDefaultGeminiConfigured ?? false;

  const presetMap = useMemo(() => {
    const map = new Map<AiProviderKind, AiProviderPreset>();
    presets.forEach((p) => map.set(p.provider, p));
    return map;
  }, [presets]);

  const activePreset = presetMap.get(form.provider);

  const enabledOrdered = useMemo(
    () =>
      [...providers]
        .filter((p) => p.enabled)
        .sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt)),
    [providers]
  );

  const nextPriority = useMemo(() => {
    if (providers.length === 0) return 10;
    const maxP = Math.max(...providers.map((p) => p.priority));
    return Math.min(999, maxP + 10);
  }, [providers]);

  const openCreateModal = (preset?: AiProviderPreset) => {
    setEditingProvider(null);
    const chosen = preset ?? presetMap.get('gemini');
    setForm({
      label: chosen ? `${chosen.name.replace(/\s*\(.*?\)\s*/g, '').trim()} #${providers.filter((p) => p.provider === chosen.provider).length + 1}` : '',
      provider: chosen?.provider ?? 'gemini',
      model: chosen?.defaultModel ?? 'gemini-3.5-flash-lite',
      baseUrl: chosen?.defaultBaseUrl ?? '',
      apiKey: '',
      clearApiKey: false,
      enabled: true,
      priority: nextPriority,
      isFreeTier: chosen?.isFreeTier ?? true,
    });
    setDialogOpen(true);
  };

  const openEditModal = (entry: AiProviderConfigPublic) => {
    setEditingProvider(entry);
    setForm({
      label: entry.label,
      provider: entry.provider,
      model: entry.model,
      baseUrl: entry.baseUrl,
      apiKey: '',
      clearApiKey: false,
      enabled: entry.enabled,
      priority: entry.priority,
      isFreeTier: entry.isFreeTier,
    });
    setDialogOpen(true);
  };

  const handleProviderKindChange = (kind: AiProviderKind) => {
    const preset = presetMap.get(kind);
    setForm((prev) => ({
      ...prev,
      provider: kind,
      baseUrl: preset?.requiresBaseUrl ? preset.defaultBaseUrl : '',
      model: preset?.defaultModel || prev.model,
      isFreeTier: preset?.isFreeTier ?? prev.isFreeTier,
      clearApiKey: false,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = form.label.trim();
    const model = form.model.trim();
    if (label.length < 2) {
      pushToast({ title: 'Enter a provider label (at least 2 characters).', variant: 'error' });
      return;
    }
    if (!model) {
      pushToast({ title: 'Enter a model ID.', variant: 'error' });
      return;
    }
    if (form.provider === 'gemini' && !editingProvider && !form.apiKey.trim()) {
      pushToast({ title: 'Enter a Google Gemini API key.', variant: 'error' });
      return;
    }
    if (form.provider !== 'gemini' && !form.baseUrl.trim()) {
      pushToast({ title: 'Enter a valid HTTPS API Base URL.', variant: 'error' });
      return;
    }

    try {
      if (editingProvider) {
        await updateProvider.mutateAsync({
          id: editingProvider.id,
          label,
          provider: form.provider,
          model,
          baseUrl: form.provider === 'gemini' ? '' : form.baseUrl.trim(),
          ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
          ...(form.clearApiKey && form.provider !== 'gemini' ? { clearApiKey: true } : {}),
          enabled: form.enabled,
          priority: Number(form.priority) || 10,
          isFreeTier: form.isFreeTier,
        });
        pushToast({ title: 'AI provider updated', description: `${label} (${model})` });
      } else {
        await createProvider.mutateAsync({
          label,
          provider: form.provider,
          model,
          baseUrl: form.provider === 'gemini' ? '' : form.baseUrl.trim(),
          apiKey: form.apiKey.trim() || undefined,
          enabled: form.enabled,
          priority: Number(form.priority) || 10,
          isFreeTier: form.isFreeTier,
        });
        pushToast({ title: 'AI provider added', description: `${label} (${model})` });
      }
      setDialogOpen(false);
    } catch (err) {
      pushToast({
        title: 'Could not save AI provider',
        description: err instanceof Error ? err.message : 'Please check your input.',
        variant: 'error',
      });
    }
  };

  const handleToggleEnabled = async (entry: AiProviderConfigPublic, enabled: boolean) => {
    try {
      await updateProvider.mutateAsync({ id: entry.id, enabled });
      pushToast({
        title: `${entry.label} ${enabled ? 'enabled' : 'paused'}`,
      });
    } catch (err) {
      pushToast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to toggle provider.',
        variant: 'error',
      });
    }
  };

  const handleTest = async (entry: AiProviderConfigPublic) => {
    setTestingId(entry.id);
    try {
      const res = await testProvider.mutateAsync(entry.id);
      if (res.ok) {
        pushToast({
          title: `${entry.label} connected`,
          description: `${res.message} (${res.latencyMs} ms)`,
          variant: 'success',
        });
      } else {
        pushToast({
          title: `${entry.label} test failed`,
          description: res.error || res.message,
          variant: 'error',
        });
      }
    } catch (err) {
      pushToast({
        title: 'Connection test failed',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'error',
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteProvider.mutateAsync(deleteTarget.id);
      pushToast({ title: 'AI provider removed', description: deleteTarget.label });
      setDeleteTarget(null);
    } catch (err) {
      pushToast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unable to delete provider.',
        variant: 'error',
      });
    }
  };

  const isSaving = createProvider.isPending || updateProvider.isPending;

  return (
    <div className="space-y-6">
      {/* Header + Failover Summary */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Multi-Model AI Providers & Failover
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Add multiple Google Gemini API keys and free text AI model endpoints. API keys are encrypted on the server and tried in priority order if a quota limit or error occurs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={aiAutoChatEnabled}
              aria-label="Toggle AI with Auto Chat"
              disabled={toggleAutoReply.isPending || !aiBundle?.settings}
              onClick={() => void handleToggleAutoChat()}
              className={`inline-flex h-9 items-center gap-2.5 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
                aiAutoChatEnabled
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/80'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700/80'
              }`}
            >
              {toggleAutoReply.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <Bot className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="whitespace-nowrap">
                {aiAutoChatEnabled ? 'AI Auto Chat: ON' : 'AI Auto Chat: OFF'}
              </span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                  aiAutoChatEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                    aiAutoChatEnabled ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
            <Button size="sm" onClick={() => openCreateModal()}>
              <Plus className="h-4 w-4" />
              Add Model API
            </Button>
          </div>
        </div>

        {/* Failover Order Strip */}
        <div className="border-t border-slate-100 dark:border-slate-800 pt-3.5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Active Failover Chain</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {enabledOrdered.map((p, idx) => (
              <div key={p.id} className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-800 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100">
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    #{idx + 1}
                  </span>
                  <span className="font-medium">{p.label}</span>
                  <span className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                    ({p.model})
                  </span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              </div>
            ))}
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
              <Server className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <span>
                Built-in Gemini{' '}
                {serverDefaultGeminiConfigured ? '(Configured)' : '(Not Configured)'}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Quick-Add Presets */}
      {presets.length > 0 && (
        <div className="space-y-2.5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Quick-Add Provider
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {presets.map((preset) => (
              <button
                key={preset.provider}
                type="button"
                onClick={() => openCreateModal(preset)}
                className="group rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-colors hover:border-blue-400 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-600 dark:hover:bg-slate-800/70 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {preset.name}
                  </span>
                  <Plus className="h-4 w-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 shrink-0" />
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                  {preset.description}
                </p>
                {preset.defaultModel && (
                  <p className="mt-2 font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    {preset.defaultModel}
                  </p>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Configured Providers List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Configured Providers ({providers.length})
          </h4>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Lower priority number runs first
          </span>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 flex items-center justify-center gap-2 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading AI providers...
          </div>
        ) : providers.length === 0 ? (
          <EmptyState
            icon={Cpu}
            title="No custom AI model APIs added yet"
            description="Add multiple Google Gemini API keys or free text AI model endpoints (Groq, OpenRouter Free, Mistral, Hugging Face, Together AI) for automatic failover."
            action={
              <Button size="sm" onClick={() => openCreateModal()}>
                <Plus className="h-4 w-4" />
                Add Your First Model API
              </Button>
            }
          />
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:divide-slate-800 overflow-hidden">
            {providers.map((entry) => {
              const preset = presetMap.get(entry.provider);
              const tone = !entry.enabled
                ? 'neutral'
                : entry.lastStatus === 'ok'
                  ? 'success'
                  : entry.lastStatus === 'error'
                    ? 'danger'
                    : 'info';
              const statusLabel = !entry.enabled
                ? 'Paused'
                : entry.lastStatus === 'ok'
                  ? 'Connected'
                  : entry.lastStatus === 'error'
                    ? 'Error'
                    : 'Untested';

              return (
                <div
                  key={entry.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center gap-4"
                >
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono font-semibold text-slate-700 tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      P{entry.priority}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {entry.label}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {preset?.name ?? entry.provider}
                        </span>
                        {entry.isFreeTier && (
                          <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                            Free Tier
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-mono text-[11px]">{entry.model}</span>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          <KeyRound className="h-3 w-3" />
                          {entry.hasApiKey ? entry.maskedApiKey : 'No API key'}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                          {entry.successCount} ok / {entry.errorCount} err
                        </span>
                        {entry.lastUsedAt && (
                          <span className="text-slate-400 dark:text-slate-500">
                            Used {formatRelativeTime(entry.lastUsedAt)}
                          </span>
                        )}
                      </div>
                      {entry.lastStatus === 'error' && entry.lastError && (
                        <p className="text-xs text-red-600 dark:text-red-400 truncate max-w-2xl">
                          {entry.lastError}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <StatusIndicator tone={tone} label={statusLabel} className="mr-2" />
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={testingId === entry.id}
                      onClick={() => handleTest(entry)}
                    >
                      {testingId === entry.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      Test
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Edit ${entry.label}`}
                      onClick={() => openEditModal(entry)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Switch
                      checked={entry.enabled}
                      aria-label={`Enable ${entry.label}`}
                      onCheckedChange={(checked) => handleToggleEnabled(entry, checked)}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${entry.label}`}
                      className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                      onClick={() => setDeleteTarget(entry)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Built-in Server Fallback Row */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <Server className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Built-in Server Gemini Fallback
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Automatically runs last if no custom providers are enabled or if all custom APIs fail. Managed via server environment variable{' '}
                <code className="font-mono text-[11px]">GEMINI_API_KEY</code>.
              </p>
            </div>
          </div>
          <StatusIndicator
            tone={serverDefaultGeminiConfigured ? 'success' : 'warning'}
            label={serverDefaultGeminiConfigured ? 'Server Key Active' : 'Not Set on Server'}
          />
        </div>
      </div>

      {/* Add / Edit Dialog */}
      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editingProvider ? 'Edit AI Model API' : 'Add AI Model API'}
        description="Keys are encrypted at rest on the server and never sent back in plain text."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Provider
              </label>
              <Select
                value={form.provider}
                onChange={(e) => handleProviderKindChange(e.target.value as AiProviderKind)}
              >
                {presets.map((p) => (
                  <option key={p.provider} value={p.provider}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Display Label
              </label>
              <Input
                value={form.label}
                onChange={(e) => setForm((p) => ({ ...p, label: e.target.value }))}
                placeholder="e.g. Gemini Backup Key #2"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Model ID
              </label>
              <Input
                list="ai-provider-model-suggestions"
                value={form.model}
                onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
                placeholder={activePreset?.defaultModel || 'Enter model identifier'}
                className="font-mono text-xs"
                required
              />
              <datalist id="ai-provider-model-suggestions">
                {(activePreset?.suggestedModels ?? []).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Priority (1 = first)
              </label>
              <Input
                type="number"
                min={1}
                max={999}
                value={form.priority}
                onChange={(e) =>
                  setForm((p) => ({ ...p, priority: Math.max(1, Number(e.target.value) || 1) }))
                }
                className="tabular-nums"
              />
            </div>
          </div>

          {form.provider !== 'gemini' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                HTTPS API Base URL
              </label>
              <Input
                value={form.baseUrl}
                onChange={(e) => setForm((p) => ({ ...p, baseUrl: e.target.value }))}
                placeholder="https://api.groq.com/openai/v1"
                className="font-mono text-xs"
                required
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Only public HTTPS OpenAI-compatible endpoints are accepted. Private and local network addresses are blocked automatically.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              API Key{' '}
              {editingProvider?.hasApiKey
                ? `(Saved: ${editingProvider.maskedApiKey} — leave blank to keep)`
                : form.provider === 'gemini'
                  ? '(Required)'
                  : '(Optional for public free endpoints)'}
            </label>
            <Input
              type="password"
              autoComplete="off"
              value={form.apiKey}
              disabled={form.clearApiKey}
              onChange={(e) => setForm((p) => ({ ...p, apiKey: e.target.value }))}
              placeholder={
                editingProvider?.hasApiKey
                  ? 'Enter a new key to replace the saved key'
                  : form.provider === 'gemini'
                    ? 'Paste your Gemini API key'
                    : 'Paste API key if required by this provider'
              }
            />
            {editingProvider?.hasApiKey && form.provider !== 'gemini' && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.clearApiKey}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      clearApiKey: e.target.checked,
                      apiKey: e.target.checked ? '' : p.apiKey,
                    }))
                  }
                  className="rounded border-slate-300"
                />
                Remove saved API key
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-3">
            <div className="flex items-center gap-2.5">
              <Switch
                checked={form.enabled}
                aria-label="Enable provider immediately"
                onCheckedChange={(enabled) => setForm((p) => ({ ...p, enabled }))}
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Enabled for failover
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <Switch
                checked={form.isFreeTier}
                aria-label="Mark as free tier"
                onCheckedChange={(isFreeTier) => setForm((p) => ({ ...p, isFreeTier }))}
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Free Tier model
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSaving}>
              {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editingProvider ? 'Save Changes' : 'Add Provider'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Remove AI Provider?"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.label}" (${deleteTarget.model}) from this workspace? Its encrypted key will be deleted permanently.`
            : undefined
        }
        maxWidth="max-w-md"
      >
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={deleteProvider.isPending}
            onClick={handleConfirmDelete}
          >
            {deleteProvider.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Remove
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
