import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Lock,
  MessageSquare,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  useBillingAuditQuery,
  useUpdateWidgetConfigMutation,
  useWidgetConfigQuery,
} from '@/hooks/useQueries';
import { getChannelEntitlements, getPlanDefinition, PLAN_MAP } from '@/lib/plans';
import { SERVER_ORIGIN } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { ChatWidgetConfig } from '@/types';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Select, Textarea } from '@/components/ui/input';
import { TableSkeleton } from '@/components/ui/query-state';
import { Switch } from '@/components/ui/switch';
import { SegmentedControl } from '@/components/ui/tabs';

const LOGO_MARKS: Array<{
  id: ChatWidgetConfig['logoMark'];
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'bubble', label: 'Chat Bubble', Icon: MessageSquare },
  { id: 'spark', label: 'Concierge Spark', Icon: Sparkles },
  { id: 'shield', label: 'Verified Shield', Icon: ShieldCheck },
  { id: 'bolt', label: 'Fast Bolt', Icon: Zap },
];

const COLOR_SWATCHES = ['#2563EB', '#0F172A', '#059669', '#D97706', '#DC2626', '#4F46E5'];

const LANGUAGE_GREETINGS: Record<string, { sendLabel: string; startLabel: string; placeholder: string }> = {
  English: { sendLabel: 'Submit Offline Message', startLabel: 'Start Chat', placeholder: 'Write a message...' },
  Spanish: { sendLabel: 'Enviar mensaje', startLabel: 'Iniciar chat', placeholder: 'Escribe un mensaje...' },
  French: { sendLabel: 'Envoyer le message', startLabel: 'Démarrer le chat', placeholder: 'Écrivez un message...' },
  German: { sendLabel: 'Nachricht senden', startLabel: 'Chat starten', placeholder: 'Nachricht schreiben...' },
  Bengali: { sendLabel: 'বার্তা পাঠান', startLabel: 'চ্যাট শুরু করুন', placeholder: 'বার্তা লিখুন...' },
  Japanese: { sendLabel: '送信する', startLabel: 'チャットを開始', placeholder: 'メッセージを入力...' },
};

