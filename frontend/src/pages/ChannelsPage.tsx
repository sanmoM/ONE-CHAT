import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Activity,
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Info,
  KeyRound,
  Layers,
  Lock,
  MessageSquareCode,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Square,
  Trash2,
  Webhook,
} from 'lucide-react';
import {
  useBillingAuditQuery,
  useChannelsQuery,
  useClearMessengerEventsMutation,
  useClearTelegramEventsMutation,
  useConnectMetaSuiteMutation,
  useCreateChannelMutation,
  useEnableTelegramPollingMutation,
  useMessengerStateQuery,
  useNgrokStatusQuery,
  useSaveMessengerConfigMutation,
  useSaveTelegramConfigMutation,
  useSetTelegramWebhookMutation,
  useStartNgrokMutation,
  useStopNgrokMutation,
  useSyncMessengerMessagesMutation,
  useSyncTelegramMessagesMutation,
  useTeamsQuery,
  useTelegramStateQuery,
  useTestMessengerVerifyMutation,
  useTestTelegramBotMutation,
  useUpdateChannelMutation,
  useVerifyChannelWebhookMutation,
} from '@/hooks/useQueries';
import { PLATFORM_SETUP_GUIDES, SetupGuideKey } from '@/data/channelSetupGuides';
import {
  formatBdt,
  getChannelEntitlements,
  getRequiredPlanForChannel,
  PLAN_LIST,
  PLAN_MAP,
} from '@/lib/plans';
import { SERVER_ORIGIN } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { ChannelAccount, ChannelType } from '@/types';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog } from '@/components/ui/dialog';
import { Drawer } from '@/components/ui/drawer';
import { SegmentedControl } from '@/components/ui/tabs';
import { EmptyState, StatusIndicator } from '@/components/ui/status-indicator';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { CHANNEL_META, ChannelIcon } from '@/components/shared/ChannelMark';
import { cn } from '@/lib/utils';

const addChannelSchema = z.object({
  type: z.enum(['whatsapp', 'instagram', 'facebook', 'telegram', 'linkedin', 'tiktok', 'webchat']),
  name: z.string().min(2, 'Display name is required'),
  handle: z.string().min(2, 'Enter page handle, phone, or @BotUsername'),
  platformIdValue: z.string().optional(),
  autoAssignTeam: z.string().min(1),
});

const GUIDE_ORDER: SetupGuideKey[] = [
  'meta_suite',
  'whatsapp',
  'instagram',
  'facebook',
  'telegram',
  'webchat',
  'tiktok',
  'linkedin',
];

const DEFAULT_ADD_VALUES: Record<ChannelType, { name: string; handle: string; platformIdValue: string }> = {
  whatsapp: {
    name: 'WhatsApp Business Cloud',
    handle: '',
    platformIdValue: '',
  },
  instagram: {
    name: 'Instagram Direct',
    handle: '',
    platformIdValue: '',
  },
  facebook: {
    name: 'Facebook Messenger',
    handle: '',
    platformIdValue: '',
  },
  telegram: {
    name: 'Telegram Support Bot',
    handle: '',
    platformIdValue: '',
  },
  webchat: {
    name: 'Website Live Chat',
    handle: '',
    platformIdValue: '',
  },
  tiktok: {
    name: 'TikTok Business Messages',
    handle: '',
    platformIdValue: '',
  },
  linkedin: {
    name: 'LinkedIn Messaging',
    handle: '',
    platformIdValue: '',
  },
};

