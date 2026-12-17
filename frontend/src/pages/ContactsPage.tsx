import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowUpRight,
  Check,
  Plus,
  Search,
  Tag,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  useAddContactNoteMutation,
  useContactsQuery,
  useConversationsQuery,
  useCreateContactMutation,
  useUpdateContactProfileMutation,
  useUpdateContactTagsMutation,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import { ChannelType, Contact, ContactCustomField, ContactIdentity } from '@/types';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ColumnDef, DataTable, Pagination } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Drawer } from '@/components/ui/drawer';
import { Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState, StatusIndicator } from '@/components/ui/status-indicator';
import { SegmentedControl, UnderlineTabs } from '@/components/ui/tabs';
import { ChannelIcon } from '@/components/shared/ChannelMark';
import { formatRelativeTime, isUserActiveOnline } from '@/lib/utils';

const contactSchema = z.object({
  name: z.string().min(2, 'Contact name is required'),
  email: z.string().email('Enter a valid email address'),
  phone: z.string().min(4, 'Enter phone number'),
  company: z.string().optional(),
  location: z.string().min(2, 'Enter city or country'),
  lifecycleStage: z.enum(['Lead', 'Customer', 'VIP', 'At Risk']),
  channel: z.enum(['whatsapp', 'instagram', 'facebook', 'telegram', 'tiktok', 'linkedin', 'webchat']),
  handle: z.string().min(2, 'Enter social handle or ID'),
});

const PAGE_SIZE = 6;