export function WidgetPage() {
  const {
    widgetConfig,
    setWidgetConfig,
    activeWorkspaceId,
    currentUser,
    pushToast,
    setActiveSection,
  } = useAppStore();

  const { data: billingData, isLoading: billingLoading } = useBillingAuditQuery();
  const channelEntitlements = getChannelEntitlements(billingData?.subscription);
  const currentPlanId = billingData?.subscription.planId ?? 'Starter';
  const currentPlanDef = getPlanDefinition(currentPlanId);
  const canAccessWidget = channelEntitlements.widgetAccess;

  const serverWidgetQuery = useWidgetConfigQuery(canAccessWidget);
  const updateWidgetMutation = useUpdateWidgetConfigMutation();

  useEffect(() => {
    if (serverWidgetQuery.data) {
      setWidgetConfig(serverWidgetQuery.data);
    }
  }, [serverWidgetQuery.data, setWidgetConfig]);

  const [widgetOpen, setWidgetOpen] = useState(true);
  const [previewState, setPreviewState] = useState<'online' | 'prechat' | 'offline'>('online');
  const [snippetTab, setSnippetTab] = useState<'html' | 'react'>('html');
  const [copied, setCopied] = useState(false);

  const [newDomain, setNewDomain] = useState('');
  const [visitorName, setVisitorName] = useState('');
  const [visitorEmail, setVisitorEmail] = useState('');
  const [visitorDept, setVisitorDept] = useState('Customer Operations');
  const [offlineNote, setOfflineNote] = useState('');
  const [offlineSubmitted, setOfflineSubmitted] = useState(false);

  const [previewInput, setPreviewInput] = useState('');
  const [previewMessages, setPreviewMessages] = useState([
    { from: 'agent', text: 'Hi there! How can our specialists assist you today?' },
  ]);

  if (billingLoading) {
    return (
      <div className="p-5 lg:p-6 max-w-7xl mx-auto">
        <TableSkeleton rows={4} />
      </div>
    );
  }

  if (!canAccessWidget) {
    return (
      <div className="p-5 lg:p-6 max-w-4xl mx-auto">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900 space-y-6">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
              <Lock className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {channelEntitlements.packageActive
                  ? 'Website Live Chat Widget · Scale Pro Exclusive'
                  : 'Website Live Chat Widget · No Active Package'}
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {channelEntitlements.packageActive ? (
                  <>
                    Your workspace is currently on the <strong>{currentPlanDef.name}</strong> plan ({currentPlanDef.monthlyPrice.toLocaleString('en-US')} BDT/month). Website Live Chat Widget is exclusively available to <strong>Scale Pro</strong> subscribers ({PLAN_MAP.Scale.monthlyPrice.toLocaleString('en-US')} BDT/month).
                  </>
                ) : (
                  <>
                    No package is currently active for this workspace. Activate the <strong>Scale Pro</strong> package ({PLAN_MAP.Scale.monthlyPrice.toLocaleString('en-US')} BDT/month) in Billing to unlock the Website Live Chat Widget and all social channels.
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-3">
              Included in Scale Pro ({PLAN_MAP.Scale.monthlyPrice.toLocaleString('en-US')} BDT / month)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm text-slate-700 dark:text-slate-300">
              {PLAN_MAP.Scale.features.map((feat) => (
                <div key={feat} className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{feat}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pay securely via bKash, Nagad, Rocket, Card, or Bank Transfer to unlock immediately.
            </p>
            <Button onClick={() => setActiveSection('billing')}>
              Upgrade to Scale Pro (5,000 BDT/mo)
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const scriptBase = SERVER_ORIGIN || (typeof window !== 'undefined' ? window.location.origin : '');
  const wsParam = activeWorkspaceId || 'YOUR_WORKSPACE_ID';

  const htmlSnippet = `<script
  src="${scriptBase}/widget.js"
  data-workspace="${wsParam}"
  data-accent="${widgetConfig.accentColor}"
  data-position="${widgetConfig.position}"
  data-lang="${widgetConfig.language}"
  async
></script>`;

  const reactSnippet = `import { useEffect } from 'react';

export function RelayDeskWidget() {
  useEffect(() => {
    const script = document.createElement('script');
    script.src = '${scriptBase}/widget.js';
    script.async = true;
    script.dataset.workspace = '${wsParam}';
    script.dataset.accent = '${widgetConfig.accentColor}';
    script.dataset.position = '${widgetConfig.position}';
    document.body.appendChild(script);
    return () => { script.remove(); };
  }, []);
  return null;
}`;

  const activeSnippet = snippetTab === 'html' ? htmlSnippet : reactSnippet;

  const handleSaveWidget = async () => {
    try {
      await updateWidgetMutation.mutateAsync(widgetConfig);
      pushToast({ title: 'Live Chat Widget settings saved', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Unable to save widget settings',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    }
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(activeSnippet);
    setCopied(true);
    pushToast({ title: 'Install snippet copied', variant: 'success' });
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSendPreview = () => {
    if (!previewInput.trim()) return;
    const text = previewInput.trim();
    setPreviewInput('');
    setPreviewMessages((prev) => [
      ...prev,
      { from: 'visitor', text },
      { from: 'agent', text: 'Thanks! A specialist will follow up right inside this thread.' },
    ]);
  };

  const ActiveLogo =
    LOGO_MARKS.find((m) => m.id === widgetConfig.logoMark)?.Icon ?? MessageSquare;
  const langCopy = LANGUAGE_GREETINGS[widgetConfig.language] ?? LANGUAGE_GREETINGS.English;

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Website Live Chat Widget
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Unlocked with Scale Pro. Customize branding, pre-chat & offline forms, localization, domain allowlists, and install snippets.
          </p>
        </div>
        <Button onClick={() => void handleSaveWidget()} disabled={updateWidgetMutation.isPending}>
          <Save className="h-4 w-4" />
          {updateWidgetMutation.isPending ? 'Saving...' : 'Save Widget Settings'}
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Configuration Stack */}
        <div className="lg:col-span-5 space-y-5">
          {/* Appearance, Logo, Color & Position */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Appearance, Logo & Positioning
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Brand Title</label>
                <Input
                  value={widgetConfig.brandName}
                  onChange={(e) => setWidgetConfig({ ...widgetConfig, brandName: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Widget Language</label>
                <Select
                  value={widgetConfig.language}
                  onChange={(e) => setWidgetConfig({ ...widgetConfig, language: e.target.value })}
                >
                  {Object.keys(LANGUAGE_GREETINGS).map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5">Launcher Logo Mark</label>
              <div className="grid grid-cols-4 gap-2">
                {LOGO_MARKS.map(({ id, label, Icon }) => {
                  const active = widgetConfig.logoMark === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setWidgetConfig({ ...widgetConfig, logoMark: id })}
                      className={`flex flex-col items-center gap-1 rounded-lg border p-2 text-[11px] font-medium cursor-pointer transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-400'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="truncate w-full text-center">{label.split(' ')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Welcome Heading</label>
              <Input
                value={widgetConfig.welcomeHeading}
                onChange={(e) =>
                  setWidgetConfig({ ...widgetConfig, welcomeHeading: e.target.value })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Welcome Subtitle</label>
              <Textarea
                rows={2}
                value={widgetConfig.welcomeSubtext}
                onChange={(e) =>
                  setWidgetConfig({ ...widgetConfig, welcomeSubtext: e.target.value })
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Brand Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Widget accent color"
                    value={widgetConfig.accentColor}
                    onChange={(e) =>
                      setWidgetConfig({ ...widgetConfig, accentColor: e.target.value })
                    }
                    className="h-9 w-11 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                  />
                  <Input
                    className="h-9 font-mono text-xs"
                    value={widgetConfig.accentColor}
                    onChange={(e) =>
                      setWidgetConfig({ ...widgetConfig, accentColor: e.target.value })
                    }
                  />
                </div>
                <div className="flex items-center gap-1.5 mt-2">
                  {COLOR_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Color ${hex}`}
                      onClick={() => setWidgetConfig({ ...widgetConfig, accentColor: hex })}
                      className="h-5 w-5 rounded border border-white/50 shadow-sm cursor-pointer"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Screen Position</label>
                <Select
                  value={widgetConfig.position}
                  onChange={(e) =>
                    setWidgetConfig({
                      ...widgetConfig,
                      position: e.target.value as 'bottom-right' | 'bottom-left',
                    })
                  }
                >
                  <option value="bottom-right">Bottom Right</option>
                  <option value="bottom-left">Bottom Left</option>
                </Select>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <span className="text-slate-700 dark:text-slate-300">Show agent avatars</span>
              <Switch
                checked={widgetConfig.showAgentAvatars}
                onCheckedChange={(showAgentAvatars) =>
                  setWidgetConfig({ ...widgetConfig, showAgentAvatars })
                }
              />
            </div>
          </div>

          {/* Pre-Chat Form & Offline Message Form */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Pre-Chat & Offline Message Forms
            </h3>

            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-700 dark:text-slate-300">
                Require pre-chat intake form
              </span>
              <Switch
                checked={widgetConfig.requirePreChatEmail}
                onCheckedChange={(requirePreChatEmail) =>
                  setWidgetConfig({ ...widgetConfig, requirePreChatEmail })
                }
              />
            </div>

            {widgetConfig.requirePreChatEmail && (
              <div className="flex flex-wrap gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
                <Checkbox
                  label="Visitor Name"
                  checked={widgetConfig.preChatFields.name}
                  onCheckedChange={(name) =>
                    setWidgetConfig({
                      ...widgetConfig,
                      preChatFields: { ...widgetConfig.preChatFields, name },
                    })
                  }
                />
                <Checkbox
                  label="Work Email"
                  checked={widgetConfig.preChatFields.email}
                  onCheckedChange={(email) =>
                    setWidgetConfig({
                      ...widgetConfig,
                      preChatFields: { ...widgetConfig.preChatFields, email },
                    })
                  }
                />
                <Checkbox
                  label="Department"
                  checked={widgetConfig.preChatFields.department}
                  onCheckedChange={(department) =>
                    setWidgetConfig({
                      ...widgetConfig,
                      preChatFields: { ...widgetConfig.preChatFields, department },
                    })
                  }
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">Offline Form Heading</label>
              <Input
                value={widgetConfig.offlineHeading}
                onChange={(e) =>
                  setWidgetConfig({ ...widgetConfig, offlineHeading: e.target.value })
                }
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Offline Auto-Notice</label>
              <Textarea
                rows={2}
                value={widgetConfig.offlineMessage}
                onChange={(e) =>
                  setWidgetConfig({ ...widgetConfig, offlineMessage: e.target.value })
                }
              />
            </div>
          </div>

          {/* Domain Allowlist */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-slate-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Authorized Domain Allowlist
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Restrict widget loading strictly to verified storefront and help center origins.
            </p>
            <div className="space-y-1.5">
              {widgetConfig.allowedDomains.map((dom) => (
                <div
                  key={dom}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono dark:border-slate-800"
                >
                  <span className="text-slate-800 dark:text-slate-200">{dom}</span>
                  <button
                    type="button"
                    aria-label={`Remove domain ${dom}`}
                    onClick={() =>
                      setWidgetConfig({
                        ...widgetConfig,
                        allowedDomains: widgetConfig.allowedDomains.filter((d) => d !== dom),
                      })
                    }
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                className="h-8 text-xs font-mono"
                placeholder="app.yourdomain.com"
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!newDomain.trim()}
                onClick={() => {
                  const clean = newDomain.trim().toLowerCase().replace(/^https?:\/\//, '');
                  if (clean && !widgetConfig.allowedDomains.includes(clean)) {
                    setWidgetConfig({
                      ...widgetConfig,
                      allowedDomains: [...widgetConfig.allowedDomains, clean],
                    });
                  }
                  setNewDomain('');
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </Button>
            </div>
          </div>
        </div>

        {/* Right Preview & Installation Instructions */}
        <div className="lg:col-span-7 space-y-5">
          {/* Interactive Preview Canvas */}
          <div className="rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950 p-6 min-h-[540px] relative flex flex-col justify-between overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <SegmentedControl
                value={previewState}
                onChange={(mode) => {
                  setPreviewState(mode);
                  setOfflineSubmitted(false);
                  setWidgetOpen(true);
                }}
                options={[
                  { id: 'online', label: 'Online Chat' },
                  { id: 'prechat', label: 'Pre-Chat Form' },
                  { id: 'offline', label: 'Offline Form' },
                ]}
              />
              <Button variant="outline" size="sm" onClick={() => setWidgetOpen(!widgetOpen)}>
                {widgetOpen ? 'Minimize Widget' : 'Open Widget'}
              </Button>
            </div>

            <div
              className={`mt-6 flex flex-col ${
                widgetConfig.position === 'bottom-left' ? 'items-start' : 'items-end'
              } gap-3`}
            >
              {widgetOpen && (
                <div className="w-full max-w-[356px] rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                  <div
                    className="p-4 text-white"
                    style={{ backgroundColor: widgetConfig.accentColor }}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        {widgetConfig.showAgentAvatars ? (
                          <Avatar
                            src={currentUser.avatarUrl}
                            name={currentUser.name || widgetConfig.brandName || 'Support'}
                            size="sm"
                          />
                        ) : (
                          <div className="h-8 w-8 rounded-full bg-white/20 flex items-center justify-center">
                            <ActiveLogo className="h-4 w-4" />
                          </div>
                        )}
                        <div>
                          <p className="text-sm font-semibold">{widgetConfig.brandName}</p>
                          <p className="text-[11px] opacity-90">
                            {previewState === 'offline'
                              ? 'Away · Replies next business morning'
                              : `Typically replies in 2m · ${widgetConfig.language}`}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWidgetOpen(false)}
                        aria-label="Close widget preview"
                        className="p-1 rounded hover:bg-black/15 cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="mt-3 text-sm font-semibold">
                      {previewState === 'offline'
                        ? widgetConfig.offlineHeading
                        : widgetConfig.welcomeHeading}
                    </p>
                    <p className="mt-0.5 text-xs opacity-90">
                      {previewState === 'offline'
                        ? widgetConfig.offlineMessage
                        : widgetConfig.welcomeSubtext}
                    </p>
                  </div>

                  {previewState === 'prechat' && (
                    <div className="p-4 space-y-3">
                      {widgetConfig.preChatFields.name && (
                        <Input
                          placeholder="Your name"
                          value={visitorName}
                          onChange={(e) => setVisitorName(e.target.value)}
                        />
                      )}
                      {widgetConfig.preChatFields.email && (
                        <Input
                          type="email"
                          placeholder="you@domain.com"
                          value={visitorEmail}
                          onChange={(e) => setVisitorEmail(e.target.value)}
                        />
                      )}
                      {widgetConfig.preChatFields.department && (
                        <Select
                          value={visitorDept}
                          onChange={(e) => setVisitorDept(e.target.value)}
                        >
                          <option value="Customer Operations">Order & Shipping</option>
                          <option value="Technical Support">Technical Support</option>
                          <option value="Returns & Billing">Billing & VAT</option>
                        </Select>
                      )}
                      <Button
                        className="w-full"
                        style={{ backgroundColor: widgetConfig.accentColor }}
                        onClick={() => setPreviewState('online')}
                      >
                        {langCopy.startLabel}
                      </Button>
                    </div>
                  )}

                  {previewState === 'offline' && (
                    <div className="p-4 space-y-3">
                      {offlineSubmitted ? (
                        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                          Message logged! Our team will follow up at{' '}
                          <span className="font-semibold">{visitorEmail || 'your email'}</span>.
                        </div>
                      ) : (
                        <>
                          <Input
                            type="email"
                            placeholder="you@domain.com"
                            value={visitorEmail}
                            onChange={(e) => setVisitorEmail(e.target.value)}
                          />
                          <Textarea
                            rows={3}
                            placeholder={langCopy.placeholder}
                            value={offlineNote}
                            onChange={(e) => setOfflineNote(e.target.value)}
                          />
                          <Button
                            className="w-full"
                            style={{ backgroundColor: widgetConfig.accentColor }}
                            onClick={() => {
                              setOfflineSubmitted(true);
                              setOfflineNote('');
                            }}
                          >
                            {langCopy.sendLabel}
                          </Button>
                        </>
                      )}
                    </div>
                  )}

                  {previewState === 'online' && (
                    <>
                      <div className="h-56 overflow-y-auto p-3.5 space-y-2.5 bg-slate-50/70 dark:bg-slate-950/60">
                        {previewMessages.map((m, idx) => (
                          <div
                            key={idx}
                            className={`max-w-[85%] rounded-xl px-3 py-2 text-xs ${
                              m.from === 'visitor'
                                ? 'ml-auto text-white'
                                : 'bg-white border border-slate-200 text-slate-800 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-200'
                            }`}
                            style={
                              m.from === 'visitor'
                                ? { backgroundColor: widgetConfig.accentColor }
                                : undefined
                            }
                          >
                            {m.text}
                          </div>
                        ))}
                      </div>
                      <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 flex gap-2">
                        <Input
                          className="h-9 text-xs"
                          placeholder={langCopy.placeholder}
                          value={previewInput}
                          onChange={(e) => setPreviewInput(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleSendPreview()}
                        />
                        <Button
                          size="icon"
                          onClick={handleSendPreview}
                          style={{ backgroundColor: widgetConfig.accentColor }}
                          aria-label="Send test message"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setWidgetOpen(!widgetOpen)}
                aria-label="Toggle widget launcher"
                className="flex h-12 w-12 items-center justify-center rounded-full text-white shadow-lg cursor-pointer transition-transform hover:scale-105"
                style={{ backgroundColor: widgetConfig.accentColor }}
              >
                <ActiveLogo className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Installation Instructions */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Installation Instructions
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Paste before the closing &lt;/body&gt; tag or mount in your React / Next.js layout.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <SegmentedControl
                  value={snippetTab}
                  onChange={setSnippetTab}
                  options={[
                    { id: 'html', label: 'HTML Script' },
                    { id: 'react', label: 'React / Next.js' },
                  ]}
                />
                <Button variant="outline" size="sm" onClick={handleCopy}>
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>
            <pre className="rounded-lg bg-slate-950 text-slate-200 p-3.5 text-[11px] font-mono overflow-x-auto leading-relaxed">
              {activeSnippet}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