export function ChannelsPage() {
  const { data: billingData, isLoading: billingLoading } = useBillingAuditQuery();
  const channelEntitlements = getChannelEntitlements(billingData?.subscription);
  const packageActive = billingLoading ? false : channelEntitlements.packageActive;
  const { data: channels = [] } = useChannelsQuery(packageActive);
  const { data: teams = [] } = useTeamsQuery();
  const { data: messengerState } = useMessengerStateQuery(packageActive);
  const { data: telegramState } = useTelegramStateQuery(packageActive);
  const { data: ngrokStatus } = useNgrokStatusQuery();
  const createChannel = useCreateChannelMutation();
  const updateChannel = useUpdateChannelMutation();
  const verifyWebhook = useVerifyChannelWebhookMutation();
  const connectMetaSuite = useConnectMetaSuiteMutation();
  const saveMessengerConfig = useSaveMessengerConfigMutation();
  const testMessengerVerify = useTestMessengerVerifyMutation();
  const clearMessengerEvents = useClearMessengerEventsMutation();
  const syncMessengerMessages = useSyncMessengerMessagesMutation();
  const saveTelegramConfig = useSaveTelegramConfigMutation();
  const testTelegramBot = useTestTelegramBotMutation();
  const syncTelegramMessages = useSyncTelegramMessagesMutation();
  const setTelegramWebhook = useSetTelegramWebhookMutation();
  const enableTelegramPolling = useEnableTelegramPollingMutation();
  const clearTelegramEvents = useClearTelegramEventsMutation();
  const startNgrok = useStartNgrokMutation();
  const stopNgrok = useStopNgrokMutation();
  const { pushToast, setActiveSection, activeWorkspaceId } = useAppStore();

  const [pageTab, setPageTab] = useState<
    'accounts' | 'messenger-live' | 'telegram-live' | 'guides' | 'meta-hub'
  >('accounts');
  const [selectedGuideKey, setSelectedGuideKey] = useState<SetupGuideKey>('meta_suite');

  const [filter, setFilter] = useState<'all' | 'connected' | 'attention' | 'disconnected'>('all');
  const [search, setSearch] = useState('');
  const [detailChannel, setDetailChannel] = useState<ChannelAccount | null>(null);
  const [drawerTab, setDrawerTab] = useState<'config' | 'guide'>('config');

  // Drawer editable configuration state (non-secret identifiers only)
  const [editName, setEditName] = useState('');
  const [editHandle, setEditHandle] = useState('');
  const [editPlatformId, setEditPlatformId] = useState('');
  const [editBusinessId, setEditBusinessId] = useState('');
  const [editTeam, setEditTeam] = useState('Customer Operations');
  const [editVerifyHint, setEditVerifyHint] = useState('');
  const [transientTokenInput, setTransientTokenInput] = useState('');
  const [webhookTestResult, setWebhookTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Add channel modal state
  const [addOpen, setAddOpen] = useState(false);
  const [oauthStep, setOauthStep] = useState<'form' | 'authorizing' | 'callback'>('form');
  const [oauthResult, setOauthResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [addTransientToken, setAddTransientToken] = useState('');
  const [disconnectTarget, setDisconnectTarget] = useState<ChannelAccount | null>(null);

  // Copy state feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Meta All-Platform Hub state
  const [metaAppId, setMetaAppId] = useState('');
  const [metaPortfolioId, setMetaPortfolioId] = useState('');
  const [metaVerifyHint, setMetaVerifyHint] = useState('');
  const [metaTeam, setMetaTeam] = useState('Customer Operations');
  const [metaTransientSecret, setMetaTransientSecret] = useState('');
  const [enableWhatsapp, setEnableWhatsapp] = useState(true);
  const [waPhoneId, setWaPhoneId] = useState('');
  const [waDisplayPhone, setWaDisplayPhone] = useState('');
  const [enableInstagram, setEnableInstagram] = useState(true);
  const [igAccountId, setIgAccountId] = useState('');
  const [igHandle, setIgHandle] = useState('');
  const [enableFacebook, setEnableFacebook] = useState(true);
  const [fbPageId, setFbPageId] = useState('');
  const [fbPageName, setFbPageName] = useState('');

  // Live Messenger Webhook configuration state
  const [msPageId, setMsPageId] = useState('');
  const [msPageName, setMsPageName] = useState('');
  const [msMetaAppId, setMsMetaAppId] = useState('');
  const [msVerifyToken, setMsVerifyToken] = useState('');
  const [msTeam, setMsTeam] = useState('Customer Operations');
  const [msAppSecretInput, setMsAppSecretInput] = useState('');
  const [msPageTokenInput, setMsPageTokenInput] = useState('');
  const [msTestBanner, setMsTestBanner] = useState<{ ok: boolean; message: string } | null>(null);

  // Live Telegram Bot configuration state
  const [tgBotUsername, setTgBotUsername] = useState('');
  const [tgTeam, setTgTeam] = useState('Customer Operations');
  const [tgBotTokenInput, setTgBotTokenInput] = useState('');
  const [tgWebhookSecretInput, setTgWebhookSecretInput] = useState('');
  const [tgTestBanner, setTgTestBanner] = useState<{ ok: boolean; message: string } | null>(null);

  // ngrok Tunnel transient inputs (never persisted in browser)
  const [ngrokAuthtokenInput, setNgrokAuthtokenInput] = useState('');
  const [ngrokDomainInput, setNgrokDomainInput] = useState('');
  const [ngrokError, setNgrokError] = useState<string | null>(null);
  const [metaHubBanner, setMetaHubBanner] = useState<{ ok: boolean; message: string } | null>(null);

  const form = useForm<z.infer<typeof addChannelSchema>>({
    resolver: zodResolver(addChannelSchema),
    defaultValues: {
      type: 'linkedin',
      name: DEFAULT_ADD_VALUES.linkedin.name,
      handle: DEFAULT_ADD_VALUES.linkedin.handle,
      platformIdValue: DEFAULT_ADD_VALUES.linkedin.platformIdValue,
      autoAssignTeam: 'Customer Operations',
    },
  });

  const selectedAddType = form.watch('type') as ChannelType;
  const activeDetail = channels.find((c) => c.id === detailChannel?.id) ?? detailChannel;

  useEffect(() => {
    if (!activeDetail) return;
    setEditName(activeDetail.name);
    setEditHandle(activeDetail.handle);
    setEditPlatformId(activeDetail.platformIdValue ?? '');
    setEditBusinessId(activeDetail.businessAccountId ?? '');
    setEditTeam(activeDetail.autoAssignTeam ?? 'Customer Operations');
    setEditVerifyHint(activeDetail.verifyTokenHint ?? '');
    setTransientTokenInput('');
    setWebhookTestResult(null);
  }, [activeDetail?.id]);

  useEffect(() => {
    if (!messengerState?.config) return;
    setMsPageId(messengerState.config.pageId || '');
    setMsPageName(messengerState.config.pageName || '');
    setMsMetaAppId(messengerState.config.metaAppId || '');
    setMsVerifyToken(messengerState.config.verifyToken || '');
    setMsTeam(messengerState.config.autoAssignTeam || 'Customer Operations');
    setMetaAppId((prev) => prev || messengerState.config.metaAppId || '');
    setFbPageId((prev) => prev || messengerState.config.pageId || '');
    setFbPageName((prev) => prev || messengerState.config.pageName || '');
  }, [
    messengerState?.config?.pageId,
    messengerState?.config?.pageName,
    messengerState?.config?.metaAppId,
    messengerState?.config?.verifyToken,
    messengerState?.config?.autoAssignTeam,
  ]);

  useEffect(() => {
    if (!telegramState?.config) return;
    setTgBotUsername(telegramState.config.botUsername || '');
    setTgTeam(telegramState.config.autoAssignTeam || 'Customer Operations');
  }, [telegramState?.config?.botUsername, telegramState?.config?.autoAssignTeam]);

  const copyText = (key: string, value: string, label: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    pushToast({ title: `${label} copied`, variant: 'success' });
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const openAddForType = (type: ChannelType) => {
    const preset = DEFAULT_ADD_VALUES[type];
    form.reset({
      type,
      name: preset.name,
      handle: preset.handle,
      platformIdValue: preset.platformIdValue,
      autoAssignTeam: teams[0]?.name ?? 'Customer Operations',
    });
    setAddTransientToken('');
    setOauthStep('form');
    setOauthResult(null);
    setAddOpen(true);
  };

  const handleChannelTypeSwitch = (nextType: ChannelType) => {
    const preset = DEFAULT_ADD_VALUES[nextType];
    form.setValue('type', nextType);
    form.setValue('name', preset.name);
    form.setValue('handle', preset.handle);
    form.setValue('platformIdValue', preset.platformIdValue);
  };

  const handleOAuthConnect = form.handleSubmit(async (values) => {
    setOauthStep('authorizing');
    const guide = PLATFORM_SETUP_GUIDES[values.type as ChannelType];

    try {
      if (values.type === 'facebook') {
        const ms = await saveMessengerConfig.mutateAsync({
          pageId: values.platformIdValue?.trim() || '',
          pageName: values.handle.trim() || values.name.trim(),
          autoAssignTeam: values.autoAssignTeam,
          pageAccessToken: addTransientToken.trim() || undefined,
          disconnected: false,
        });
        setAddTransientToken('');
        setOauthResult(
          ms.config.verifiedAt
            ? {
                ok: true,
                message: `Facebook Page saved and Messenger Webhook is verified (${liveMessengerCallbackUrl}).`,
              }
            : {
                ok: false,
                message: `Page saved on server. Open the Messenger Webhook (Live) tab to copy your Callback URL and Verify Token into Meta for Developers.`,
              }
        );
        setOauthStep('callback');
        return;
      }

      if (values.type === 'telegram') {
        const tg = await saveTelegramConfig.mutateAsync({
          botUsername: values.platformIdValue?.trim() || values.handle.trim(),
          autoAssignTeam: values.autoAssignTeam,
          botToken: addTransientToken.trim() || undefined,
          disconnected: false,
        });
        setAddTransientToken('');
        setOauthResult(
          tg.config.hasBotToken
            ? {
                ok: true,
                message: `Telegram Bot ${tg.config.botUsername || ''} saved and live Bot API polling/webhook ready.`,
              }
            : {
                ok: false,
                message:
                  'Telegram Bot username saved. Add your @BotFather token to start receiving and replying to messages.',
              }
        );
        setOauthStep('callback');
        return;
      }

      await new Promise((r) => setTimeout(r, 450));
      await createChannel.mutateAsync({
        type: values.type as ChannelType,
        name: values.name,
        handle: values.handle,
        autoAssignTeam: values.autoAssignTeam,
        platformIdLabel: guide.primaryIdLabel,
        platformIdValue: values.platformIdValue?.trim() || '',
        oauthScopes: guide.requiredScopes,
        webhookEvents: guide.webhookEvents,
        oauthConnectedAs:
          values.type === 'tiktok'
            ? 'Pending Partner API Approval'
            : values.type === 'linkedin'
            ? 'LinkedIn App Pending Verification'
            : 'OAuth 2.0 Token Granted',
      });

      // Never keep raw credentials in client memory
      setAddTransientToken('');

      setOauthResult(
        values.type === 'tiktok'
          ? {
              ok: false,
              message:
                'Account staged. TikTok Business Messaging requires partner API review approval before inbound webhooks activate.',
            }
          : values.type === 'linkedin'
          ? {
              ok: false,
              message:
                'LinkedIn Organization URN staged. Complete LinkedIn Community Management / Messaging API verification and run Test Webhook.',
            }
          : {
              ok: true,
              message: `OAuth callback succeeded. ${values.name} is verified and receiving live webhooks.`,
            }
      );
      setOauthStep('callback');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to connect channel.';
      setOauthResult({ ok: false, message });
      setOauthStep('callback');
      pushToast({ title: 'Channel connection failed', description: message, variant: 'error' });
    }
  });

  const handleSaveDrawerConfig = async () => {
    if (!activeDetail) return;
    try {
      if (activeDetail.id === 'ch_tg_live' && transientTokenInput.trim()) {
        await saveTelegramConfig.mutateAsync({
          botUsername: editPlatformId.trim() || editHandle.trim(),
          autoAssignTeam: editTeam,
          botToken: transientTokenInput.trim(),
        });
      }
      await updateChannel.mutateAsync({
        id: activeDetail.id,
        name: editName.trim() || activeDetail.name,
        handle: editHandle.trim() || activeDetail.handle,
        platformIdValue: editPlatformId.trim(),
        businessAccountId: editBusinessId.trim(),
        autoAssignTeam: editTeam,
        verifyTokenHint: editVerifyHint.trim(),
        oauthConnectedAs: transientTokenInput.trim()
          ? `${CHANNEL_META[activeDetail.type].label} Token Rotated`
          : activeDetail.oauthConnectedAs,
      });
      setTransientTokenInput('');
      pushToast({
        title: `${editName} configuration saved`,
        description: 'Public identifiers and routing rules updated.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Unable to save configuration',
        description: err instanceof Error ? err.message : 'Server rejected channel update.',
        variant: 'error',
      });
    }
  };

  const handleRunWebhookTest = async () => {
    if (!activeDetail) return;
    try {
      const res = await verifyWebhook.mutateAsync(activeDetail.id);
      setWebhookTestResult({ ok: res.ok, message: res.message });
      pushToast({
        title: res.ok ? 'Webhook handshake verified' : 'Webhook verification pending',
        description: res.message,
        variant: res.ok ? 'success' : 'error',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Webhook test failed.';
      setWebhookTestResult({ ok: false, message });
      pushToast({ title: 'Webhook test failed', description: message, variant: 'error' });
    }
  };

  const handleSaveMetaSuite = async (e: React.FormEvent) => {
    e.preventDefault();
    setMetaHubBanner(null);

    if (!enableWhatsapp && !enableInstagram && !enableFacebook) {
      const msg = 'Enable WhatsApp, Instagram, or Messenger to link your Meta App.';
      setMetaHubBanner({ ok: false, message: msg });
      pushToast({
        title: 'Select at least one Meta platform',
        description: msg,
        variant: 'error',
      });
      return;
    }

    const hasAnyIdentifier = Boolean(
      metaAppId.trim() ||
        metaPortfolioId.trim() ||
        (enableWhatsapp && (waPhoneId.trim() || waDisplayPhone.trim())) ||
        (enableInstagram && (igAccountId.trim() || igHandle.trim())) ||
        (enableFacebook && (fbPageId.trim() || fbPageName.trim()))
    );

    if (!hasAnyIdentifier) {
      const msg =
        'Enter your Meta App ID or at least one WhatsApp, Instagram, or Facebook Page ID/handle before saving.';
      setMetaHubBanner({ ok: false, message: msg });
      pushToast({ title: 'Meta details required', description: msg, variant: 'error' });
      return;
    }

    try {
      const updated = await connectMetaSuite.mutateAsync({
        metaAppId: metaAppId.trim(),
        businessPortfolioId: metaPortfolioId.trim(),
        verifyTokenHint: metaVerifyHint.trim(),
        autoAssignTeam: metaTeam,
        pageAccessToken: metaTransientSecret.trim() || undefined,
        enableWhatsapp,
        whatsappPhoneId: waPhoneId.trim(),
        whatsappDisplayPhone: waDisplayPhone.trim(),
        enableInstagram,
        instagramAccountId: igAccountId.trim(),
        instagramHandle: igHandle.trim(),
        enableFacebook,
        facebookPageId: fbPageId.trim(),
        facebookPageName: fbPageName.trim(),
      });
      const usedToken = Boolean(metaTransientSecret.trim() || messengerState?.config.hasPageAccessToken);
      setMetaTransientSecret('');

      let syncNote = 'Shared Meta Graph webhook, access token, and Page configuration saved.';
      if (enableFacebook && usedToken) {
        try {
          const syncRes = await syncMessengerMessages.mutateAsync();
          syncNote = `Synced ${syncRes.syncedConversations} Facebook thread(s), ${syncRes.importedMessages} message(s)${syncRes.subscribed ? ' · Webhook subscribed' : ''}.`;
        } catch (syncErr) {
          syncNote =
            syncErr instanceof Error
              ? `Saved config, but Graph sync reported: ${syncErr.message}`
              : syncNote;
        }
      }

      const successMsg = `Meta All-Platform Chat synchronized (${updated.length} channel${updated.length === 1 ? '' : 's'} linked).`;
      setMetaHubBanner({ ok: true, message: `${successMsg} ${syncNote}` });
      pushToast({
        title: successMsg,
        description: syncNote,
        variant: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save Meta Suite configuration.';
      setMetaHubBanner({ ok: false, message: msg });
      pushToast({
        title: 'Meta Suite save failed',
        description: msg,
        variant: 'error',
      });
    }
  };

  const filtered = channels.filter((ch) => {
    const matchesStatus = filter === 'all' || ch.status === filter;
    const matchesSearch =
      !search ||
      ch.name.toLowerCase().includes(search.toLowerCase()) ||
      ch.handle.toLowerCase().includes(search.toLowerCase()) ||
      (ch.platformIdValue ?? '').toLowerCase().includes(search.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const activeGuide = PLATFORM_SETUP_GUIDES[selectedGuideKey];
  const existingChannelForGuide = activeGuide.channelType
    ? channels.find((c) => c.type === activeGuide.channelType)
    : undefined;

  const teamOptions =
    teams.length > 0 ? teams.map((t) => t.name) : ['Customer Operations'];

  const metaChannelsCount = channels.filter(
    (c) => (c.type === 'whatsapp' || c.type === 'instagram' || c.type === 'facebook') && c.status === 'connected'
  ).length;

  const cleanOriginUrl = (raw?: string | null): string => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return '';
    // Guard against malformed multi-proto proxy strings like "https,http://example.com"
    const normalized = trimmed.replace(/^([a-z][a-z0-9+.-]*(?:\s*,\s*[a-z][a-z0-9+.-]*)+):\/\//i, (match, list: string) => {
      const parts = list.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean);
      return `${parts.includes('https') ? 'https' : parts[0] || 'https'}://`;
    });
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return parsed.origin.replace(/\/+$/, '');
    } catch {
      return '';
    }
  };

  const isLocalOrigin = (origin: string): boolean => {
    if (!origin) return true;
    try {
      const host = new URL(origin).hostname.toLowerCase();
      return (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host === '[::1]' ||
        host === '0.0.0.0' ||
        host.endsWith('.local')
      );
    } catch {
      return true;
    }
  };

  const isPreviewGatedOrigin = (origin: string): boolean => {
    if (!origin) return false;
    try {
      const host = new URL(origin).hostname.toLowerCase();
      return /^ais-(dev|pre)-[a-z0-9.-]+\.run\.app$/i.test(host);
    } catch {
      return false;
    }
  };

  const apiBaseOrigin = cleanOriginUrl(
    SERVER_ORIGIN || (typeof window !== 'undefined' ? window.location.origin : '')
  );
  const ngrokOrigin = ngrokStatus?.active ? cleanOriginUrl(ngrokStatus.url) : '';
  const serverPublicOrigin = cleanOriginUrl(messengerState?.config.publicBaseUrl);
  const effectivePublicOrigin =
    ngrokOrigin ||
    (serverPublicOrigin && !isLocalOrigin(serverPublicOrigin) ? serverPublicOrigin : '') ||
    (apiBaseOrigin && !isLocalOrigin(apiBaseOrigin) ? apiBaseOrigin : '') ||
    serverPublicOrigin ||
    apiBaseOrigin;
  const isNgrokLive = Boolean(ngrokOrigin || messengerState?.config.publicOriginSource === 'ngrok');
  const isPreviewGated =
    !isNgrokLive &&
    (Boolean(messengerState?.config.isPreviewGated) ||
      isPreviewGatedOrigin(effectivePublicOrigin));
  const isLiveHttpsDomain =
    !isNgrokLive &&
    !isPreviewGated &&
    (Boolean(messengerState?.config.isPublicHttps) ||
      (effectivePublicOrigin.startsWith('https://') && !isLocalOrigin(effectivePublicOrigin)));
  const webhookOriginBadge = isNgrokLive
    ? ' · Live ngrok HTTPS (Meta Ready)'
    : isPreviewGated
      ? ' · Private Preview (Start ngrok for Meta)'
      : isLiveHttpsDomain
        ? ' · Live domain HTTPS'
        : ' · Local fallback';
  const isVerifyTokenUnsaved = Boolean(
    msVerifyToken.trim() &&
      msVerifyToken.trim() !== (messengerState?.config.verifyToken || '').trim()
  );
  const liveMessengerCallbackUrl = effectivePublicOrigin
    ? `${effectivePublicOrigin}/api/webhooks/messenger`
    : '/api/webhooks/messenger';
  const metaCallbackUrl = `${effectivePublicOrigin}/api/webhooks/meta/${activeWorkspaceId || 'workspace'}`;

  const resolveGuideCallbackUrl = (_guideKey: SetupGuideKey, template: string) => {
    const replaced = template.replace('<WORKSPACE_ID>', activeWorkspaceId || '<WORKSPACE_ID>');
    if (replaced.startsWith('/') && effectivePublicOrigin) {
      return `${effectivePublicOrigin}${replaced}`;
    }
    return replaced;
  };

  const handleStartNgrok = async () => {
    setNgrokError(null);
    try {
      const result = await startNgrok.mutateAsync({
        authtoken: ngrokAuthtokenInput.trim() || undefined,
        domain: ngrokDomainInput.trim() || undefined,
      });
      setNgrokAuthtokenInput('');
      pushToast({
        title: 'ngrok webhook tunnel started',
        description: result.url || 'Public HTTPS tunnel is live.',
        variant: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start ngrok tunnel';
      setNgrokError(msg);
      pushToast({
        title: 'ngrok tunnel failed',
        description: msg,
        variant: 'error',
      });
    }
  };

  const handleStopNgrok = async () => {
    setNgrokError(null);
    try {
      await stopNgrok.mutateAsync();
      pushToast({
        title: 'ngrok tunnel stopped',
        description: 'Webhook URL reverted to local server origin.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to stop ngrok tunnel';
      setNgrokError(msg);
    }
  };

  const handleSaveMessengerLive = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveMessengerConfig.mutateAsync({
        pageId: msPageId.trim(),
        pageName: msPageName.trim(),
        metaAppId: msMetaAppId.trim(),
        verifyToken: msVerifyToken.trim() || undefined,
        autoAssignTeam: msTeam,
        appSecret: msAppSecretInput.trim() || undefined,
        pageAccessToken: msPageTokenInput.trim() || undefined,
      });
      setMsAppSecretInput('');
      setMsPageTokenInput('');
      pushToast({
        title: 'Messenger Webhook configuration saved',
        description: 'Verify token, Page metadata, and server credentials updated.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Failed to save Messenger config',
        description: err instanceof Error ? err.message : 'Server rejected Messenger update.',
        variant: 'error',
      });
    }
  };

  const handleTestMessengerVerify = async () => {
    try {
      const res = await testMessengerVerify.mutateAsync();
      setMsTestBanner({ ok: res.ok, message: res.message });
      pushToast({
        title: res.ok ? 'Webhook verification passed' : 'Webhook verification failed',
        description: res.message,
        variant: res.ok ? 'success' : 'error',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to test GET verification.';
      setMsTestBanner({ ok: false, message });
      pushToast({
        title: 'Webhook verification failed',
        description: message,
        variant: 'error',
      });
    }
  };

  const handleSyncMessengerMessages = async () => {
    try {
      const res = await syncMessengerMessages.mutateAsync();
      const summary = `Synced ${res.syncedConversations} conversation(s) and imported ${res.importedMessages} message(s) from ${res.pageName || `Page ${res.pageId}`}${res.subscribed ? ' · Page webhook subscribed' : ''}.`;
      setMsTestBanner({ ok: true, message: summary });
      pushToast({
        title: 'Facebook Page messages synced',
        description: summary,
        variant: 'success',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to sync Facebook Page messages.';
      setMsTestBanner({ ok: false, message });
      pushToast({
        title: 'Facebook Page sync failed',
        description: message,
        variant: 'error',
      });
    }
  };

  const handleSaveTelegramLive = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await saveTelegramConfig.mutateAsync({
        botUsername: tgBotUsername.trim(),
        autoAssignTeam: tgTeam,
        botToken: tgBotTokenInput.trim() || undefined,
        webhookSecret: tgWebhookSecretInput.trim() || undefined,
      });
      setTgBotTokenInput('');
      setTgWebhookSecretInput('');
      pushToast({
        title: 'Telegram Bot configuration saved',
        description: res.config.botUsername
          ? `Connected ${res.config.botUsername} on server.`
          : 'Bot settings and server credentials updated.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Failed to save Telegram config',
        description: err instanceof Error ? err.message : 'Server rejected Telegram update.',
        variant: 'error',
      });
    }
  };

  const handleTestTelegramBot = async () => {
    try {
      const res = await testTelegramBot.mutateAsync();
      setTgTestBanner({ ok: res.ok, message: res.message });
      pushToast({
        title: res.ok ? 'Telegram Bot verified' : 'Telegram Bot check failed',
        description: res.message,
        variant: res.ok ? 'success' : 'error',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach Telegram Bot API.';
      setTgTestBanner({ ok: false, message });
      pushToast({ title: 'Telegram verification failed', description: message, variant: 'error' });
    }
  };

  const handleSyncTelegramMessages = async () => {
    try {
      const res = await syncTelegramMessages.mutateAsync();
      const summary = `Synced ${res.botUsername || 'Telegram Bot'} · ${res.importedMessages} new message(s) (${res.mode === 'webhook' ? 'Webhook mode' : 'Live Polling'}).`;
      setTgTestBanner({ ok: true, message: summary });
      pushToast({
        title: 'Telegram messages synced',
        description: summary,
        variant: 'success',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to sync Telegram messages.';
      setTgTestBanner({ ok: false, message });
      pushToast({ title: 'Telegram sync failed', description: message, variant: 'error' });
    }
  };

  const activeSocialTypeSet = new Set<ChannelType>();
  for (const ch of channels) {
    if (ch.status !== 'disconnected' && ch.type !== 'webchat') activeSocialTypeSet.add(ch.type);
  }
  if (messengerState?.channel && messengerState.channel.status !== 'disconnected') {
    activeSocialTypeSet.add('facebook');
  }
  if (telegramState?.channel && telegramState.channel.status !== 'disconnected') {
    activeSocialTypeSet.add('telegram');
  }
  const activeSocialCount = activeSocialTypeSet.size;
  const socialLimitReached =
    channelEntitlements.maxSocialChannels !== null &&
    activeSocialCount >= channelEntitlements.maxSocialChannels;

  if (!billingLoading && !channelEntitlements.packageActive) {
    return (
      <div className="p-5 lg:p-6 max-w-5xl mx-auto">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900 space-y-6">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400">
              <Lock className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                Channel Management Locked · No Active Package
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                No channels are accessible unless a package is active. Choose and activate a package in Billing to unlock channels according to your selected plan.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {PLAN_LIST.map((plan) => (
              <div
                key={plan.id}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {plan.name}
                    </h3>
                    <span className="text-sm font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                      {formatBdt(plan.monthlyPrice)}/mo
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {plan.id === 'Starter'
                      ? 'Up to 2 core social channels (WhatsApp, Instagram, Messenger, Telegram)'
                      : plan.id === 'Growth'
                      ? 'All 4 core social channels (WhatsApp, Instagram, Messenger, Telegram)'
                      : 'All social channels + Website Live Chat Widget (Unlimited)'}
                  </p>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {plan.features.slice(0, 4).map((feat) => (
                    <li key={feat} className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your saved tokens and bot credentials stay safe and will reactivate automatically when you choose an eligible package.
            </p>
            <Button onClick={() => setActiveSection('billing')}>
              Go to Billing &amp; Activate Package
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Channel Management & Platform Setup
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Configure WhatsApp, Instagram, live Messenger Webhook, Telegram, Website Chat, TikTok, LinkedIn, and Meta Graph integrations.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => setPageTab('messenger-live')}>
            <Webhook className="h-4 w-4" />
            Messenger Webhook
          </Button>
          <Button variant="outline" size="sm" onClick={() => setPageTab('telegram-live')}>
            <ChannelIcon channel="telegram" className="h-4 w-4" />
            Telegram Bot
          </Button>
          <Button variant="outline" size="sm" onClick={() => setActiveSection('widget')}>
            {channelEntitlements.widgetAccess ? (
              <MessageSquareCode className="h-4 w-4" />
            ) : (
              <Lock className="h-4 w-4 text-slate-400" />
            )}
            Website Widget Settings
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPageTab('meta-hub')}
          >
            <Layers className="h-4 w-4" />
            Meta All-Platform Hub
          </Button>
          <Button size="sm" onClick={() => openAddForType('whatsapp')}>
            <Plus className="h-4 w-4" />
            Add Channel
          </Button>
        </div>
      </div>

      {/* Active Package Channel Entitlements Bar */}
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            Active Package: {channelEntitlements.planName}
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            Social channels:{' '}
            <strong className={cn(socialLimitReached ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100')}>
              {channelEntitlements.maxSocialChannels === null
                ? `${activeSocialCount} active (Unlimited)`
                : `${activeSocialCount} / ${channelEntitlements.maxSocialChannels} active`}
            </strong>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            Website Widget:{' '}
            <strong className={channelEntitlements.widgetAccess ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}>
              {channelEntitlements.widgetAccess ? 'Unlocked' : 'Scale Pro only'}
            </strong>
          </span>
        </div>
        <Button variant="outline" size="sm" onClick={() => setActiveSection('billing')}>
          {channelEntitlements.planId === 'Scale' ? 'Manage Plan' : 'Upgrade Package'}
        </Button>
      </div>

      {/* Primary Sub-Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <SegmentedControl
          value={pageTab}
          onChange={setPageTab}
          options={[
            { id: 'accounts', label: 'Connected Accounts', count: channels.length },
            {
              id: 'messenger-live',
              label: 'Messenger Webhook (Live)',
              count: messengerState?.events.length ?? 0,
            },
            {
              id: 'telegram-live',
              label: 'Telegram Bot (Live)',
              count: telegramState?.events.length ?? 0,
            },
            { id: 'guides', label: 'How to Configure (All 8 Platforms)', count: GUIDE_ORDER.length },
            { id: 'meta-hub', label: 'Meta All-Platform Chat', count: metaChannelsCount },
          ]}
        />
        <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          App secrets & access tokens are stored server-side only
        </span>
      </div>

      {/* TAB 1: CONNECTED ACCOUNTS */}
      {pageTab === 'accounts' && (
        <div className="space-y-5">
          {/* Platform Scope & API Compliance Notice */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-start gap-2.5">
              <Info className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <p>
                <strong>API Scope & Requirements:</strong> Telegram uses official <strong>@BotFather bots</strong> only · TikTok messaging requires <strong>TikTok Business Messaging API</strong> partner approval · LinkedIn requires a <strong>Verified Company Page</strong> & Organization Messaging permissions · WhatsApp, Instagram & Messenger share a single <strong>Meta All-Platform</strong> webhook.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => setPageTab('guides')}
            >
              <BookOpen className="h-3.5 w-3.5" />
              Setup Guides
            </Button>
          </div>

          {/* Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9 h-9 text-xs"
                placeholder="Search by channel, handle, or ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <SegmentedControl
              value={filter}
              onChange={setFilter}
              options={[
                { id: 'all', label: 'All', count: channels.length },
                {
                  id: 'connected',
                  label: 'Connected',
                  count: channels.filter((c) => c.status === 'connected').length,
                },
                {
                  id: 'attention',
                  label: 'API Pending',
                  count: channels.filter((c) => c.status === 'attention').length,
                },
                {
                  id: 'disconnected',
                  label: 'Disconnected',
                  count: channels.filter((c) => c.status === 'disconnected').length,
                },
              ]}
            />
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No channels match your filter"
              description="Connect a new messaging platform or clear your current status filter."
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setFilter('all');
                    setSearch('');
                  }}
                >
                  Reset Filters
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filtered.map((ch) => {
                const isConnected = ch.status === 'connected';
                return (
                  <div
                    key={ch.id}
                    className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                            <ChannelIcon channel={ch.type} className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {ch.name}
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
                              {ch.handle}
                            </p>
                          </div>
                        </div>
                        <Switch
                          checked={isConnected}
                          label={`Toggle ${ch.name}`}
                          onCheckedChange={(checked) => {
                            if (!checked) {
                              setDisconnectTarget(ch);
                            } else {
                              updateChannel.mutate({ id: ch.id, status: 'connected' });
                              pushToast({ title: `${ch.name} reconnected`, variant: 'success' });
                            }
                          }}
                        />
                      </div>

                      {ch.platformIdValue && (
                        <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                          {ch.platformIdLabel || 'Platform ID'}: {ch.platformIdValue}
                          {ch.metaSuiteLinked ? ' · Meta Suite' : ''}
                        </p>
                      )}

                      {ch.apiRequirementNote && (
                        <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg px-2.5 py-1.5">
                          {ch.apiRequirementNote}
                        </p>
                      )}

                      <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-slate-400">Connection Status</p>
                          <div className="mt-0.5">
                            <StatusIndicator
                              tone={
                                ch.status === 'connected'
                                  ? 'success'
                                  : ch.status === 'attention'
                                  ? 'warning'
                                  : 'danger'
                              }
                              label={
                                ch.status === 'connected'
                                  ? 'Connected'
                                  : ch.status === 'attention'
                                  ? 'Approval Pending'
                                  : 'Disconnected'
                              }
                            />
                          </div>
                        </div>
                        <div>
                          <p className="text-slate-400">Inbound Today</p>
                          <p className="mt-0.5 font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                            {ch.inboundToday}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Default Team</p>
                          <p className="mt-0.5 text-slate-700 dark:text-slate-300 truncate">
                            {ch.autoAssignTeam || 'Unassigned'}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Avg Response</p>
                          <p className="mt-0.5 font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                            {ch.avgResponseTime}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 gap-2">
                      <span className="text-xs text-slate-400 truncate">
                        {ch.oauthConnectedAs
                          ? ch.oauthConnectedAs
                          : ch.webhookHealthy
                          ? 'Webhook healthy'
                          : 'Setup required'}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setDrawerTab('config');
                          setDetailChannel(ch);
                        }}
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        Configure
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LIVE FACEBOOK MESSENGER WEBHOOK SETUP & EVENT MONITOR */}
      {pageTab === 'messenger-live' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Live Webhook Configuration */}
          <form
            onSubmit={handleSaveMessengerLive}
            className="lg:col-span-7 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                  <ChannelIcon channel="facebook" className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Facebook Messenger Live Webhook
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Real Meta GET challenge verification, HMAC-SHA256 signature validation, and Graph Send API.
                  </p>
                </div>
              </div>
              <StatusIndicator
                tone={messengerState?.config.verifiedAt ? 'success' : 'warning'}
                label={messengerState?.config.verifiedAt ? 'Webhook Verified' : 'Awaiting Meta Verify'}
              />
            </div>

            {/* ngrok Public HTTPS Tunnel */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Public HTTPS Webhook Tunnel (@ngrok/ngrok)
                  </span>
                </div>
                <StatusIndicator
                  tone={isNgrokLive ? 'success' : 'warning'}
                  label={
                    isNgrokLive
                      ? 'Tunnel Live'
                      : isPreviewGated
                        ? 'Preview Gated — Start Tunnel'
                        : 'Localhost Only'
                  }
                />
              </div>

              {isNgrokLive && ngrokStatus?.url ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                      Forwarding public HTTPS traffic directly to backend webhook port
                    </p>
                    <code className="block font-mono text-xs text-emerald-900 dark:text-emerald-200 truncate">
                      {ngrokStatus.url}
                    </code>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleStopNgrok}
                      disabled={stopNgrok.isPending}
                    >
                      <Square className="h-3.5 w-3.5" />
                      {stopNgrok.isPending ? 'Stopping...' : 'Stop Tunnel'}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Meta requires a public HTTPS Callback URL.{' '}
                    {ngrokStatus?.hasEnvAuthtoken
                      ? 'NGROK_AUTHTOKEN is configured in backend/.env — start the tunnel whenever you are ready.'
                      : 'Add NGROK_AUTHTOKEN in backend/.env or paste an ngrok authtoken below (sent transiently to backend, never stored in browser).'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5">
                      <Input
                        type="password"
                        autoComplete="off"
                        className="text-xs font-mono"
                        value={ngrokAuthtokenInput}
                        onChange={(e) => setNgrokAuthtokenInput(e.target.value)}
                        placeholder={
                          ngrokStatus?.hasEnvAuthtoken
                            ? 'Using backend/.env NGROK_AUTHTOKEN'
                            : 'Paste ngrok authtoken'
                        }
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <Input
                        className="text-xs font-mono"
                        value={ngrokDomainInput}
                        onChange={(e) => setNgrokDomainInput(e.target.value)}
                        placeholder="Optional domain (e.g. app.ngrok-free.app)"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <Button
                        type="button"
                        className="w-full"
                        onClick={handleStartNgrok}
                        disabled={startNgrok.isPending}
                      >
                        <Play className="h-3.5 w-3.5" />
                        {startNgrok.isPending ? 'Starting...' : 'Start Tunnel'}
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {(ngrokError || ngrokStatus?.error) && (
                <p className="text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{ngrokError || ngrokStatus?.error}</span>
                </p>
              )}
            </div>

            {/* Callback URL & Verify Token */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Meta Webhook Callback URL (Paste in Meta for Developers)
                    {webhookOriginBadge}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText('ms-cb', liveMessengerCallbackUrl, 'Messenger Callback URL')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {copiedKey === 'ms-cb' ? (
                      <>
                        <Check className="h-3 w-3" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy URL
                      </>
                    )}
                  </button>
                </div>
                <code className="block rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs text-slate-800 dark:text-slate-200 break-all">
                  {liveMessengerCallbackUrl}
                </code>
                {isPreviewGated && (
                  <div className="mt-2 rounded-md border border-amber-200 bg-amber-50/80 dark:border-amber-900/60 dark:bg-amber-950/30 p-2.5 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                    <p className="font-semibold flex items-center gap-1.5">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Meta cannot verify private preview URLs directly (HTTP 302 login gate)
                    </p>
                    <p className="leading-relaxed">
                      To test real Meta webhooks from here, paste your free{' '}
                      <strong className="font-semibold">ngrok authtoken</strong> in the tunnel panel above and click{' '}
                      <strong className="font-semibold">Start Tunnel</strong> — your Callback URL will switch to a public{' '}
                      <code className="font-mono">https://*.ngrok-free.app</code> URL automatically. Keep{' '}
                      <strong className="font-semibold">Attach a client certificate</strong> turned{' '}
                      <strong className="font-semibold">OFF</strong> in Meta for Developers.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Verify Token (hub.verify_token)
                  </label>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={saveMessengerConfig.isPending}
                      onClick={async () => {
                        const bytes = new Uint8Array(12);
                        crypto.getRandomValues(bytes);
                        const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
                        setMsVerifyToken(token);
                        try {
                          await saveMessengerConfig.mutateAsync({ verifyToken: token });
                          pushToast({
                            title: 'Verify Token regenerated & saved',
                            description: 'Ready to paste into Meta for Developers.',
                            variant: 'success',
                          });
                        } catch (err) {
                          pushToast({
                            title: 'Could not save new Verify Token',
                            description: err instanceof Error ? err.message : 'Click Save Messenger Config to retry.',
                            variant: 'error',
                          });
                        }
                      }}
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {saveMessengerConfig.isPending ? 'Saving...' : 'Regenerate & Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText('ms-vt', msVerifyToken, 'Verify Token')}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {copiedKey === 'ms-vt' ? (
                        <>
                          <Check className="h-3 w-3" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy Token
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <Input
                  className="font-mono text-xs"
                  value={msVerifyToken}
                  onChange={(e) => setMsVerifyToken(e.target.value)}
                  placeholder="Enter verify token to match Meta Developer Console"
                />
                {isVerifyTokenUnsaved ? (
                  <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    Unsaved change — click Save Messenger Config before clicking Verify and save in Meta.
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    {messengerState?.config.verifyTokenFromEnv
                      ? 'Using default from MESSENGER_VERIFY_TOKEN. Click Regenerate & Save or edit to use a custom workspace token.'
                      : 'Saved on server for this workspace. Paste this exact token into Meta for Developers.'}
                  </p>
                )}
              </div>
            </div>

            {/* Page Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Facebook Page ID
                </label>
                <Input
                  className="font-mono text-xs"
                  value={msPageId}
                  onChange={(e) => setMsPageId(e.target.value)}
                  placeholder="Enter your Facebook Page ID"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Page Display Name
                </label>
                <Input
                  value={msPageName}
                  onChange={(e) => setMsPageName(e.target.value)}
                  placeholder="Your Facebook Page name"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Meta App ID (Optional)
                </label>
                <Input
                  className="font-mono text-xs"
                  value={msMetaAppId}
                  onChange={(e) => setMsMetaAppId(e.target.value)}
                  placeholder="App ID from developers.facebook.com"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Default Routing Team
                </label>
                <Select value={msTeam} onChange={(e) => setMsTeam(e.target.value)}>
                  {teamOptions.map((teamName) => (
                    <option key={teamName} value={teamName}>
                      {teamName}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {/* Server-Side Secrets Vault Inputs */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
                  Server-Side Meta Credentials (Never stored in browser)
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Meta App Secret (for X-Hub-Signature-256 verification)
                  </label>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="font-mono text-slate-500">
                      {messengerState?.config.hasAppSecret
                        ? `Saved (${messengerState.config.appSecretMasked})`
                        : 'Not set'}
                    </span>
                    {messengerState?.config.hasAppSecret && !messengerState.config.appSecretFromEnv && (
                      <button
                        type="button"
                        onClick={() => saveMessengerConfig.mutate({ clearAppSecret: true })}
                        className="text-red-600 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <Input
                  type="password"
                  autoComplete="off"
                  value={msAppSecretInput}
                  disabled={messengerState?.config.appSecretFromEnv}
                  onChange={(e) => setMsAppSecretInput(e.target.value)}
                  placeholder={
                    messengerState?.config.hasAppSecret
                      ? 'Leave blank to keep existing App Secret'
                      : 'Paste Meta App Secret to enforce signature verification'
                  }
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Page Access Token (for sending replies from Inbox)
                  </label>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="font-mono text-slate-500">
                      {messengerState?.config.hasPageAccessToken
                        ? `Saved (${messengerState.config.pageAccessTokenMasked})`
                        : 'Not set'}
                    </span>
                    {messengerState?.config.hasPageAccessToken &&
                      !messengerState.config.pageTokenFromEnv && (
                        <button
                          type="button"
                          onClick={() => saveMessengerConfig.mutate({ clearPageAccessToken: true })}
                          className="text-red-600 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                  </div>
                </div>
                <Input
                  type="password"
                  autoComplete="off"
                  value={msPageTokenInput}
                  disabled={messengerState?.config.pageTokenFromEnv}
                  onChange={(e) => setMsPageTokenInput(e.target.value)}
                  placeholder={
                    messengerState?.config.hasPageAccessToken
                      ? 'Leave blank to keep existing Page Access Token'
                      : 'Paste Page Access Token from Messenger > API Setup'
                  }
                />
              </div>
            </div>

            {messengerState?.config.profilePicAccessBlocked && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/80 dark:border-amber-900/60 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold">Customer profile photos are blocked by Meta permissions</p>
                  <p className="text-[11px] leading-relaxed">
                    {messengerState.config.profilePicAccessHint ||
                      'Enable Business Asset User Profile Access and pages_read_engagement on your Meta App, ensure the app is approved/Live for regular users, regenerate your Page Access Token, and click Sync Now.'}
                  </p>
                </div>
              </div>
            )}

            {msTestBanner && (
              <div
                className={cn(
                  'rounded-lg border p-3 text-xs flex items-start gap-2',
                  msTestBanner.ok
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300'
                )}
              >
                {msTestBanner.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{msTestBanner.message}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleTestMessengerVerify}
                  disabled={testMessengerVerify.isPending}
                >
                  <Activity className="h-4 w-4" />
                  {testMessengerVerify.isPending ? 'Testing GET...' : 'Test GET Verification'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSyncMessengerMessages}
                  disabled={syncMessengerMessages.isPending}
                >
                  <RefreshCw
                    className={cn('h-4 w-4', syncMessengerMessages.isPending && 'animate-spin')}
                  />
                  {syncMessengerMessages.isPending ? 'Syncing Page...' : 'Sync Page Messages'}
                </Button>
              </div>
              <Button type="submit" disabled={saveMessengerConfig.isPending}>
                <Webhook className="h-4 w-4" />
                {saveMessengerConfig.isPending ? 'Saving...' : 'Save Messenger Config'}
              </Button>
            </div>
          </form>

          {/* Right: Live Incoming Webhook Event Log */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Live Webhook Deliveries
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Real GET challenges & POST events received by this server
                </p>
              </div>
              {(messengerState?.events.length ?? 0) > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => clearMessengerEvents.mutate()}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </Button>
              )}
            </div>

            {!messengerState?.events.length ? (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center space-y-2">
                <Webhook className="h-6 w-6 text-slate-400 mx-auto" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  No Messenger webhook traffic yet
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Paste the Callback URL & Verify Token into Meta for Developers and click <strong>Verify and Save</strong> or send a message to your Page — events appear here live.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {messengerState.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusIndicator
                        tone={ev.ok ? 'success' : 'danger'}
                        label={ev.kind.toUpperCase()}
                      />
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {ev.timestamp.slice(11, 19)} UTC
                      </span>
                    </div>
                    <p className="font-medium text-slate-800 dark:text-slate-200">
                      {ev.summary}
                    </p>
                    {ev.payloadSnippet && (
                      <code className="block text-[11px] font-mono text-slate-600 dark:text-slate-400 break-all">
                        {ev.payloadSnippet}
                      </code>
                    )}
                    <p className="text-[10px] text-slate-400">
                      Signature:{' '}
                      {ev.signatureStatus === 'verified'
                        ? 'HMAC-SHA256 Verified'
                        : ev.signatureStatus === 'invalid'
                        ? 'Invalid Signature'
                        : ev.signatureStatus === 'unverified_no_app_secret'
                        ? 'Accepted (No App Secret set)'
                        : 'GET Challenge'}
                      {ev.pageId ? ` · Page ${ev.pageId}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: LIVE TELEGRAM BOT API SETUP & EVENT MONITOR */}
      {pageTab === 'telegram-live' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleSaveTelegramLive}
            className="lg:col-span-7 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                  <ChannelIcon channel="telegram" className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Telegram Bot Live Integration
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Official @BotFather Bot API with real-time polling, HTTPS webhooks, user avatars, and Inbox replies.
                  </p>
                </div>
              </div>
              <StatusIndicator
                tone={
                  telegramState?.config.hasBotToken && !telegramState.config.disconnected
                    ? 'success'
                    : 'warning'
                }
                label={
                  telegramState?.config.disconnected
                    ? 'Disconnected'
                    : telegramState?.config.hasBotToken
                    ? telegramState.config.mode === 'webhook'
                      ? 'Webhook Live'
                      : 'Polling Live'
                    : 'Token Needed'
                }
              />
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Delivery Mode: {telegramState?.config.mode === 'webhook' ? 'HTTPS Webhook' : 'Live Bot API Polling (getUpdates)'}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={enableTelegramPolling.isPending}
                    onClick={async () => {
                      try {
                        const r = await enableTelegramPolling.mutateAsync();
                        setTgTestBanner({ ok: r.ok, message: r.message || 'Live polling active.' });
                        pushToast({
                          title: 'Live polling activated',
                          description: r.message,
                          variant: 'success',
                        });
                      } catch (err) {
                        const msg = err instanceof Error ? err.message : 'Unable to switch to polling.';
                        setTgTestBanner({ ok: false, message: msg });
                      }
                    }}
                  >
                    Use Live Polling
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={setTelegramWebhook.isPending || !isNgrokLive}
                    title={isNgrokLive ? 'Register ngrok HTTPS webhook on Telegram' : 'Start ngrok HTTPS tunnel in Messenger tab first'}
                    onClick={async () => {
                      try {
                        const r = await setTelegramWebhook.mutateAsync(ngrokStatus?.url || undefined);
                        setTgTestBanner({ ok: r.ok, message: r.message });
                        pushToast({
                          title: 'Telegram webhook registered',
                          description: r.message,
                          variant: 'success',
                        });
                      } catch (err) {
                        const msg = err instanceof Error ? err.message : 'Failed to register webhook.';
                        setTgTestBanner({ ok: false, message: msg });
                      }
                    }}
                  >
                    Register HTTPS Webhook
                  </Button>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Live Polling checks for new messages sent to{' '}
                <code className="font-mono">{telegramState?.config.botUsername || '@onechatmbot'}</code>{' '}
                every 4 seconds automatically — no public tunnel required.
              </p>
              {telegramState?.config.webhookUrl && (
                <code className="block rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs text-slate-800 dark:text-slate-200 break-all">
                  {telegramState.config.webhookUrl}
                </code>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Telegram Bot Username
                </label>
                <Input
                  className="font-mono text-xs"
                  value={tgBotUsername}
                  onChange={(e) => setTgBotUsername(e.target.value)}
                  placeholder="@onechatmbot"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Default Routing Team
                </label>
                <Select value={tgTeam} onChange={(e) => setTgTeam(e.target.value)}>
                  {teamOptions.map((teamName) => (
                    <option key={teamName} value={teamName}>
                      {teamName}
                    </option>
                  ))}
                </Select>
              </div>
              {telegramState?.config.botDisplayName && (
                <div className="sm:col-span-2 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-3">
                  <span>
                    Bot Name: <strong>{telegramState.config.botDisplayName}</strong>
                  </span>
                  {telegramState.config.botId && (
                    <span className="font-mono text-slate-500">
                      Bot ID: {telegramState.config.botId}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3.5">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
                Server-Side @BotFather Credentials (Never exposed to browser)
              </p>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Bot HTTP API Token
                  </label>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="font-mono text-slate-500">
                      {telegramState?.config.hasBotToken
                        ? `Saved (${telegramState.config.botTokenMasked})${telegramState.config.botTokenFromEnv ? ' · env' : ''}`
                        : 'Not set'}
                    </span>
                    {telegramState?.config.hasBotToken && !telegramState.config.botTokenFromEnv && (
                      <button
                        type="button"
                        onClick={() => saveTelegramConfig.mutate({ clearBotToken: true })}
                        className="text-red-600 hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                <Input
                  type="password"
                  autoComplete="off"
                  value={tgBotTokenInput}
                  onChange={(e) => setTgBotTokenInput(e.target.value)}
                  placeholder={
                    telegramState?.config.hasBotToken
                      ? 'Leave blank to keep existing @BotFather token'
                      : 'Paste @BotFather HTTP API token'
                  }
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Webhook Secret Header (X-Telegram-Bot-Api-Secret-Token)
                  </label>
                  <span className="font-mono text-[11px] text-slate-500">
                    {telegramState?.config.hasWebhookSecret
                      ? `Saved (${telegramState.config.webhookSecretMasked})`
                      : 'Auto-generated'}
                  </span>
                </div>
                <Input
                  type="password"
                  autoComplete="off"
                  value={tgWebhookSecretInput}
                  onChange={(e) => setTgWebhookSecretInput(e.target.value)}
                  placeholder="Optional: rotate webhook secret token"
                />
              </div>
            </div>

            {tgTestBanner && (
              <div
                className={cn(
                  'rounded-lg border p-3 text-xs flex items-start gap-2',
                  tgTestBanner.ok
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300'
                )}
              >
                {tgTestBanner.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{tgTestBanner.message}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleTestTelegramBot}
                  disabled={testTelegramBot.isPending}
                >
                  <Activity className="h-4 w-4" />
                  {testTelegramBot.isPending ? 'Verifying...' : 'Verify Bot (getMe)'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSyncTelegramMessages}
                  disabled={syncTelegramMessages.isPending}
                >
                  <RefreshCw
                    className={cn('h-4 w-4', syncTelegramMessages.isPending && 'animate-spin')}
                  />
                  {syncTelegramMessages.isPending ? 'Syncing...' : 'Sync Bot Updates'}
                </Button>
              </div>
              <Button type="submit" disabled={saveTelegramConfig.isPending}>
                <Webhook className="h-4 w-4" />
                {saveTelegramConfig.isPending ? 'Saving...' : 'Save Telegram Config'}
              </Button>
            </div>
          </form>

          {/* Right: Live Telegram Update & Webhook Log */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Live Telegram Bot Activity
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Real Bot API updates, verifications & messages received
                </p>
              </div>
              {(telegramState?.events.length ?? 0) > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => clearTelegramEvents.mutate()}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </Button>
              )}
            </div>

            {!telegramState?.events.length ? (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center space-y-2">
                <ChannelIcon channel="telegram" className="h-6 w-6 mx-auto" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  No Telegram updates logged yet
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Send a message to{' '}
                  <strong>{telegramState?.config.botUsername || '@onechatmbot'}</strong> on Telegram
                  or click <strong>Verify Bot (getMe)</strong> — live events appear here automatically.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {telegramState.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusIndicator
                        tone={ev.ok ? 'success' : 'danger'}
                        label={ev.kind.toUpperCase()}
                      />
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {ev.timestamp.slice(11, 19)} UTC
                      </span>
                    </div>
                    <p className="font-medium text-slate-800 dark:text-slate-200">{ev.summary}</p>
                    {ev.payloadSnippet && (
                      <code className="block text-[11px] font-mono text-slate-600 dark:text-slate-400 break-all">
                        {ev.payloadSnippet}
                      </code>
                    )}
                    <p className="text-[10px] text-slate-400">
                      {ev.senderUsername ? `${ev.senderUsername} · ` : ''}
                      {ev.chatId ? `Chat ${ev.chatId}` : 'Telegram Bot API'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PLATFORM SETUP GUIDES (HOW TO CONFIGURE ALL PLATFORMS) */}
      {pageTab === 'guides' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Platform Directory */}
          <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Select Platform to Configure
              </h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {GUIDE_ORDER.map((key) => {
                const guide = PLATFORM_SETUP_GUIDES[key];
                const isSelected = selectedGuideKey === key;
                const matchedChannel = guide.channelType
                  ? channels.find((c) => c.type === guide.channelType)
                  : undefined;

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedGuideKey(key)}
                    className={cn(
                      'w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer',
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950">
                        {guide.channelType ? (
                          <ChannelIcon channel={guide.channelType} className="h-4 w-4" />
                        ) : (
                          <Layers className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {guide.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {guide.authMethod}
                        </p>
                      </div>
                    </div>
                    {matchedChannel ? (
                      <StatusIndicator
                        tone={
                          matchedChannel.status === 'connected'
                            ? 'success'
                            : matchedChannel.status === 'attention'
                            ? 'warning'
                            : 'danger'
                        }
                        label={
                          matchedChannel.status === 'connected'
                            ? 'Active'
                            : matchedChannel.status === 'attention'
                            ? 'Pending'
                            : 'Off'
                        }
                      />
                    ) : (
                      <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400 shrink-0">
                        {metaChannelsCount}/3 linked
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Detailed Setup Guide */}
          <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 sm:p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                  {activeGuide.channelType ? (
                    <ChannelIcon channel={activeGuide.channelType} className="h-5 w-5" />
                  ) : (
                    <Layers className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                  )}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {activeGuide.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {activeGuide.subtitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeGuide.key === 'meta_suite' ? (
                  <Button size="sm" onClick={() => setPageTab('meta-hub')}>
                    <Layers className="h-3.5 w-3.5" />
                    Open Meta Suite Setup
                  </Button>
                ) : existingChannelForGuide ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setDrawerTab('config');
                      setDetailChannel(existingChannelForGuide);
                    }}
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Configure Account
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => openAddForType(activeGuide.channelType ?? 'whatsapp')}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Connect {activeGuide.title}
                  </Button>
                )}
              </div>
            </div>

            {activeGuide.complianceNote && (
              <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/30 p-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{activeGuide.complianceNote}</span>
              </div>
            )}

            {/* Step-by-step Configuration Guide */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Step-by-Step Configuration Checklist
              </h4>
              <ol className="space-y-2.5">
                {activeGuide.steps.map((step, idx) => (
                  <li
                    key={step.title}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 p-3.5 flex items-start gap-3"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-blue-600 text-white text-xs font-semibold tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {step.title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {step.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            {/* Technical Endpoints, Identifiers & Scopes */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      {activeGuide.key === 'webchat' ? 'Embed Script URL' : 'Webhook Callback URL'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          'guide-cb',
                          resolveGuideCallbackUrl(activeGuide.key, activeGuide.callbackUrlTemplate),
                          'Callback URL'
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {copiedKey === 'guide-cb' ? (
                        <>
                          <Check className="h-3 w-3" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                  <code className="block rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all">
                    {resolveGuideCallbackUrl(activeGuide.key, activeGuide.callbackUrlTemplate)}
                  </code>
                </div>

                <div className="text-xs space-y-1.5">
                  <p className="text-slate-500 dark:text-slate-400">
                    <strong className="text-slate-700 dark:text-slate-200">
                      {activeGuide.primaryIdLabel}:
                    </strong>{' '}
                    <code className="font-mono">{activeGuide.primaryIdExample}</code>
                  </p>
                  {activeGuide.secondaryIdLabel && (
                    <p className="text-slate-500 dark:text-slate-400">
                      <strong className="text-slate-700 dark:text-slate-200">
                        {activeGuide.secondaryIdLabel}:
                      </strong>{' '}
                      <code className="font-mono">{activeGuide.secondaryIdExample}</code>
                    </p>
                  )}
                  <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>{activeGuide.secretEnvHint}</span>
                  </p>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <p className="font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Required OAuth Permissions / Scopes
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeGuide.requiredScopes.map((scope) => (
                      <code
                        key={scope}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:text-slate-300"
                      >
                        {scope}
                      </code>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Subscribed Webhook Events
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeGuide.webhookEvents.map((ev) => (
                      <code
                        key={ev}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:text-slate-300"
                      >
                        {ev}
                      </code>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: META ALL-PLATFORM HUB (WHATSAPP + INSTAGRAM + MESSENGER UNIFIED) */}
      {pageTab === 'meta-hub' && (
        <form onSubmit={handleSaveMetaSuite} className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Meta All-Platform Chat Configuration
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Connect WhatsApp Business Cloud, Instagram Direct, and Facebook Messenger under one Meta Business App and shared Graph Webhook.
                </p>
              </div>
              <StatusIndicator
                tone={metaChannelsCount === 3 ? 'success' : 'warning'}
                label={`${metaChannelsCount} of 3 Meta channels active`}
              />
            </div>

            {/* Shared Meta App & Webhook Box */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Meta App ID
                </label>
                <Input
                  value={metaAppId}
                  onChange={(e) => setMetaAppId(e.target.value)}
                  placeholder="Enter Meta App ID"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Meta Business Portfolio ID (Optional)
                </label>
                <Input
                  value={metaPortfolioId}
                  onChange={(e) => setMetaPortfolioId(e.target.value)}
                  placeholder="Optional Business Portfolio ID"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Webhook Verify Token Hint (Optional)
                </label>
                <Input
                  value={metaVerifyHint}
                  onChange={(e) => setMetaVerifyHint(e.target.value)}
                  placeholder="Optional verify token hint"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Unified Routing Team
                </label>
                <Select value={metaTeam} onChange={(e) => setMetaTeam(e.target.value)}>
                  {teamOptions.map((teamName) => (
                    <option key={teamName} value={teamName}>
                      {teamName}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Shared Meta Graph Webhook Callback URL
                    {webhookOriginBadge}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText('meta-cb', metaCallbackUrl, 'Meta Callback URL')
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {copiedKey === 'meta-cb' ? (
                      <>
                        <Check className="h-3 w-3" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy URL
                      </>
                    )}
                  </button>
                </div>
                <code className="block rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs text-slate-700 dark:text-slate-300 break-all">
                  {metaCallbackUrl}
                </code>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  System User Access Token (Transient — Sent to Backend Vault)
                </label>
                <Input
                  type="password"
                  autoComplete="off"
                  value={metaTransientSecret}
                  onChange={(e) => setMetaTransientSecret(e.target.value)}
                  placeholder="Optional: paste new Meta System User token to rotate server secret"
                />
              </div>
            </div>

            {/* 3 Meta Surfaces Configuration */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* WhatsApp */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ChannelIcon channel="whatsapp" className="h-4 w-4" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      WhatsApp Business Cloud
                    </span>
                  </div>
                  <Checkbox
                    checked={enableWhatsapp}
                    onCheckedChange={setEnableWhatsapp}
                    aria-label="Include WhatsApp Business Cloud"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Phone Number ID
                  </label>
                  <Input
                    className="h-8 text-xs font-mono"
                    disabled={!enableWhatsapp}
                    value={waPhoneId}
                    onChange={(e) => setWaPhoneId(e.target.value)}
                    placeholder="Phone Number ID"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Business Display Phone
                  </label>
                  <Input
                    className="h-8 text-xs font-mono"
                    disabled={!enableWhatsapp}
                    value={waDisplayPhone}
                    onChange={(e) => setWaDisplayPhone(e.target.value)}
                    placeholder="+1 555 000 0000"
                  />
                </div>
              </div>

              {/* Instagram */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ChannelIcon channel="instagram" className="h-4 w-4" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Instagram Direct
                    </span>
                  </div>
                  <Checkbox
                    checked={enableInstagram}
                    onCheckedChange={setEnableInstagram}
                    aria-label="Include Instagram Direct"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    IG Business Account ID
                  </label>
                  <Input
                    className="h-8 text-xs font-mono"
                    disabled={!enableInstagram}
                    value={igAccountId}
                    onChange={(e) => setIgAccountId(e.target.value)}
                    placeholder="IG Business Account ID"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Instagram Handle
                  </label>
                  <Input
                    className="h-8 text-xs font-mono"
                    disabled={!enableInstagram}
                    value={igHandle}
                    onChange={(e) => setIgHandle(e.target.value)}
                    placeholder="@yourbrand"
                  />
                </div>
              </div>

              {/* Facebook Messenger */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ChannelIcon channel="facebook" className="h-4 w-4" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Facebook Messenger
                    </span>
                  </div>
                  <Checkbox
                    checked={enableFacebook}
                    onCheckedChange={setEnableFacebook}
                    aria-label="Include Facebook Messenger"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Facebook Page ID
                  </label>
                  <Input
                    className="h-8 text-xs font-mono"
                    disabled={!enableFacebook}
                    value={fbPageId}
                    onChange={(e) => setFbPageId(e.target.value)}
                    placeholder="Enter your Page ID"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Page Display Name
                  </label>
                  <Input
                    className="h-8 text-xs"
                    disabled={!enableFacebook}
                    value={fbPageName}
                    onChange={(e) => setFbPageName(e.target.value)}
                    placeholder="Enter your Facebook Page name"
                  />
                </div>
              </div>
            </div>

            {metaHubBanner && (
              <div
                className={cn(
                  'rounded-lg border p-3 text-xs flex items-start gap-2',
                  metaHubBanner.ok
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300'
                )}
              >
                {metaHubBanner.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{metaHubBanner.message}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Scopes requested: <code className="font-mono">pages_messaging</code> ·{' '}
                <code className="font-mono">instagram_manage_messages</code> ·{' '}
                <code className="font-mono">whatsapp_business_messaging</code>
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSelectedGuideKey('meta_suite');
                    setPageTab('guides');
                  }}
                >
                  <BookOpen className="h-4 w-4" />
                  View Meta Setup Guide
                </Button>
                <Button type="submit" disabled={connectMetaSuite.isPending}>
                  <Webhook className="h-4 w-4" />
                  {connectMetaSuite.isPending ? 'Syncing Meta Suite...' : 'Save & Verify Meta Suite'}
                </Button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Channel Configuration & Setup Drawer */}
      <Drawer
        open={Boolean(activeDetail)}
        onClose={() => setDetailChannel(null)}
        title={activeDetail?.name ?? 'Channel Settings'}
        description={
          activeDetail
            ? `${CHANNEL_META[activeDetail.type].label} · ${activeDetail.handle}`
            : undefined
        }
      >
        {activeDetail && (
          <div className="space-y-5">
            <SegmentedControl
              value={drawerTab}
              onChange={setDrawerTab}
              options={[
                { id: 'config', label: 'Settings & Webhook' },
                { id: 'guide', label: 'Setup Guide' },
              ]}
            />

            {drawerTab === 'config' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Status</span>
                    <StatusIndicator
                      tone={
                        activeDetail.status === 'connected'
                          ? 'success'
                          : activeDetail.status === 'attention'
                          ? 'warning'
                          : 'danger'
                      }
                      label={
                        activeDetail.status === 'connected'
                          ? 'Connected'
                          : activeDetail.status === 'attention'
                          ? 'API Approval Required'
                          : 'Disconnected'
                      }
                    />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Connected Identity</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {activeDetail.oauthConnectedAs || 'Direct Integration'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Last Webhook Check</span>
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {activeDetail.lastWebhookTestAt || 'Not verified yet'}
                    </span>
                  </div>
                </div>

                {/* Editable Public Identifiers */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Display Name</label>
                    <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      {activeDetail.type === 'telegram'
                        ? 'Bot Username'
                        : activeDetail.type === 'whatsapp'
                        ? 'Business Phone Number'
                        : 'Account Handle / Domain'}
                    </label>
                    <Input value={editHandle} onChange={(e) => setEditHandle(e.target.value)} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        {activeDetail.platformIdLabel ||
                          PLATFORM_SETUP_GUIDES[activeDetail.type].primaryIdLabel}
                      </label>
                      <Input
                        className="font-mono text-xs"
                        value={editPlatformId}
                        onChange={(e) => setEditPlatformId(e.target.value)}
                        placeholder={PLATFORM_SETUP_GUIDES[activeDetail.type].primaryIdExample}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        {PLATFORM_SETUP_GUIDES[activeDetail.type].secondaryIdLabel || 'Business / Client ID'}
                      </label>
                      <Input
                        className="font-mono text-xs"
                        value={editBusinessId}
                        onChange={(e) => setEditBusinessId(e.target.value)}
                        placeholder={
                          PLATFORM_SETUP_GUIDES[activeDetail.type].secondaryIdExample || 'Optional'
                        }
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Auto-Assign Team</label>
                    <Select value={editTeam} onChange={(e) => setEditTeam(e.target.value)}>
                      {teamOptions.map((teamName) => (
                        <option key={teamName} value={teamName}>
                          {teamName}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {/* Webhook URL & Verify Token Hint */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                        {activeDetail.type === 'webchat' ? 'Widget Embed URL' : 'Webhook Callback URL'}
                      </span>
                      {activeDetail.webhookUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            copyText('drawer-cb', activeDetail.webhookUrl!, 'Webhook URL')
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          {copiedKey === 'drawer-cb' ? (
                            <>
                              <Check className="h-3 w-3" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" /> Copy
                            </>
                          )}
                        </button>
                      )}
                    </div>
                    <code className="block rounded bg-slate-100 dark:bg-slate-950 p-2 font-mono text-[11px] break-all text-slate-700 dark:text-slate-300">
                      {activeDetail.webhookUrl ||
                        PLATFORM_SETUP_GUIDES[activeDetail.type].callbackUrlTemplate}
                    </code>
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Verify Token Identifier (Non-secret handle)
                    </label>
                    <Input
                      className="font-mono text-xs"
                      value={editVerifyHint}
                      onChange={(e) => setEditVerifyHint(e.target.value)}
                    />
                  </div>

                  {activeDetail.type !== 'webchat' && (
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        {activeDetail.type === 'telegram'
                          ? 'Rotate BotFather Token (Transient — Backend Vault)'
                          : 'Rotate Access Token / Secret (Transient — Backend Vault)'}
                      </label>
                      <Input
                        type="password"
                        autoComplete="off"
                        value={transientTokenInput}
                        onChange={(e) => setTransientTokenInput(e.target.value)}
                        placeholder="Leave blank to keep existing server-side credential"
                      />
                    </div>
                  )}
                </div>

                {webhookTestResult && (
                  <div
                    className={cn(
                      'rounded-lg border p-3 text-xs flex items-start gap-2',
                      webhookTestResult.ok
                        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                        : 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300'
                    )}
                  >
                    {webhookTestResult.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    )}
                    <span>{webhookTestResult.message}</span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button
                    className="flex-1"
                    onClick={handleSaveDrawerConfig}
                    disabled={updateChannel.isPending}
                  >
                    Save Configuration
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={handleRunWebhookTest}
                    disabled={verifyWebhook.isPending}
                  >
                    <Activity className="h-4 w-4" />
                    {verifyWebhook.isPending ? 'Testing...' : 'Test Webhook'}
                  </Button>
                </div>

                {activeDetail.type === 'webchat' && (
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      setDetailChannel(null);
                      setActiveSection('widget');
                    }}
                  >
                    <ExternalLink className="h-4 w-4" />
                    Open Website Widget Customizer
                  </Button>
                )}

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex gap-2.5">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => {
                      updateChannel.mutate({ id: activeDetail.id, status: 'connected' });
                      pushToast({ title: `${activeDetail.name} reconnected`, variant: 'success' });
                    }}
                  >
                    <RefreshCw className="h-4 w-4" />
                    Reconnect OAuth
                  </Button>
                  {activeDetail.status === 'connected' && (
                    <Button
                      variant="destructive"
                      className="flex-1"
                      onClick={() => setDisconnectTarget(activeDetail)}
                    >
                      Disconnect
                    </Button>
                  )}
                </div>
              </div>
            )}

            {drawerTab === 'guide' && (
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3.5 text-xs space-y-1">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    Authentication Method
                  </p>
                  <p className="text-slate-600 dark:text-slate-400">
                    {PLATFORM_SETUP_GUIDES[activeDetail.type].authMethod}
                  </p>
                </div>

                <ol className="space-y-2.5">
                  {PLATFORM_SETUP_GUIDES[activeDetail.type].steps.map((step, idx) => (
                    <li
                      key={step.title}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-start gap-2.5"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-blue-600 text-white text-[11px] font-semibold tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="text-xs">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {step.title}
                        </p>
                        <p className="mt-0.5 text-slate-600 dark:text-slate-400">{step.detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                <div className="space-y-2 text-xs">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                    Required OAuth Scopes
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {PLATFORM_SETUP_GUIDES[activeDetail.type].requiredScopes.map((scope) => (
                      <code
                        key={scope}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-0.5 font-mono text-[11px]"
                      >
                        {scope}
                      </code>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Add Channel & OAuth Callback Modal */}
      <Dialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Connect Messaging Channel"
        description="Configure public platform identifiers and authorize via OAuth or BotFather."
      >
        {oauthStep === 'form' && (
          <form onSubmit={handleOAuthConnect} className="space-y-4">
            <div className="rounded-lg border border-blue-200/80 bg-blue-50/70 dark:border-blue-900/60 dark:bg-blue-950/30 p-3 flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-700 dark:text-slate-200">
                Connecting WhatsApp, Instagram & Messenger together?
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setAddOpen(false);
                  setPageTab('meta-hub');
                }}
              >
                Use Meta Hub
              </Button>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Channel Platform</label>
              <Select
                value={selectedAddType}
                onChange={(e) => handleChannelTypeSwitch(e.target.value as ChannelType)}
              >
                <option value="whatsapp">
                  WhatsApp Business Cloud{!channelEntitlements.allowedChannelTypes.includes('whatsapp') ? ' (Upgrade required)' : ''}
                </option>
                <option value="instagram">
                  Instagram Direct (Meta OAuth){!channelEntitlements.allowedChannelTypes.includes('instagram') ? ' (Upgrade required)' : ''}
                </option>
                <option value="facebook">
                  Facebook Messenger (Meta OAuth){!channelEntitlements.allowedChannelTypes.includes('facebook') ? ' (Upgrade required)' : ''}
                </option>
                <option value="telegram">
                  Telegram Support Bot (@BotFather API){!channelEntitlements.allowedChannelTypes.includes('telegram') ? ' (Upgrade required)' : ''}
                </option>
                <option value="linkedin">
                  LinkedIn Messaging (Company Page OAuth){!channelEntitlements.allowedChannelTypes.includes('linkedin') ? ' (Scale Pro only)' : ''}
                </option>
                <option value="tiktok">
                  TikTok Business Messages (API Approval Required){!channelEntitlements.allowedChannelTypes.includes('tiktok') ? ' (Scale Pro only)' : ''}
                </option>
                <option value="webchat">
                  Website Live Chat Widget{!channelEntitlements.widgetAccess ? ' (Scale Pro only)' : ''}
                </option>
              </Select>
              {(!channelEntitlements.allowedChannelTypes.includes(selectedAddType) ||
                (selectedAddType !== 'webchat' &&
                  channelEntitlements.maxSocialChannels !== null &&
                  !activeSocialTypeSet.has(selectedAddType) &&
                  activeSocialCount >= channelEntitlements.maxSocialChannels)) && (
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30 p-2.5 flex items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-300">
                  <span>
                    {!channelEntitlements.allowedChannelTypes.includes(selectedAddType)
                      ? `Requires ${PLAN_MAP[getRequiredPlanForChannel(selectedAddType)].name} plan (${formatBdt(PLAN_MAP[getRequiredPlanForChannel(selectedAddType)].monthlyPrice)}/mo).`
                      : `Your ${channelEntitlements.planName} plan limit (${channelEntitlements.maxSocialChannels} social channels) is reached.`}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setAddOpen(false);
                      setActiveSection('billing');
                    }}
                  >
                    Upgrade
                  </Button>
                </div>
              )}
            </div>

            {selectedAddType === 'facebook' && (
              <div className="rounded-lg border border-blue-200/80 bg-blue-50/70 dark:border-blue-900/60 dark:bg-blue-950/30 p-3 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-700 dark:text-slate-200">
                  Need the live Callback URL, Verify Token & Event Log?
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setAddOpen(false);
                    setPageTab('messenger-live');
                  }}
                >
                  Open Messenger Webhook
                </Button>
              </div>
            )}
            {selectedAddType === 'tiktok' && (
              <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 p-2.5 rounded-lg">
                TikTok messaging requires approved TikTok Business Messaging API access. You can stage the App ID now.
              </p>
            )}
            {selectedAddType === 'telegram' && (
              <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 p-2.5 rounded-lg">
                Telegram connects official bots created with @BotFather (personal Telegram accounts are unsupported).
              </p>
            )}
            {selectedAddType === 'linkedin' && (
              <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 p-2.5 rounded-lg">
                Requires a Verified LinkedIn Company Page with Community Management / Organization Messaging API permissions.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Account Display Name</label>
                <Input {...form.register('name')} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {selectedAddType === 'telegram'
                    ? 'Bot Username (@MyBot)'
                    : selectedAddType === 'linkedin'
                    ? 'Company Page Name'
                    : 'Handle / Phone / Domain'}
                </label>
                <Input {...form.register('handle')} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {PLATFORM_SETUP_GUIDES[selectedAddType].primaryIdLabel}
                </label>
                <Input
                  className="font-mono text-xs"
                  {...form.register('platformIdValue')}
                  placeholder={PLATFORM_SETUP_GUIDES[selectedAddType].primaryIdExample}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Default Routing Team</label>
                <Select {...form.register('autoAssignTeam')}>
                  {teamOptions.map((teamName) => (
                    <option key={teamName} value={teamName}>
                      {teamName}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {selectedAddType !== 'webchat' && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  {selectedAddType === 'telegram'
                    ? 'BotFather Token (Sent transiently to server)'
                    : 'Provider OAuth Code / App Token (Optional for staging)'}
                </label>
                <Input
                  type="password"
                  autoComplete="off"
                  value={addTransientToken}
                  onChange={(e) => setAddTransientToken(e.target.value)}
                  placeholder="Encrypted on backend; never saved in browser storage"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Connect & Register Webhook</Button>
            </div>
          </form>
        )}

        {oauthStep === 'authorizing' && (
          <div className="py-10 text-center space-y-3">
            <RefreshCw className="h-7 w-7 text-blue-600 animate-spin mx-auto" />
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Completing OAuth handshake...
            </p>
            <p className="text-xs text-slate-500">
              Verifying permissions and registering webhook callback URL.
            </p>
          </div>
        )}

        {oauthStep === 'callback' && oauthResult && (
          <div className="space-y-4">
            <div
              className={`rounded-xl border p-4 flex items-start gap-3 ${
                oauthResult.ok
                  ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/30'
                  : 'border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/30'
              }`}
            >
              {oauthResult.ok ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {oauthResult.ok ? 'OAuth Callback Succeeded' : 'Verification / API Approval Pending'}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  {oauthResult.message}
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setAddOpen(false)}>Done</Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* Disconnect Confirmation */}
      <ConfirmDialog
        open={Boolean(disconnectTarget)}
        onClose={() => setDisconnectTarget(null)}
        destructive
        confirmLabel="Disconnect Channel"
        title={`Disconnect ${disconnectTarget?.name ?? 'Channel'}?`}
        description="Inbound webhooks for this channel will pause until reconnected. Existing conversation history remains preserved."
        onConfirm={() => {
          if (!disconnectTarget) return;
          updateChannel.mutate({ id: disconnectTarget.id, status: 'disconnected' });
          pushToast({ title: `${disconnectTarget.name} disconnected` });
          setDisconnectTarget(null);
        }}
      />
    </div>
  );
}