export function ContactsPage() {
  const { data: contacts = [] } = useContactsQuery();
  const { data: conversations = [] } = useConversationsQuery();
  const createContact = useCreateContactMutation();
  const addNote = useAddContactNoteMutation();
  const updateTags = useUpdateContactTagsMutation();
  const updateProfile = useUpdateContactProfileMutation();
  const { currentUser, pushToast, setSelectedConversationId, setActiveSection } = useAppStore();

  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [page, setPage] = useState(1);

  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'profile' | 'fields' | 'identities' | 'history'>('profile');
  const [addOpen, setAddOpen] = useState(false);

  // Drawer editable states
  const [profileDraft, setProfileDraft] = useState<{
    name: string;
    email: string;
    phone: string;
    company: string;
    location: string;
    lifecycleStage: Contact['lifecycleStage'];
  } | null>(null);
  const [newTag, setNewTag] = useState('');
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldValue, setNewFieldValue] = useState('');
  const [newIdChannel, setNewIdChannel] = useState<ChannelType>('whatsapp');
  const [newIdHandle, setNewIdHandle] = useState('');
  const [drawerNote, setDrawerNote] = useState('');

  const form = useForm<z.infer<typeof contactSchema>>({
    resolver: zodResolver(contactSchema),
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      company: '',
      location: '',
      lifecycleStage: 'Lead',
      channel: 'whatsapp',
      handle: '',
    },
  });

  const allTags = useMemo(() => {
    const set = new Set<string>();
    contacts.forEach((c) => c.tags.forEach((t) => set.add(t)));
    return Array.from(set);
  }, [contacts]);

  const openContactDrawer = (contact: Contact) => {
    setSelectedContactId(contact.id);
    setDrawerTab('profile');
    setProfileDraft({
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      company: contact.company ?? '',
      location: contact.location,
      lifecycleStage: contact.lifecycleStage,
    });
  };

  const handleCreate = form.handleSubmit(async (values) => {
    const created = await createContact.mutateAsync({
      name: values.name,
      email: values.email,
      phone: values.phone,
      company: values.company,
      location: values.location,
      lifecycleStage: values.lifecycleStage,
      channel: values.channel as ChannelType,
      handle: values.handle,
    });
    setAddOpen(false);
    form.reset();
    openContactDrawer(created);
    pushToast({ title: 'Contact added to CRM', description: created.name, variant: 'success' });
  });

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return contacts.filter((c) => {
      const matchesStage = stageFilter === 'all' || c.lifecycleStage === stageFilter;
      const matchesTag = tagFilter === 'all' || c.tags.includes(tagFilter);
      const matchesSearch =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.company?.toLowerCase().includes(q) ?? false) ||
        c.tags.some((t) => t.toLowerCase().includes(q));
      return matchesStage && matchesTag && matchesSearch;
    });
  }, [contacts, search, stageFilter, tagFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const activeContact = contacts.find((c) => c.id === selectedContactId) ?? null;
  const contactConversations = useMemo(
    () => (activeContact ? conversations.filter((c) => c.contactId === activeContact.id) : []),
    [activeContact, conversations]
  );

  const columns: ColumnDef<Contact>[] = [
    {
      key: 'customer',
      header: 'Customer',
      render: (contact) => {
        const isOnline = isUserActiveOnline(contact.lastSeenAt);
        return (
          <div className="flex items-center gap-3">
            <Avatar
              src={contact.avatarUrl}
              name={contact.name}
              size="sm"
              status={isOnline ? 'online' : undefined}
            />
            <div className="min-w-0">
              <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{contact.name}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {contact.email}
                {contact.company ? ` · ${contact.company}` : ''}
              </p>
            </div>
          </div>
        );
      },
    },
    {
      key: 'identities',
      header: 'Linked Channels',
      render: (contact) => (
        <div className="flex items-center gap-2">
          {contact.identities.map((idn) => (
            <span key={`${idn.channel}-${idn.handle}`} title={idn.handle}>
              <ChannelIcon channel={idn.channel} className="h-4 w-4" />
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'stage',
      header: 'Stage',
      render: (contact) => (
        <StatusIndicator
          tone={
            contact.lifecycleStage === 'VIP'
              ? 'info'
              : contact.lifecycleStage === 'At Risk'
              ? 'danger'
              : contact.lifecycleStage === 'Customer'
              ? 'success'
              : 'neutral'
          }
          label={contact.lifecycleStage}
        />
      ),
    },
    {
      key: 'tags',
      header: 'Tags',
      render: (contact) => (
        <span className="text-xs text-slate-500 dark:text-slate-400 max-w-[180px] truncate block">
          {contact.tags.join(' · ') || '—'}
        </span>
      ),
    },
    {
      key: 'convs',
      header: 'Threads',
      align: 'right',
      render: (contact) => (
        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
          {contact.totalConversations}
        </span>
      ),
    },
    {
      key: 'ltv',
      header: 'LTV',
      align: 'right',
      render: (contact) => (
        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
          ${contact.lifetimeValue.toLocaleString()}
        </span>
      ),
    },
    {
      key: 'lastActive',
      header: 'Last Active',
      align: 'right',
      render: (contact) =>
        isUserActiveOnline(contact.lastSeenAt) ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Online
          </span>
        ) : (
          <span className="text-xs text-slate-500 tabular-nums">
            {formatRelativeTime(contact.lastSeenAt)}
          </span>
        ),
    },
  ];

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            CRM & Customer Profiles
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Unified customer identities, custom CRM attributes, tags, internal notes, and omnichannel thread history.
          </p>
        </div>
        <Button size="sm" onClick={() => setAddOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Contact
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              className="pl-9 h-9 text-xs"
              placeholder="Search name, email, phone, company, or tag..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            aria-label="Filter by contact tag"
            value={tagFilter}
            onChange={(e) => {
              setTagFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="all">All Tags</option>
            {allTags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <SegmentedControl
          value={stageFilter}
          onChange={(st) => {
            setStageFilter(st);
            setPage(1);
          }}
          options={[
            { id: 'all', label: 'All', count: contacts.length },
            { id: 'VIP', label: 'VIP' },
            { id: 'Customer', label: 'Customer' },
            { id: 'Lead', label: 'Lead' },
            { id: 'At Risk', label: 'At Risk' },
          ]}
        />
      </div>

      <div className="space-y-3">
        <DataTable
          data={paginated}
          columns={columns}
          rowKey={(c) => c.id}
          onRowClick={openContactDrawer}
          emptyState={
            <EmptyState
              icon={Users}
              title="No matching CRM contacts"
              description="Try clearing your search query, lifecycle stage, or tag filter."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch('');
                    setStageFilter('all');
                    setTagFilter('all');
                  }}
                >
                  Reset Filters
                </Button>
              }
            />
          }
        />
        {filtered.length > PAGE_SIZE && (
          <Pagination
            page={safePage}
            totalPages={totalPages}
            totalItems={filtered.length}
            onPageChange={setPage}
          />
        )}
      </div>

      {/* Contact Details & Profile Drawer */}
      <Drawer
        open={Boolean(activeContact && profileDraft)}
        onClose={() => {
          setSelectedContactId(null);
          setProfileDraft(null);
        }}
        title={activeContact ? activeContact.name : 'Contact Details'}
        description={
          activeContact
            ? `${activeContact.company || activeContact.location} · LTV $${activeContact.lifetimeValue.toLocaleString()}`
            : undefined
        }
        width="max-w-xl"
      >
        {activeContact && profileDraft && (
          <div className="space-y-5">
            <div className="flex items-center gap-3.5">
              <Avatar
                src={activeContact.avatarUrl}
                name={activeContact.name}
                size="lg"
                status={isUserActiveOnline(activeContact.lastSeenAt) ? 'online' : undefined}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {activeContact.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeContact.identities.length} linked channel identities ·{' '}
                  {isUserActiveOnline(activeContact.lastSeenAt) ? (
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      Online now
                    </span>
                  ) : (
                    `Last seen ${formatRelativeTime(activeContact.lastSeenAt)}`
                  )}
                </p>
              </div>
            </div>

            <UnderlineTabs
              value={drawerTab}
              onChange={setDrawerTab}
              tabs={[
                { id: 'profile', label: 'Profile & Tags' },
                { id: 'fields', label: `Custom Fields (${activeContact.customFields.length})` },
                { id: 'identities', label: `Identities (${activeContact.identities.length})` },
                { id: 'history', label: `History & Notes (${contactConversations.length})` },
              ]}
            />

            {drawerTab === 'profile' && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Full Name
                    </label>
                    <Input
                      value={profileDraft.name}
                      onChange={(e) => setProfileDraft({ ...profileDraft, name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Lifecycle Stage
                    </label>
                    <Select
                      value={profileDraft.lifecycleStage}
                      onChange={(e) =>
                        setProfileDraft({
                          ...profileDraft,
                          lifecycleStage: e.target.value as Contact['lifecycleStage'],
                        })
                      }
                    >
                      <option value="Lead">Lead</option>
                      <option value="Customer">Customer</option>
                      <option value="VIP">VIP</option>
                      <option value="At Risk">At Risk</option>
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Email
                    </label>
                    <Input
                      type="email"
                      value={profileDraft.email}
                      onChange={(e) => setProfileDraft({ ...profileDraft, email: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Phone
                    </label>
                    <Input
                      value={profileDraft.phone}
                      onChange={(e) => setProfileDraft({ ...profileDraft, phone: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Company
                    </label>
                    <Input
                      value={profileDraft.company}
                      onChange={(e) =>
                        setProfileDraft({ ...profileDraft, company: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Location
                    </label>
                    <Input
                      value={profileDraft.location}
                      onChange={(e) =>
                        setProfileDraft({ ...profileDraft, location: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button
                    size="sm"
                    disabled={updateProfile.isPending}
                    onClick={async () => {
                      await updateProfile.mutateAsync({
                        contactId: activeContact.id,
                        ...profileDraft,
                      });
                      pushToast({ title: 'Contact profile saved', variant: 'success' });
                    }}
                  >
                    Save Profile Changes
                  </Button>
                </div>

                {/* Contact Tags */}
                <div className="space-y-2.5 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-slate-400" />
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Contact Tags
                    </h4>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeContact.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {tag}
                        <button
                          type="button"
                          aria-label={`Remove tag ${tag}`}
                          onClick={() =>
                            updateTags.mutate({
                              contactId: activeContact.id,
                              tags: activeContact.tags.filter((t) => t !== tag),
                            })
                          }
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      className="h-8 text-xs"
                      placeholder="Add tag (e.g. Wholesale, Priority)..."
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newTag.trim()) {
                          e.preventDefault();
                          if (!activeContact.tags.includes(newTag.trim())) {
                            updateTags.mutate({
                              contactId: activeContact.id,
                              tags: [...activeContact.tags, newTag.trim()],
                            });
                          }
                          setNewTag('');
                        }
                      }}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!newTag.trim()}
                      onClick={() => {
                        if (!newTag.trim()) return;
                        if (!activeContact.tags.includes(newTag.trim())) {
                          updateTags.mutate({
                            contactId: activeContact.id,
                            tags: [...activeContact.tags, newTag.trim()],
                          });
                        }
                        setNewTag('');
                      }}
                    >
                      Add Tag
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {drawerTab === 'fields' && (
              <div className="space-y-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Structured CRM attributes synced across automation conditions and agent views.
                </p>
                <div className="space-y-2.5">
                  {activeContact.customFields.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-400">
                      No custom fields recorded yet.
                    </div>
                  ) : (
                    activeContact.customFields.map((cf) => (
                      <div
                        key={cf.id}
                        className="grid grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 p-2.5 dark:border-slate-800"
                      >
                        <span className="col-span-5 text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                          {cf.key}
                        </span>
                        <Input
                          className="col-span-6 h-8 text-xs"
                          value={cf.value}
                          onChange={(e) => {
                            const updatedFields: ContactCustomField[] =
                              activeContact.customFields.map((item) =>
                                item.id === cf.id ? { ...item, value: e.target.value } : item
                              );
                            updateProfile.mutate({
                              contactId: activeContact.id,
                              customFields: updatedFields,
                            });
                          }}
                        />
                        <button
                          type="button"
                          aria-label={`Delete field ${cf.key}`}
                          onClick={() => {
                            updateProfile.mutate({
                              contactId: activeContact.id,
                              customFields: activeContact.customFields.filter(
                                (item) => item.id !== cf.id
                              ),
                            });
                          }}
                          className="col-span-1 flex justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Add Custom Field
                  </p>
                  <div className="grid grid-cols-12 gap-2">
                    <Input
                      className="col-span-5 h-8 text-xs"
                      placeholder="Field name (e.g. Account Tier)"
                      value={newFieldKey}
                      onChange={(e) => setNewFieldKey(e.target.value)}
                    />
                    <Input
                      className="col-span-5 h-8 text-xs"
                      placeholder="Value"
                      value={newFieldValue}
                      onChange={(e) => setNewFieldValue(e.target.value)}
                    />
                    <Button
                      size="sm"
                      className="col-span-2"
                      disabled={!newFieldKey.trim() || !newFieldValue.trim()}
                      onClick={async () => {
                        const nextFields: ContactCustomField[] = [
                          ...activeContact.customFields,
                          {
                            id: `cf_${Date.now()}`,
                            key: newFieldKey.trim(),
                            value: newFieldValue.trim(),
                          },
                        ];
                        await updateProfile.mutateAsync({
                          contactId: activeContact.id,
                          customFields: nextFields,
                        });
                        setNewFieldKey('');
                        setNewFieldValue('');
                        pushToast({ title: 'Custom field added', variant: 'success' });
                      }}
                    >
                      Add
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {drawerTab === 'identities' && (
              <div className="space-y-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Manage merged social handles and verified messaging identifiers for this contact.
                </p>
                <div className="space-y-2">
                  {activeContact.identities.map((idn, idx) => (
                    <div
                      key={`${idn.channel}-${idn.handle}-${idx}`}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ChannelIcon channel={idn.channel} className="h-4 w-4 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {idn.handle}
                          </p>
                          <p className="text-[11px] text-slate-400 capitalize">{idn.channel}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const updated: ContactIdentity[] = activeContact.identities.map(
                              (item, i) => (i === idx ? { ...item, verified: !item.verified } : item)
                            );
                            updateProfile.mutate({
                              contactId: activeContact.id,
                              identities: updated,
                            });
                          }}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium border cursor-pointer ${
                            idn.verified
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400'
                              : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {idn.verified ? <Check className="h-3 w-3" /> : <UserCheck className="h-3 w-3" />}
                          {idn.verified ? 'Verified' : 'Verify'}
                        </button>
                        {activeContact.identities.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Unlink ${idn.handle}`}
                            onClick={() => {
                              updateProfile.mutate({
                                contactId: activeContact.id,
                                identities: activeContact.identities.filter((_, i) => i !== idx),
                              });
                            }}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Link New Channel Identity
                  </p>
                  <div className="grid grid-cols-12 gap-2">
                    <Select
                      className="col-span-4 h-8 text-xs"
                      value={newIdChannel}
                      onChange={(e) => setNewIdChannel(e.target.value as ChannelType)}
                    >
                      <option value="whatsapp">WhatsApp</option>
                      <option value="instagram">Instagram</option>
                      <option value="facebook">Messenger</option>
                      <option value="telegram">Telegram</option>
                      <option value="tiktok">TikTok</option>
                      <option value="linkedin">LinkedIn</option>
                      <option value="webchat">Web Chat</option>
                    </Select>
                    <Input
                      className="col-span-6 h-8 text-xs"
                      placeholder="@handle or phone"
                      value={newIdHandle}
                      onChange={(e) => setNewIdHandle(e.target.value)}
                    />
                    <Button
                      size="sm"
                      className="col-span-2"
                      disabled={!newIdHandle.trim()}
                      onClick={async () => {
                        await updateProfile.mutateAsync({
                          contactId: activeContact.id,
                          identities: [
                            ...activeContact.identities,
                            { channel: newIdChannel, handle: newIdHandle.trim(), verified: true },
                          ],
                        });
                        setNewIdHandle('');
                        pushToast({ title: 'Channel identity linked', variant: 'success' });
                      }}
                    >
                      Link
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {drawerTab === 'history' && (
              <div className="space-y-5">
                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Conversation History ({contactConversations.length})
                  </h4>
                  {contactConversations.length === 0 ? (
                    <p className="text-xs text-slate-400">No conversations recorded yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {contactConversations.map((conv) => (
                        <div
                          key={conv.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <ChannelIcon channel={conv.channel} className="h-4 w-4 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {conv.subject}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {conv.status} · {formatRelativeTime(conv.lastMessageAt)}
                              </p>
                            </div>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSelectedConversationId(conv.id);
                              setSelectedContactId(null);
                              setActiveSection('inbox');
                            }}
                          >
                            Open
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Internal Notes
                  </h4>
                  <div className="space-y-2">
                    <Textarea
                      rows={2}
                      placeholder="Add an internal note visible only to teammates..."
                      value={drawerNote}
                      onChange={(e) => setDrawerNote(e.target.value)}
                    />
                    <Button
                      size="sm"
                      disabled={!drawerNote.trim()}
                      onClick={async () => {
                        if (!drawerNote.trim()) return;
                        await addNote.mutateAsync({
                          contactId: activeContact.id,
                          authorName: currentUser.name,
                          content: drawerNote.trim(),
                        });
                        setDrawerNote('');
                        pushToast({ title: 'Note saved', variant: 'success' });
                      }}
                    >
                      Add Note
                    </Button>
                  </div>
                  <div className="space-y-2">
                    {activeContact.notes.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950"
                      >
                        <p className="text-slate-700 dark:text-slate-300">{n.content}</p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {n.authorName} · {formatRelativeTime(n.createdAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Create Contact Modal */}
      <Dialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add CRM Contact"
        description="Create a unified customer profile linked to a social messaging handle."
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Full Name</label>
              <Input {...form.register('name')} placeholder="Full name" />
              {form.formState.errors.name && (
                <p className="mt-1 text-xs text-red-600">{form.formState.errors.name.message}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Lifecycle Stage</label>
              <Select {...form.register('lifecycleStage')}>
                <option value="Lead">Lead</option>
                <option value="Customer">Customer</option>
                <option value="VIP">VIP</option>
                <option value="At Risk">At Risk</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Email</label>
              <Input type="email" {...form.register('email')} placeholder="name@company.com" />
              {form.formState.errors.email && (
                <p className="mt-1 text-xs text-red-600">{form.formState.errors.email.message}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <Input {...form.register('phone')} placeholder="+1 (555) 000-0000" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Company</label>
              <Input {...form.register('company')} placeholder="Optional" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Location</label>
              <Input {...form.register('location')} placeholder="City, Country" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Primary Channel</label>
              <Select {...form.register('channel')}>
                <option value="whatsapp">WhatsApp</option>
                <option value="instagram">Instagram</option>
                <option value="facebook">Messenger</option>
                <option value="telegram">Telegram</option>
                <option value="tiktok">TikTok</option>
                <option value="linkedin">LinkedIn</option>
                <option value="webchat">Web Chat</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Channel Handle / ID</label>
              <Input {...form.register('handle')} placeholder="@handle" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createContact.isPending}>
              Save Contact
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
