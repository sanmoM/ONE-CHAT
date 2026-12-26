import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  Bot,
  Check,
  CheckCheck,
  Clock,
  CreditCard,
  Inbox,
  Languages,
  Loader2,
  Lock,
  Mail,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import {
  useAddContactNoteMutation,
  useAgentsQuery,
  useAiBundleQuery,
  useAiReplyMutation,
  useAiSuggestionsMutation,
  useContactsQuery,
  useConversationsQuery,
  useSendMessageMutation,
  useSyncMessengerMessagesMutation,
  useSyncTelegramMessagesMutation,
  useTeamsQuery,
  useToggleAiAutoReplyMutation,
  useUpdateContactTagsMutation,
  useUpdateConversationMutation,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import { ChannelType, Conversation, ConversationStatus, Message } from '@/types';
import { Avatar } from '@/components/ui/avatar';
import { SendPaymentLinkModal } from '@/components/inbox/SendPaymentLinkModal';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/status-indicator';
import { CHANNEL_META, ChannelIcon } from '@/components/shared/ChannelMark';
import { cn, formatRelativeTime, formatTime, isUserActiveOnline } from '@/lib/utils';

type InboxCategory =
  | 'all'
  | 'unread'
  | 'mine'
  | 'unassigned'
  | 'pending'
  | 'resolved'
  | 'important'
  | 'spam';

const QUICK_REPLIES = [
  {
    title: 'Shipping Carrier Check',
    body: 'Thanks for checking in! I am reviewing the live carrier manifest right now and will confirm the exact dispatch scan in a moment.',
  },
  {
    title: 'Hardware Reset Steps',
    body: 'Please hold the rear reset button for 8 full seconds until the indicator pulses white twice, then reopen the mobile pairing screen.',
  },
  {
    title: 'Invoice Reissued',
    body: 'Your updated invoice with the requested tax registration details has been reissued and sent to your billing email.',
  },
];

export function InboxPage() {
  const {
    selectedConversationId,
    setSelectedConversationId,
    currentUser,
    pushToast,
  } = useAppStore();

  const { data: conversations = [] } = useConversationsQuery();
  const { data: contacts = [] } = useContactsQuery();
  const { data: agents = [] } = useAgentsQuery();
  const { data: teams = [] } = useTeamsQuery();
  const { data: aiData, isLoading: isAiLoading } = useAiBundleQuery();

  const sendMessage = useSendMessageMutation();
  const aiReply = useAiReplyMutation();
  const toggleAiAutoReply = useToggleAiAutoReplyMutation();
  const aiSuggest = useAiSuggestionsMutation();
  const updateConversation = useUpdateConversationMutation();
  const addNote = useAddContactNoteMutation();
  const updateTags = useUpdateContactTagsMutation();
  const syncMessenger = useSyncMessengerMessagesMutation();
  const syncTelegram = useSyncTelegramMessagesMutation();

  const aiSettings = aiData?.settings;
  const aiEnabled = aiSettings ? Boolean(aiSettings.enabled) : isAiLoading;
  const aiAutoReply = Boolean(aiSettings?.enabled && aiSettings?.autoReplyEnabled);

  const [category, setCategory] = useState<InboxCategory>('all');
  const [channelFilter, setChannelFilter] = useState<ChannelType | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [composerMode, setComposerMode] = useState<'reply' | 'note'>('reply');
  const [paymentLinkOpen, setPaymentLinkOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<Message['attachment'] | null>(null);
  const [showQuickReplies, setShowQuickReplies] = useState(false);
  const [showCustomerPanel, setShowCustomerPanel] = useState(true);
  const [showTranslation, setShowTranslation] = useState<Record<string, boolean>>({});
  const [replyingMsgId, setReplyingMsgId] = useState<string | null>(null);
  const [generatedSuggestions, setGeneratedSuggestions] = useState<Record<string, string[]>>({});
  const [newNoteText, setNewNoteText] = useState('');
  const [newLabelText, setNewLabelText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const categoryCounts = useMemo(() => {
    const nonSpam = conversations.filter((c) => !c.isSpam);
    return {
      all: nonSpam.length,
      unread: nonSpam.filter((c) => c.unreadCount > 0).length,
      mine: nonSpam.filter((c) => c.assignedAgentId === currentUser.id).length,
      unassigned: nonSpam.filter((c) => !c.assignedAgentId).length,
      pending: nonSpam.filter((c) => c.status === 'pending').length,
      resolved: nonSpam.filter((c) => c.status === 'resolved').length,
      important: nonSpam.filter((c) => c.important).length,
      spam: conversations.filter((c) => c.isSpam).length,
    };
  }, [conversations, currentUser.id]);

  const filteredConversations = useMemo(() => {
    return conversations
      .filter((conv) => {
        const contact = contacts.find((c) => c.id === conv.contactId);
        let matchesCat = true;
        if (category === 'spam') {
          matchesCat = Boolean(conv.isSpam);
        } else {
          if (conv.isSpam) return false;
          if (category === 'unread') matchesCat = conv.unreadCount > 0;
          else if (category === 'mine') matchesCat = conv.assignedAgentId === currentUser.id;
          else if (category === 'unassigned') matchesCat = !conv.assignedAgentId;
          else if (category === 'pending') matchesCat = conv.status === 'pending';
          else if (category === 'resolved') matchesCat = conv.status === 'resolved';
          else if (category === 'important') matchesCat = Boolean(conv.important);
        }

        const matchesChannel = channelFilter === 'all' || conv.channel === channelFilter;
        const q = searchTerm.toLowerCase();
        const matchesSearch =
          !q ||
          conv.subject.toLowerCase().includes(q) ||
          conv.lastMessagePreview.toLowerCase().includes(q) ||
          (contact?.name.toLowerCase().includes(q) ?? false);

        return matchesCat && matchesChannel && matchesSearch;
      })
      .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
  }, [conversations, contacts, category, channelFilter, searchTerm, currentUser.id]);

  const activeConversation =
    conversations.find((c) => c.id === selectedConversationId) ??
    filteredConversations[0] ??
    conversations[0];

  const sortedMessages = useMemo(() => {
    if (!activeConversation) return [];
    return [...activeConversation.messages].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }, [activeConversation]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.id, sortedMessages.length]);

  const activeContact = contacts.find((c) => c.id === activeConversation?.contactId);
  const activeLastCustomerIso = useMemo(() => {
    if (!sortedMessages.length) return activeContact?.lastSeenAt || activeConversation?.lastMessageAt;
    const lastCustomerMsg = [...sortedMessages]
      .reverse()
      .find((m) => m.senderType === 'customer');
    return lastCustomerMsg?.createdAt || activeContact?.lastSeenAt || activeConversation?.lastMessageAt;
  }, [sortedMessages, activeContact?.lastSeenAt, activeConversation?.lastMessageAt]);
  const activeIsOnline = isUserActiveOnline(activeLastCustomerIso);
  const contactHistory = useMemo(
    () =>
      conversations.filter(
        (c) => c.contactId === activeContact?.id && c.id !== activeConversation?.id
      ),
    [conversations, activeContact?.id, activeConversation?.id]
  );

  const teamOptions = useMemo(() => {
    const names = teams.map((t) => t.name);
    if (activeConversation?.assignedTeam && !names.includes(activeConversation.assignedTeam)) {
      names.push(activeConversation.assignedTeam);
    }
    return names.length > 0 ? names : ['Customer Operations'];
  }, [teams, activeConversation?.assignedTeam]);

  const aiSuggestions = useMemo(() => {
    if (!activeConversation || !activeContact || !aiEnabled || !aiSettings?.replySuggestions) {
      return [];
    }
    const custom = generatedSuggestions[activeConversation.id];
    if (custom && custom.length > 0) return custom;
    const first = (activeContact.name || 'there').split(' ')[0];
    return [
      `Hi ${first}, thank you for reaching out regarding "${activeConversation.subject}". Let me review this for you now.`,
      `I am checking your details and will follow up with an update shortly.`,
    ];
  }, [activeConversation, activeContact, aiEnabled, aiSettings?.replySuggestions, generatedSuggestions]);

  const handleAiReply = async (targetMessageId?: string) => {
    if (!activeConversation) return;
    if (!aiEnabled) {
      pushToast({
        title: 'AI is disabled in the AI module',
        description: 'Open AI Assistant and turn on AI Copilot to enable AI replies.',
        variant: 'error',
      });
      return;
    }
    setReplyingMsgId(targetMessageId ?? null);
    try {
      const res = await aiReply.mutateAsync({
        conversationId: activeConversation.id,
        targetMessageId,
      });
      if (res.warning) {
        pushToast({
          title: 'AI reply saved with delivery warning',
          description: res.warning,
          variant: 'error',
        });
      } else {
        pushToast({
          title: 'AI reply sent in user’s language',
          description: res.delivered
            ? `Delivered via ${CHANNEL_META[activeConversation.channel].label}`
            : undefined,
          variant: 'success',
        });
      }
    } catch (err) {
      pushToast({
        title: 'AI reply failed',
        description: err instanceof Error ? err.message : 'Unable to generate AI reply.',
        variant: 'error',
      });
    } finally {
      setReplyingMsgId(null);
    }
  };

  const handleToggleAutoReply = async () => {
    const nextEnabled = !aiAutoReply;
    try {
      const res = await toggleAiAutoReply.mutateAsync({
        enabled: nextEnabled,
        activeConversationId: activeConversation?.id,
      });
      if (nextEnabled) {
        if (res.warning) {
          pushToast({
            title: 'AI Reply Auto-Mode ON (with delivery note)',
            description: res.warning,
            variant: 'error',
          });
        } else {
          pushToast({
            title: 'AI Reply Auto-Mode ON',
            description: res.replied
              ? 'Replied to pending message. All incoming messages will now be answered automatically.'
              : 'All incoming messages will now be read and replied to automatically in the user’s language.',
            variant: 'success',
          });
        }
      } else {
        pushToast({
          title: 'AI Reply Auto-Mode OFF',
          description: 'Automatic replies paused. Click AI Reply anytime to turn automation back on.',
        });
      }
    } catch (err) {
      pushToast({
        title: 'Unable to update AI Reply mode',
        description: err instanceof Error ? err.message : 'Failed to toggle AI Auto-Reply.',
        variant: 'error',
      });
    }
  };

  const handleSend = async () => {
    if (!activeConversation || (!draftText.trim() && !pendingAttachment)) return;
    const text = draftText.trim();
    const attachment = pendingAttachment ?? undefined;
    setDraftText('');
    setPendingAttachment(null);
    const result = await sendMessage.mutateAsync({
      conversationId: activeConversation.id,
      content: text,
      senderName: currentUser.name,
      senderAvatar: currentUser.avatarUrl,
      isInternalNote: composerMode === 'note',
      attachment,
    });
    if (result.metaWarning) {
      pushToast({
        title: activeConversation.id.startsWith('conv_tg_')
          ? 'Telegram reply not delivered'
          : 'Messenger reply not delivered to Facebook',
        description: result.metaWarning,
        variant: 'error',
      });
    } else if (result.metaDelivered) {
      pushToast({
        title: 'Delivered via Meta Messenger API',
        variant: 'success',
      });
    } else if ((result as { telegramDelivered?: boolean }).telegramDelivered) {
      pushToast({
        title: 'Delivered via Telegram Bot API',
        variant: 'success',
      });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isImage = file.type.startsWith('image/');
    const sizeKb = Math.max(1, Math.round(file.size / 1024));
    setPendingAttachment({
      name: file.name,
      size: `${sizeKb} KB`,
      type: isImage ? 'image' : 'pdf',
    });
    e.target.value = '';
  };

  const handleAddLabel = async () => {
    if (!activeConversation || !newLabelText.trim()) return;
    const label = newLabelText.trim();
    if (!activeConversation.tags.includes(label)) {
      await updateConversation.mutateAsync({
        conversationId: activeConversation.id,
        tags: [...activeConversation.tags, label],
      });
    }
    if (activeContact && !activeContact.tags.includes(label)) {
      await updateTags.mutateAsync({
        contactId: activeContact.id,
        tags: [...activeContact.tags, label],
      });
    }
    setNewLabelText('');
  };

  const handleRemoveLabel = async (label: string) => {
    if (!activeConversation) return;
    await updateConversation.mutateAsync({
      conversationId: activeConversation.id,
      tags: activeConversation.tags.filter((t) => t !== label),
    });
  };

  const categoriesList: Array<{
    id: InboxCategory;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'all', label: 'All Conversations', icon: Inbox },
    { id: 'unread', label: 'Unread', icon: Mail },
    { id: 'mine', label: 'Assigned to Me', icon: UserCheck },
    { id: 'unassigned', label: 'Unassigned', icon: UserX },
    { id: 'pending', label: 'Pending', icon: Clock },
    { id: 'resolved', label: 'Resolved', icon: Check },
    { id: 'important', label: 'Important', icon: Star },
    { id: 'spam', label: 'Spam', icon: ShieldAlert },
  ];

  return (
    <div className="h-[calc(100vh-3.5rem)] flex flex-col lg:flex-row bg-white dark:bg-slate-950 overflow-hidden">
      {/* COLUMN 1: Left Sidebar — Inbox Categories & Channel Filters */}
      <aside className="hidden md:flex w-[216px] shrink-0 border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex-col overflow-y-auto p-3 space-y-5">
        <div>
          <p className="px-2 mb-1.5 text-[11px] font-semibold text-slate-400">
            Inbox Views
          </p>
          <div className="space-y-0.5">
            {categoriesList.map((item) => {
              const Icon = item.icon;
              const active = category === item.id;
              const count = categoryCounts[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCategory(item.id)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                    active
                      ? 'bg-white text-blue-700 shadow-sm dark:bg-slate-800 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/50 dark:hover:text-slate-100'
                  )}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums opacity-75">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800">
          <p className="px-2 mb-1.5 text-[11px] font-semibold text-slate-400">
            Filter by Channel
          </p>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => setChannelFilter('all')}
              className={cn(
                'w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer',
                channelFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:bg-white/70 dark:text-slate-400'
              )}
            >
              <span>All Channels</span>
            </button>
            {(Object.keys(CHANNEL_META) as ChannelType[]).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setChannelFilter(ch)}
                className={cn(
                  'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer',
                  channelFilter === ch
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:bg-white/70 dark:text-slate-400'
                )}
              >
                <ChannelIcon channel={ch} className="h-3.5 w-3.5" />
                <span className="truncate">{CHANNEL_META[ch].label}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* COLUMN 2: Middle Panel — Conversation List */}
      <section className="w-full lg:w-[310px] xl:w-[330px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col max-h-[36vh] lg:max-h-none">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9 h-9 text-xs"
                placeholder="Search conversations..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Sync live Facebook Messenger and Telegram Bot messages"
              disabled={syncMessenger.isPending || syncTelegram.isPending}
              onClick={async () => {
                const [fbRes, tgRes] = await Promise.allSettled([
                  syncMessenger.mutateAsync(),
                  syncTelegram.mutateAsync(),
                ]);
                const summaries: string[] = [];
                if (fbRes.status === 'fulfilled') {
                  summaries.push(
                    `Messenger: ${fbRes.value.syncedConversations} thread(s), ${fbRes.value.importedMessages} new`
                  );
                }
                if (tgRes.status === 'fulfilled') {
                  summaries.push(
                    `Telegram (${tgRes.value.botUsername || 'Bot'}): ${tgRes.value.importedMessages} new`
                  );
                }
                if (summaries.length > 0) {
                  pushToast({
                    title: 'Live channels synced',
                    description: summaries.join(' · '),
                    variant: 'success',
                  });
                } else {
                  const errMsg =
                    tgRes.status === 'rejected' && tgRes.reason instanceof Error
                      ? tgRes.reason.message
                      : fbRes.status === 'rejected' && fbRes.reason instanceof Error
                      ? fbRes.reason.message
                      : 'Check channel tokens in Channels.';
                  pushToast({
                    title: 'Channel sync failed',
                    description: errMsg,
                    variant: 'error',
                  });
                }
              }}
            >
              <RefreshCw
                className={cn(
                  'h-3.5 w-3.5',
                  (syncMessenger.isPending || syncTelegram.isPending) && 'animate-spin'
                )}
              />
              <span className="hidden sm:inline">Sync</span>
            </Button>
          </div>
          {/* Mobile Category & Channel Quick Controls */}
          <div className="flex md:hidden items-center gap-2">
            <select
              aria-label="Inbox view"
              value={category}
              onChange={(e) => setCategory(e.target.value as InboxCategory)}
              className="flex-1 h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              {categoriesList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({categoryCounts[c.id]})
                </option>
              ))}
            </select>
            <select
              aria-label="Channel filter"
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value as ChannelType | 'all')}
              className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="all">All</option>
              {(Object.keys(CHANNEL_META) as ChannelType[]).map((ch) => (
                <option key={ch} value={ch}>
                  {CHANNEL_META[ch].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {filteredConversations.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={Inbox}
                title="Queue is clear"
                description="No conversations match the selected inbox filter."
              />
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const contact = contacts.find((c) => c.id === conv.contactId);
              const isSelected = activeConversation?.id === conv.id;
              const lastCustomerMsg = [...conv.messages]
                .reverse()
                .find((m) => m.senderType === 'customer');
              const isOnline = isUserActiveOnline(
                lastCustomerMsg?.createdAt || contact?.lastSeenAt || conv.lastMessageAt
              );
              return (
                <div
                  key={conv.id}
                  onClick={() => {
                    setSelectedConversationId(conv.id);
                    if (conv.unreadCount > 0) {
                      updateConversation.mutate({ conversationId: conv.id });
                    }
                  }}
                  className={cn(
                    'w-full px-3.5 py-3 text-left transition-colors flex items-start gap-3 cursor-pointer',
                    isSelected
                      ? 'bg-blue-50/70 dark:bg-blue-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-900/60'
                  )}
                >
                  <Avatar
                    src={contact?.avatarUrl}
                    name={contact?.name ?? 'Visitor'}
                    size="sm"
                    status={isOnline ? 'online' : undefined}
                    className="mt-0.5"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {contact?.name ?? 'Unknown Contact'}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                        {isOnline ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Online
                          </span>
                        ) : (
                          formatRelativeTime(conv.lastMessageAt)
                        )}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <ChannelIcon channel={conv.channel} className="h-3 w-3" />
                      <span>{CHANNEL_META[conv.channel].shortLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={cn(
                          'capitalize font-medium',
                          conv.priority === 'urgent'
                            ? 'text-red-600 dark:text-red-400'
                            : conv.priority === 'high'
                            ? 'text-amber-600 dark:text-amber-400'
                            : ''
                        )}
                      >
                        {conv.priority}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{conv.subject}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                        {conv.lastMessagePreview}
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {conv.important && (
                          <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                        )}
                        {conv.unreadCount > 0 && (
                          <span className="flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-blue-600 text-[10px] font-mono font-semibold text-white tabular-nums">
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* COLUMN 3: Right Panel — Chat Thread & Customer Information */}
      {activeConversation ? (
        <div className="flex-1 flex min-w-0 overflow-hidden">
          <section className="flex-1 flex flex-col min-w-0 bg-slate-50/50 dark:bg-slate-950">
            {/* Thread Header & Controls */}
            <div className="px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar
                  src={activeContact?.avatarUrl}
                  name={activeContact?.name ?? 'Customer'}
                  size="sm"
                  status={activeIsOnline ? 'online' : undefined}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {activeContact?.name}
                    </h3>
                    {activeIsOnline && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        Online
                      </span>
                    )}
                    <span className="text-xs text-slate-400" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 shrink-0">
                      <ChannelIcon channel={activeConversation.channel} className="h-3.5 w-3.5" />
                      {CHANNEL_META[activeConversation.channel].label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {activeConversation.subject}
                    {!activeIsOnline && activeLastCustomerIso
                      ? ` · Last active ${formatRelativeTime(activeLastCustomerIso)}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {activeConversation.id.startsWith('conv_fb_') && (
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 px-2">
                    Live Messenger Webhook
                  </span>
                )}
                {activeConversation.id.startsWith('conv_tg_') && (
                  <span className="text-xs font-medium text-sky-700 dark:text-sky-400 px-2">
                    Live Telegram Bot
                  </span>
                )}

                {/* Important Star Toggle */}
                <Button
                  variant="outline"
                  size="icon"
                  title={activeConversation.important ? 'Unmark important' : 'Mark important'}
                  aria-label="Toggle important"
                  onClick={() => {
                    updateConversation.mutate({
                      conversationId: activeConversation.id,
                      important: !activeConversation.important,
                    });
                    pushToast({
                      title: activeConversation.important ? 'Removed from Important' : 'Marked as Important',
                    });
                  }}
                >
                  <Star
                    className={cn(
                      'h-4 w-4',
                      activeConversation.important ? 'fill-amber-400 text-amber-500' : 'text-slate-400'
                    )}
                  />
                </Button>

                {/* Spam Toggle */}
                <Button
                  variant="outline"
                  size="icon"
                  title={activeConversation.isSpam ? 'Not spam' : 'Report spam'}
                  aria-label="Toggle spam"
                  onClick={() => {
                    updateConversation.mutate({
                      conversationId: activeConversation.id,
                      isSpam: !activeConversation.isSpam,
                    });
                    pushToast({
                      title: activeConversation.isSpam ? 'Restored from Spam' : 'Moved to Spam',
                    });
                  }}
                >
                  <AlertOctagon
                    className={cn(
                      'h-4 w-4',
                      activeConversation.isSpam ? 'text-red-600' : 'text-slate-400'
                    )}
                  />
                </Button>

                {/* Assign Agent */}
                <div className="flex items-center gap-1">
                  <UserCheck className="h-3.5 w-3.5 text-slate-400 hidden sm:block" />
                  <select
                    aria-label="Assign agent"
                    value={activeConversation.assignedAgentId ?? ''}
                    onChange={(e) => {
                      updateConversation.mutate({
                        conversationId: activeConversation.id,
                        assignedAgentId: e.target.value || null,
                      });
                      pushToast({ title: 'Conversation assignee updated' });
                    }}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <option value="">Unassigned</option>
                    {agents.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* AI Reply Persistent Auto-Reply Automation Switch */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={toggleAiAutoReply.isPending}
                  aria-pressed={aiAutoReply}
                  title={
                    aiAutoReply
                      ? 'AI Reply Auto-Mode is ALWAYS ON — automatically reads and replies to all incoming messages. Click to pause.'
                      : 'Click once to turn AI Reply Auto-Mode ON — AI will automatically read and reply to all incoming messages.'
                  }
                  onClick={() => void handleToggleAutoReply()}
                  className={cn(
                    'h-8 px-2.5 text-xs font-medium gap-1.5 shrink-0 transition-colors',
                    aiAutoReply
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-700 dark:hover:bg-blue-950/40'
                  )}
                >
                  {toggleAiAutoReply.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Bot className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {toggleAiAutoReply.isPending
                      ? aiAutoReply
                        ? 'Pausing...'
                        : 'Enabling...'
                      : aiAutoReply
                      ? 'AI Reply · ON'
                      : 'AI Reply · OFF'}
                  </span>
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full',
                      aiAutoReply
                        ? 'bg-emerald-500 animate-pulse'
                        : 'bg-slate-300 dark:bg-slate-600'
                    )}
                  />
                </Button>

                {/* Transfer Team */}
                <select
                  aria-label="Transfer to team"
                  value={activeConversation.assignedTeam ?? 'Customer Operations'}
                  onChange={(e) => {
                    updateConversation.mutate({
                      conversationId: activeConversation.id,
                      assignedTeam: e.target.value,
                    });
                    pushToast({ title: `Transferred to ${e.target.value}` });
                  }}
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                >
                  {teamOptions.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>

                {/* Priority */}
                <select
                  aria-label="Conversation priority"
                  value={activeConversation.priority}
                  onChange={(e) =>
                    updateConversation.mutate({
                      conversationId: activeConversation.id,
                      priority: e.target.value as Conversation['priority'],
                    })
                  }
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium capitalize text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>

                {/* Status */}
                <select
                  aria-label="Conversation status"
                  value={activeConversation.status}
                  onChange={(e) =>
                    updateConversation.mutate({
                      conversationId: activeConversation.id,
                      status: e.target.value as ConversationStatus,
                    })
                  }
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium capitalize text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="open">Open</option>
                  <option value="pending">Pending</option>
                  <option value="snoozed">Snoozed</option>
                  <option value="resolved">Resolved</option>
                </select>

                {/* Customer Info Toggle */}
                <Button
                  variant="outline"
                  size="icon"
                  title="Toggle customer info panel"
                  aria-label="Toggle customer panel"
                  onClick={() => setShowCustomerPanel((v) => !v)}
                >
                  {showCustomerPanel ? (
                    <PanelRightClose className="h-4 w-4" />
                  ) : (
                    <PanelRightOpen className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>

            {/* Messages Stream */}
            <div className="flex-1 overflow-y-auto p-4 lg:p-5 space-y-4">
              {sortedMessages.map((msg) => {
                const isAiMessage = msg.senderType === 'ai';
                const isOutbound = msg.senderType === 'agent' || isAiMessage;
                const showTranslated = showTranslation[msg.id];
                const resolvedAvatar = !isOutbound
                  ? msg.senderAvatar || activeContact?.avatarUrl
                  : msg.senderAvatar;
                return (
                  <div
                    key={msg.id}
                    className={cn(
                      'flex gap-2.5 max-w-2xl',
                      isOutbound ? 'ml-auto flex-row-reverse' : 'mr-auto'
                    )}
                  >
                    {isAiMessage ? (
                      <div className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm">
                        <Bot className="h-3.5 w-3.5" />
                      </div>
                    ) : (
                      <Avatar
                        src={resolvedAvatar}
                        name={msg.senderName}
                        size="xs"
                        status={!isOutbound && activeIsOnline ? 'online' : undefined}
                        className="mt-1"
                      />
                    )}
                    <div className={cn('space-y-1', isOutbound ? 'items-end flex flex-col' : '')}>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {msg.senderName}
                        </span>
                        {isAiMessage && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium">
                              <Sparkles className="h-3 w-3" /> AI
                            </span>
                          </>
                        )}
                        {msg.isInternalNote && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                              <Lock className="h-3 w-3" /> Internal Note
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatTime(msg.createdAt)}</span>
                      </div>

                      <div
                        className={cn(
                          'rounded-xl px-3.5 py-2.5 text-sm leading-relaxed border',
                          msg.isInternalNote
                            ? 'bg-amber-50 border-amber-200 text-amber-950 dark:bg-amber-950/40 dark:border-amber-800/60 dark:text-amber-100'
                            : isAiMessage
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : isOutbound
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-white border-slate-200 text-slate-800 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-100'
                        )}
                      >
                        {msg.content && (
                          <p className="whitespace-pre-wrap">
                            {showTranslated && msg.translatedText ? msg.translatedText : msg.content}
                          </p>
                        )}
                        {msg.attachment && msg.attachment.type === 'image' && msg.attachment.url ? (
                          /^https?:\/\//i.test(msg.attachment.url) ? (
                            <a
                              href={msg.attachment.url}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-2 block"
                            >
                              <img
                                src={msg.attachment.url}
                                alt={msg.attachment.name}
                                referrerPolicy="no-referrer"
                                className="max-h-60 rounded-lg object-cover border border-black/10 dark:border-white/10"
                              />
                            </a>
                          ) : /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(
                              msg.attachment.url
                            ) ? (
                            <div className="mt-2 block">
                              <img
                                src={msg.attachment.url}
                                alt={msg.attachment.name}
                                className="max-h-60 rounded-lg object-cover border border-black/10 dark:border-white/10"
                              />
                            </div>
                          ) : null
                        ) : msg.attachment ? (
                          <div className="mt-2 flex items-center gap-2 rounded-lg bg-black/10 dark:bg-white/10 px-2.5 py-1.5 text-xs">
                            <Paperclip className="h-3.5 w-3.5 shrink-0" />
                            <span className="font-medium truncate">{msg.attachment.name}</span>
                            <span className="opacity-75 tabular-nums">{msg.attachment.size}</span>
                          </div>
                        ) : null}
                      </div>

                      {/* Message Delivery Status, Translation & Per-Message AI Reply */}
                      <div className="flex items-center gap-3 text-[11px]">
                        {isOutbound && !msg.isInternalNote && msg.deliveryStatus && (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            {msg.deliveryStatus === 'read' ? (
                              <CheckCheck className="h-3 w-3 text-blue-500" />
                            ) : msg.deliveryStatus === 'delivered' ? (
                              <CheckCheck className="h-3 w-3" />
                            ) : (
                              <Check className="h-3 w-3" />
                            )}
                            <span className="capitalize">{msg.deliveryStatus}</span>
                          </span>
                        )}
                        {msg.translatedText && (
                          <button
                            type="button"
                            onClick={() =>
                              setShowTranslation((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                            }
                            className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                          >
                            <Languages className="h-3 w-3" />
                            {showTranslated ? 'Show original' : 'Translate to English'}
                          </button>
                        )}
                        {!isOutbound && !msg.isInternalNote && (
                          <button
                            type="button"
                            disabled={aiReply.isPending}
                            onClick={() => void handleAiReply(msg.id)}
                            title={
                              aiEnabled
                                ? 'Read previous messages and send an AI reply to this message in the user’s language'
                                : 'Enable AI Copilot in the AI module first'
                            }
                            className={cn(
                              'inline-flex items-center gap-1 font-medium cursor-pointer',
                              aiEnabled
                                ? 'text-indigo-600 hover:underline dark:text-indigo-400'
                                : 'text-slate-400 hover:text-slate-600 dark:text-slate-500'
                            )}
                          >
                            {aiReply.isPending && replyingMsgId === msg.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            {aiReply.isPending && replyingMsgId === msg.id
                              ? 'Replying...'
                              : 'AI Reply'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* AI Reply Suggestions Bar (when enabled in AI module) */}
            {aiEnabled && aiSettings?.replySuggestions && (
              <div className="px-3.5 py-2 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 overflow-x-auto">
                <button
                  type="button"
                  disabled={aiSuggest.isPending}
                  onClick={async () => {
                    if (!activeConversation) return;
                    try {
                      const res = await aiSuggest.mutateAsync(activeConversation.id);
                      if (res.suggestions.length > 0) {
                        setGeneratedSuggestions((prev) => ({
                          ...prev,
                          [activeConversation.id]: res.suggestions,
                        }));
                      }
                    } catch (err) {
                      pushToast({
                        title: 'AI draft failed',
                        description:
                          err instanceof Error ? err.message : 'Unable to generate drafts.',
                        variant: 'error',
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 shrink-0 cursor-pointer"
                  title="Generate smart AI reply drafts reading previous messages in the user's language"
                >
                  {aiSuggest.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  {aiSuggest.isPending ? 'Drafting...' : 'AI Suggestions:'}
                </button>
                {aiSuggestions.map((sug, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setComposerMode('reply');
                      setDraftText(sug);
                    }}
                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-300 hover:border-blue-500 truncate max-w-[260px] shrink-0 cursor-pointer"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            )}

            {/* Message Composer */}
            <div className="p-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setComposerMode('reply')}
                    className={cn(
                      'px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer',
                      composerMode === 'reply'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                    )}
                  >
                    Reply to {CHANNEL_META[activeConversation.channel].shortLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => setComposerMode('note')}
                    className={cn(
                      'px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer',
                      composerMode === 'note'
                        ? 'bg-amber-100 text-amber-950 shadow-sm dark:bg-amber-900/60 dark:text-amber-100'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                    )}
                  >
                    Internal Note
                  </button>
                </div>

                <div className="flex items-center gap-2 relative">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPaymentLinkOpen(true)}
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    Payment Link
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    Attach
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowQuickReplies(!showQuickReplies)}
                  >
                    Quick Replies
                  </Button>
                  {showQuickReplies && (
                    <div className="absolute bottom-10 right-0 z-20 w-72 rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-800 dark:bg-slate-900">
                      <p className="px-2 py-1 text-[11px] font-medium text-slate-400">
                        Quick Replies
                      </p>
                      {QUICK_REPLIES.map((tpl) => (
                        <button
                          key={tpl.title}
                          type="button"
                          onClick={() => {
                            setDraftText(tpl.body);
                            setShowQuickReplies(false);
                          }}
                          className="w-full text-left px-2 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {tpl.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{tpl.body}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {pendingAttachment && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <span className="flex items-center gap-2 truncate">
                    <Paperclip className="h-3.5 w-3.5 text-blue-600" />
                    <span className="font-medium truncate">{pendingAttachment.name}</span>
                    <span className="text-slate-400">{pendingAttachment.size}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setPendingAttachment(null)}
                    aria-label="Remove attachment"
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="flex gap-2 items-end">
                <Textarea
                  rows={2}
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder={
                    composerMode === 'note'
                      ? 'Write an internal team note (hidden from customer)...'
                      : `Reply to ${activeContact?.name ?? 'customer'} via ${CHANNEL_META[activeConversation.channel].label}...`
                  }
                  className={cn(
                    'min-h-[60px] resize-none',
                    composerMode === 'note' &&
                      'bg-amber-50/50 border-amber-200 dark:bg-amber-950/20 dark:border-amber-900/60'
                  )}
                />
                <Button
                  type="button"
                  onClick={handleSend}
                  disabled={(!draftText.trim() && !pendingAttachment) || sendMessage.isPending}
                  className="h-10 px-4 shrink-0"
                >
                  <Send className="h-4 w-4" />
                  Send
                </Button>
              </div>
            </div>
          </section>

          {/* Customer Profile & Conversation History Panel */}
          {showCustomerPanel && activeContact && (
            <aside className="hidden xl:flex w-[300px] shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-col overflow-y-auto">
              <div className="p-5 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <Avatar
                    src={activeContact.avatarUrl}
                    name={activeContact.name}
                    size="md"
                    status={activeIsOnline ? 'online' : undefined}
                  />
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {activeContact.name}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {activeContact.company ?? activeContact.location}
                    </p>
                    {activeIsOnline ? (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        Active now · Online
                      </p>
                    ) : activeLastCustomerIso ? (
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Last seen {formatRelativeTime(activeLastCustomerIso)}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-slate-400">Lifecycle</p>
                    <p className="mt-0.5 font-medium text-slate-800 dark:text-slate-200">
                      {activeContact.lifecycleStage}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Lifetime Value</p>
                    <p className="mt-0.5 font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                      ${activeContact.lifetimeValue.toLocaleString()}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-slate-400">Email & Phone</p>
                    <p className="mt-0.5 text-slate-700 dark:text-slate-300 truncate">
                      {activeContact.email &&
                      !activeContact.email.endsWith('@telegram.local') &&
                      !activeContact.email.endsWith('@messenger.local')
                        ? activeContact.email
                        : 'Email not collected yet'}
                    </p>
                    <p className="text-slate-500 font-mono text-[11px]">
                      {activeContact.phone || 'Mobile not collected yet'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Linked Channel Identities */}
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
                <h5 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Connected Channels
                </h5>
                {activeContact.identities.map((idn) => (
                  <div
                    key={`${idn.channel}-${idn.handle}`}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300 truncate">
                      <ChannelIcon channel={idn.channel} className="h-3.5 w-3.5" />
                      <span className="truncate">{idn.handle}</span>
                    </span>
                    {idn.verified && (
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                  </div>
                ))}
              </div>

              {/* Labels */}
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
                <h5 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Labels
                </h5>
                <div className="flex flex-wrap gap-1.5">
                  {activeConversation.tags.map((label) => (
                    <span
                      key={label}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {label}
                      <button
                        type="button"
                        onClick={() => handleRemoveLabel(label)}
                        aria-label={`Remove ${label}`}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <Input
                    className="h-8 text-xs"
                    placeholder="Add label..."
                    value={newLabelText}
                    onChange={(e) => setNewLabelText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddLabel()}
                  />
                  <Button type="button" size="sm" variant="outline" onClick={handleAddLabel}>
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              {/* Conversation History */}
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
                <h5 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Conversation History ({activeContact.totalConversations})
                </h5>
                {contactHistory.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No other recent threads recorded in this view.
                  </p>
                ) : (
                  contactHistory.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setSelectedConversationId(h.id)}
                      className="w-full text-left rounded-lg border border-slate-200 p-2.5 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {h.subject}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 capitalize">
                        {CHANNEL_META[h.channel].label} · {h.status} · {formatRelativeTime(h.lastMessageAt)}
                      </p>
                    </button>
                  ))
                )}
              </div>

              {/* CRM Notes */}
              <div className="p-5 space-y-3">
                <h5 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Customer Notes
                </h5>
                <div className="space-y-2">
                  <Textarea
                    rows={2}
                    className="text-xs min-h-[56px]"
                    placeholder="Log a private CRM note..."
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    disabled={!newNoteText.trim()}
                    onClick={async () => {
                      if (!newNoteText.trim()) return;
                      await addNote.mutateAsync({
                        contactId: activeContact.id,
                        authorName: currentUser.name,
                        content: newNoteText.trim(),
                      });
                      setNewNoteText('');
                      pushToast({ title: 'CRM note saved', variant: 'success' });
                    }}
                  >
                    Save Note
                  </Button>
                </div>
                <div className="space-y-2">
                  {activeContact.notes.map((note) => (
                    <div
                      key={note.id}
                      className="rounded-lg border border-slate-200/80 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <p className="text-slate-700 dark:text-slate-300">{note.content}</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {note.authorName} · {formatRelativeTime(note.createdAt)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </aside>
          )}
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
          Select a conversation from the queue to inspect messages.
        </div>
      )}
      {activeConversation && (
        <SendPaymentLinkModal
          open={paymentLinkOpen}
          onClose={() => setPaymentLinkOpen(false)}
          conversationId={activeConversation.id}
          contactId={activeContact?.id}
          channel={activeConversation.channel}
          customerName={activeContact?.name}
          customerPhone={activeContact?.phone}
          customerEmail={activeContact?.email}
        />
      )}
    </div>
  );
}
