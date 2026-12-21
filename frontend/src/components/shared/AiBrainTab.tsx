import { useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Database,
  Edit3,
  Globe,
  Mail,
  MessageSquareHeart,
  MessageSquareText,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  User,
} from 'lucide-react';
import {
  useAiBrainQuery,
  useContactsQuery,
  useConversationsQuery,
  useCreateBrainEntryMutation,
  useDeleteBrainEntryMutation,
  useDeleteBrainUserMutation,
  useUpdateBrainEntryMutation,
  useUpsertBrainUserMutation,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import { AiBrainEntry, AiBrainEntryKind, AiUserProfile, ChannelType } from '@/types';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { formatRelativeTime } from '@/lib/utils';

const KIND_META: Record<
  AiBrainEntryKind,
  { label: string; short: string; icon: typeof Brain; color: string; placeholder: string }
> = {
  brain_fact: {
    label: 'Brain Knowledge',
    short: 'Knowledge',
    icon: Brain,
    color: 'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-950/40 dark:border-blue-900',
    placeholder: 'e.g. Dhaka inside delivery charge is 60 Tk, outside Dhaka is 120 Tk.',
  },
  human_message: {
    label: 'Human-like Message',
    short: 'Human Msg',
    icon: MessageSquareHeart,
    color: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-900',
    placeholder:
      'e.g. জি ভাইয়া, অবশ্যই সাহায্য করছি! অর্ডারটি কনফার্ম করতে আপনার নাম, মোবাইল নম্বর এবং ইমেইলটা একটু দেবেন?',
  },
  instruction: {
    label: 'Custom AI Rule',
    short: 'Rule',
    icon: SlidersHorizontal,
    color: 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-900',
    placeholder: 'e.g. Always keep replies short, polite, and ask for missing contact info naturally.',
  },
};

const CHANNEL_LABELS: Record<ChannelType, string> = {
  telegram: 'Telegram',
  facebook: 'Messenger',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
  webchat: 'Webchat',
};

function isPlaceholder(value?: string): boolean {
  if (!value) return true;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return true;
  if (trimmed.endsWith('@telegram.local') || trimmed.endsWith('@messenger.local')) return true;
  if (trimmed === 'unknown' || trimmed === 'n/a' || trimmed === '-' || trimmed === '—') return true;
  return false;
}

export function AiBrainTab() {
  const { data: brainData, isLoading } = useAiBrainQuery();
  const { data: contacts = [] } = useContactsQuery();
  const { data: conversations = [] } = useConversationsQuery();
  const createEntry = useCreateBrainEntryMutation();
  const updateEntry = useUpdateBrainEntryMutation();
  const deleteEntry = useDeleteBrainEntryMutation();
  const upsertUser = useUpsertBrainUserMutation();
  const deleteUser = useDeleteBrainUserMutation();

  const pushToast = useAppStore((s) => s.pushToast);
  const setActiveSection = useAppStore((s) => s.setActiveSection);
  const setSelectedConversationId = useAppStore((s) => s.setSelectedConversationId);

  const [view, setView] = useState<'users' | 'entries'>('entries');

  // Brain Entry form state
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [entryKind, setEntryKind] = useState<AiBrainEntryKind>('brain_fact');
  const [entryScope, setEntryScope] = useState<'global' | 'user'>('global');
  const [entryContactId, setEntryContactId] = useState('');
  const [entryLanguage, setEntryLanguage] = useState('Auto');
  const [entryTitle, setEntryTitle] = useState('');
  const [entryContent, setEntryContent] = useState('');
  const [entryFilterKind, setEntryFilterKind] = useState<'all' | AiBrainEntryKind>('all');
  const [entryFilterScope, setEntryFilterScope] = useState<'all' | 'global' | 'user'>('all');
  const [entrySearch, setEntrySearch] = useState('');

  // User Lead Database state
  const [userSearch, setUserSearch] = useState('');
  const [userDialogOpen, setUserDialogOpen] = useState(false);
  const [editingContactId, setEditingContactId] = useState('');
  const [userName, setUserName] = useState('');
  const [userPhone, setUserPhone] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userChannel, setUserChannel] = useState<ChannelType>('telegram');
  const [userNotes, setUserNotes] = useState('');
  const [userConversationId, setUserConversationId] = useState('');

  const entries = brainData?.entries ?? [];
  const userProfiles = brainData?.userProfiles ?? [];

  const contactMap = useMemo(() => {
    const map = new Map<string, (typeof contacts)[number]>();
    contacts.forEach((c) => map.set(c.id, c));
    return map;
  }, [contacts]);

  const conversationByContact = useMemo(() => {
    const map = new Map<string, string>();
    conversations.forEach((conv) => {
      if (!map.has(conv.contactId)) {
        map.set(conv.contactId, conv.id);
      }
    });
    return map;
  }, [conversations]);

  const filteredEntries = useMemo(() => {
    const q = entrySearch.trim().toLowerCase();
    return entries.filter((e) => {
      if (entryFilterKind !== 'all' && e.kind !== entryFilterKind) return false;
      if (entryFilterScope !== 'all' && e.scope !== entryFilterScope) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.content.toLowerCase().includes(q) ||
        (e.contactName || '').toLowerCase().includes(q)
      );
    });
  }, [entries, entryFilterKind, entryFilterScope, entrySearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return userProfiles.filter((u) => {
      if (!q) return true;
      const contact = contactMap.get(u.contactId);
      return (
        u.collectedName.toLowerCase().includes(q) ||
        u.collectedPhone.toLowerCase().includes(q) ||
        u.collectedEmail.toLowerCase().includes(q) ||
        u.summaryNotes.toLowerCase().includes(q) ||
        (contact?.name || '').toLowerCase().includes(q)
      );
    });
  }, [userProfiles, userSearch, contactMap]);

  const completeLeadCount = useMemo(
    () =>
      userProfiles.filter(
        (u) =>
          !isPlaceholder(u.collectedName) &&
          !isPlaceholder(u.collectedPhone) &&
          !isPlaceholder(u.collectedEmail)
      ).length,
    [userProfiles]
  );

  const missingInfoCount = userProfiles.length - completeLeadCount;

  const resetEntryForm = () => {
    setEditingEntryId(null);
    setEntryKind('brain_fact');
    setEntryScope('global');
    setEntryContactId('');
    setEntryLanguage('Auto');
    setEntryTitle('');
    setEntryContent('');
  };

  const startEditEntry = (entry: AiBrainEntry) => {
    setEditingEntryId(entry.id);
    setEntryKind(entry.kind);
    setEntryScope(entry.scope);
    setEntryContactId(entry.contactId || '');
    setEntryLanguage(entry.language || 'Auto');
    setEntryTitle(entry.title);
    setEntryContent(entry.content);
  };

  const handleSaveEntry = async () => {
    if (!entryTitle.trim() || !entryContent.trim()) {
      pushToast({ title: 'Title and content are required', variant: 'error' });
      return;
    }
    if (entryScope === 'user' && !entryContactId) {
      pushToast({ title: 'Select a specific user for user-scoped Brain input', variant: 'error' });
      return;
    }
    const contactName =
      entryScope === 'user' ? contactMap.get(entryContactId)?.name || 'User' : undefined;

    try {
      if (editingEntryId) {
        await updateEntry.mutateAsync({
          id: editingEntryId,
          scope: entryScope,
          contactId: entryScope === 'user' ? entryContactId : undefined,
          contactName,
          kind: entryKind,
          title: entryTitle.trim(),
          content: entryContent.trim(),
          language: entryLanguage,
        });
        pushToast({ title: 'Brain entry updated', variant: 'success' });
      } else {
        await createEntry.mutateAsync({
          scope: entryScope,
          contactId: entryScope === 'user' ? entryContactId : undefined,
          contactName,
          kind: entryKind,
          title: entryTitle.trim(),
          content: entryContent.trim(),
          language: entryLanguage,
          active: true,
        });
        pushToast({ title: 'Saved to AI Brain', variant: 'success' });
      }
      resetEntryForm();
    } catch (err) {
      pushToast({
        title: 'Failed to save Brain entry',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    }
  };

  const openNewUserModal = () => {
    const firstContact = contacts[0];
    setEditingContactId(firstContact?.id || `manual_${Date.now()}`);
    setUserName(firstContact?.name || '');
    setUserPhone(firstContact && !isPlaceholder(firstContact.phone) ? firstContact.phone : '');
    setUserEmail(firstContact && !isPlaceholder(firstContact.email) ? firstContact.email : '');
    setUserChannel(firstContact?.identities?.[0]?.channel || 'telegram');
    setUserConversationId(
      firstContact ? conversationByContact.get(firstContact.id) || '' : ''
    );
    setUserNotes('');
    setUserDialogOpen(true);
  };

  const openEditUserModal = (profile: AiUserProfile) => {
    setEditingContactId(profile.contactId);
    setUserName(profile.collectedName || '');
    setUserPhone(profile.collectedPhone || '');
    setUserEmail(profile.collectedEmail || '');
    setUserChannel(profile.channel || 'telegram');
    setUserNotes(profile.summaryNotes || '');
    setUserConversationId(
      profile.conversationId || conversationByContact.get(profile.contactId) || ''
    );
    setUserDialogOpen(true);
  };

  const handleSaveUserProfile = async () => {
    const targetContactId = editingContactId.trim() || `manual_${Date.now()}`;
    try {
      await upsertUser.mutateAsync({
        contactId: targetContactId,
        collectedName: userName.trim(),
        collectedPhone: userPhone.trim(),
        collectedEmail: userEmail.trim(),
        channel: userChannel,
        summaryNotes: userNotes.trim(),
        conversationId: userConversationId || undefined,
      });
      setUserDialogOpen(false);
      pushToast({ title: 'User database record saved', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to save user record',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    }
  };

  const openChatForUser = (profile: AiUserProfile) => {
    const convId = profile.conversationId || conversationByContact.get(profile.contactId);
    if (!convId) {
      pushToast({ title: 'No chat thread linked to this user yet' });
      return;
    }
    setSelectedConversationId(convId);
    setActiveSection('inbox');
  };

  return (
    <div className="space-y-5">
      {/* Guardrail + Summary Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
            <Brain className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              AI Brain & User Lead Database
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Add manual Brain knowledge, custom rules, and human-like message examples. AI automatically collects each user’s Name, Mobile Number, and Email into this database.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            No * symbol enforced
          </span>
          <div className="flex items-center rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setView('entries')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                view === 'entries'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Brain className="h-3.5 w-3.5" />
              Brain & Human Msgs ({entries.length})
            </button>
            <button
              type="button"
              onClick={() => setView('users')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                view === 'users'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              User Database ({userProfiles.length})
            </button>
          </div>
        </div>
      </div>

      {view === 'entries' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Manual Input Form */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4 h-fit">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {editingEntryId ? 'Edit Brain Entry' : 'Add Manual Brain Input'}
              </h4>
              {editingEntryId && (
                <button
                  type="button"
                  onClick={resetEntryForm}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Entry Type
                </label>
                <Select
                  value={entryKind}
                  onChange={(e) => setEntryKind(e.target.value as AiBrainEntryKind)}
                >
                  <option value="brain_fact">Brain Knowledge (Facts / Pricing / Policy)</option>
                  <option value="human_message">Human-like Message Example</option>
                  <option value="instruction">Custom AI Instruction / Rule</option>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Apply To
                  </label>
                  <Select
                    value={entryScope}
                    onChange={(e) => {
                      const next = e.target.value as 'global' | 'user';
                      setEntryScope(next);
                      if (next === 'user' && !entryContactId && contacts[0]) {
                        setEntryContactId(contacts[0].id);
                      }
                    }}
                  >
                    <option value="global">All Users</option>
                    <option value="user">Specific User</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Language
                  </label>
                  <Select
                    value={entryLanguage}
                    onChange={(e) => setEntryLanguage(e.target.value)}
                  >
                    <option value="Auto">Auto</option>
                    <option value="Bengali">Bengali</option>
                    <option value="Banglish">Banglish</option>
                    <option value="English">English</option>
                  </Select>
                </div>
              </div>

              {entryScope === 'user' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Select User
                  </label>
                  <Select
                    value={entryContactId}
                    onChange={(e) => setEntryContactId(e.target.value)}
                  >
                    {contacts.length === 0 && <option value="">No users found yet</option>}
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Title
                </label>
                <Input
                  placeholder={
                    entryKind === 'human_message'
                      ? 'e.g. Friendly Greeting & Info Request'
                      : 'e.g. Delivery Charge & Timing'
                  }
                  value={entryTitle}
                  onChange={(e) => setEntryTitle(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {entryKind === 'human_message' ? 'Human-like Message Text' : 'Content'}
                </label>
                <Textarea
                  rows={4}
                  placeholder={KIND_META[entryKind].placeholder}
                  value={entryContent}
                  onChange={(e) => setEntryContent(e.target.value)}
                />
              </div>

              <Button
                className="w-full"
                disabled={
                  !entryTitle.trim() ||
                  !entryContent.trim() ||
                  createEntry.isPending ||
                  updateEntry.isPending
                }
                onClick={() => void handleSaveEntry()}
              >
                <Plus className="h-4 w-4" />
                {editingEntryId ? 'Update Entry' : 'Save to AI Brain'}
              </Button>
            </div>
          </div>

          {/* Brain Entries List */}
          <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 flex flex-col">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  className="pl-8 h-8 text-xs"
                  placeholder="Search Brain knowledge, human messages, or user name..."
                  value={entrySearch}
                  onChange={(e) => setEntrySearch(e.target.value)}
                />
              </div>
              <div className="flex items-center gap-2">
                <Select
                  className="h-8 text-xs w-36"
                  value={entryFilterKind}
                  onChange={(e) => setEntryFilterKind(e.target.value as 'all' | AiBrainEntryKind)}
                >
                  <option value="all">All Types</option>
                  <option value="brain_fact">Knowledge</option>
                  <option value="human_message">Human Messages</option>
                  <option value="instruction">AI Rules</option>
                </Select>
                <Select
                  className="h-8 text-xs w-32"
                  value={entryFilterScope}
                  onChange={(e) => setEntryFilterScope(e.target.value as 'all' | 'global' | 'user')}
                >
                  <option value="all">All Scopes</option>
                  <option value="global">All Users</option>
                  <option value="user">Specific User</option>
                </Select>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading && (
                <div className="p-8 text-center text-xs text-slate-500">Loading AI Brain...</div>
              )}
              {!isLoading && filteredEntries.length === 0 && (
                <div className="p-10 text-center space-y-2">
                  <Brain className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    No matching Brain entries
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Add your first knowledge fact or human-like reply example on the left.
                  </p>
                </div>
              )}
              {filteredEntries.map((entry) => {
                const meta = KIND_META[entry.kind];
                const Icon = meta.icon;
                return (
                  <div
                    key={entry.id}
                    className={`p-4 flex items-start justify-between gap-4 transition-opacity ${
                      entry.active ? '' : 'opacity-60'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-medium ${meta.color}`}
                        >
                          <Icon className="h-3 w-3" />
                          {meta.short}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {entry.scope === 'global' ? (
                            <>
                              <Globe className="h-3 w-3" /> All Users
                            </>
                          ) : (
                            <>
                              <User className="h-3 w-3" /> {entry.contactName || 'Specific User'}
                            </>
                          )}
                        </span>
                        <span className="text-slate-400">{entry.language}</span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="text-slate-400">
                          Updated {formatRelativeTime(entry.updatedAt)}
                        </span>
                      </div>
                      <h5 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {entry.title}
                      </h5>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {entry.content}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Switch
                        checked={entry.active}
                        aria-label={`Toggle ${entry.title}`}
                        onCheckedChange={(active) => {
                          updateEntry.mutate({ id: entry.id, active });
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => startEditEntry(entry)}
                        aria-label={`Edit ${entry.title}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          deleteEntry.mutate(entry.id);
                          pushToast({ title: 'Brain entry removed' });
                        }}
                        aria-label={`Delete ${entry.title}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {view === 'users' && (
        <div className="space-y-4">
          {/* Lead Database Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total User Records
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {userProfiles.length}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Complete (Name, Mobile & Email)
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {completeLeadCount}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Awaiting Info (AI Will Ask)
              </p>
              <p className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {missingInfoCount}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  className="pl-8 h-8 text-xs"
                  placeholder="Search by name, mobile number, email, or notes..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
              </div>
              <Button size="sm" onClick={openNewUserModal}>
                <Plus className="h-3.5 w-3.5" />
                Add / Update User Info
              </Button>
            </div>

            {filteredUsers.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Database className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No user records saved yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  When users chat with your AI, their Name, Mobile Number, and Email are automatically asked for, extracted, and stored here. You can also add a record manually.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/60 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3 font-medium">User / Name</th>
                      <th className="px-4 py-3 font-medium">Mobile Number</th>
                      <th className="px-4 py-3 font-medium">Email</th>
                      <th className="px-4 py-3 font-medium">Channel</th>
                      <th className="px-4 py-3 font-medium">Brain Notes</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Updated</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredUsers.map((profile) => {
                      const contact = contactMap.get(profile.contactId);
                      const displayName =
                        !isPlaceholder(profile.collectedName)
                          ? profile.collectedName
                          : contact?.name || 'Unknown User';
                      const hasName = !isPlaceholder(profile.collectedName);
                      const hasPhone = !isPlaceholder(profile.collectedPhone);
                      const hasEmail = !isPlaceholder(profile.collectedEmail);
                      const isComplete = hasName && hasPhone && hasEmail;
                      const missing: string[] = [];
                      if (!hasName) missing.push('Name');
                      if (!hasPhone) missing.push('Mobile');
                      if (!hasEmail) missing.push('Email');

                      return (
                        <tr
                          key={profile.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <Avatar
                                name={displayName}
                                src={contact?.avatarUrl}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {displayName}
                                </p>
                                {!hasName && (
                                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                                    Name not confirmed
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                            {hasPhone ? (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="h-3 w-3 text-slate-400" />
                                {profile.collectedPhone}
                              </span>
                            ) : (
                              <span className="text-slate-400">Missing</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            {hasEmail ? (
                              <span className="inline-flex items-center gap-1">
                                <Mail className="h-3 w-3 text-slate-400" />
                                {profile.collectedEmail}
                              </span>
                            ) : (
                              <span className="text-slate-400">Missing</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                            {CHANNEL_LABELS[profile.channel] || profile.channel}
                          </td>
                          <td className="px-4 py-3 max-w-[220px]">
                            <p className="truncate text-slate-600 dark:text-slate-300">
                              {profile.summaryNotes || '—'}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            {isComplete ? (
                              <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3" />
                                Complete
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                                Need {missing.join(', ')}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                            {formatRelativeTime(profile.updatedAt)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1">
                              {(profile.conversationId ||
                                conversationByContact.has(profile.contactId)) && (
                                <button
                                  type="button"
                                  onClick={() => openChatForUser(profile)}
                                  title="Open chat"
                                  aria-label={`Open chat with ${displayName}`}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                                >
                                  <MessageSquareText className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditUserModal(profile)}
                                title="Edit user info"
                                aria-label={`Edit ${displayName}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  deleteUser.mutate(profile.contactId);
                                  pushToast({ title: 'User record deleted' });
                                }}
                                title="Delete record"
                                aria-label={`Delete ${displayName}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit User Database Dialog */}
      <Dialog
        open={userDialogOpen}
        onClose={() => setUserDialogOpen(false)}
        title="User Database Record"
        description="Save or update the user's Name, Mobile Number, Email, and personal Brain notes."
      >
        <div className="space-y-3.5">
          {contacts.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Linked Contact
              </label>
              <Select
                value={contactMap.has(editingContactId) ? editingContactId : '__custom__'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setEditingContactId(`manual_${Date.now()}`);
                    setUserConversationId('');
                    return;
                  }
                  const c = contactMap.get(val);
                  setEditingContactId(val);
                  if (c) {
                    setUserName(c.name || '');
                    setUserPhone(!isPlaceholder(c.phone) ? c.phone : '');
                    setUserEmail(!isPlaceholder(c.email) ? c.email : '');
                    setUserChannel(c.identities?.[0]?.channel || 'telegram');
                    setUserConversationId(conversationByContact.get(val) || '');
                  }
                }}
              >
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="__custom__">+ New Manual Record</option>
              </Select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Full Name
            </label>
            <Input
              placeholder="e.g. Rahim Uddin"
              value={userName}
              readOnly={Boolean(editingContactId && editingContactId !== '__custom__' && !isPlaceholder(userName))}
              disabled={Boolean(editingContactId && editingContactId !== '__custom__' && !isPlaceholder(userName))}
              onChange={(e) => setUserName(e.target.value)}
            />
            {editingContactId && editingContactId !== '__custom__' && !isPlaceholder(userName) && (
              <p className="mt-1 text-[11px] text-slate-500">
                Permanent name from social media — cannot be changed.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Mobile Number
              </label>
              <Input
                placeholder="e.g. 01712345678"
                value={userPhone}
                onChange={(e) => setUserPhone(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Email Address
              </label>
              <Input
                type="email"
                placeholder="e.g. rahim@gmail.com"
                value={userEmail}
                onChange={(e) => setUserEmail(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Channel
            </label>
            <Select
              value={userChannel}
              onChange={(e) => setUserChannel(e.target.value as ChannelType)}
            >
              <option value="telegram">Telegram</option>
              <option value="facebook">Messenger</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="instagram">Instagram</option>
              <option value="tiktok">TikTok</option>
              <option value="linkedin">LinkedIn</option>
              <option value="webchat">Webchat</option>
            </Select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Personal Brain Notes
            </label>
            <Textarea
              rows={3}
              placeholder="Preferences, order history, special instructions for this user..."
              value={userNotes}
              onChange={(e) => setUserNotes(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setUserDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={upsertUser.isPending}
              onClick={() => void handleSaveUserProfile()}
            >
              {upsertUser.isPending ? 'Saving...' : 'Save Record'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
