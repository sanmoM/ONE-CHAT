import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellRing,
  Bot,
  Building2,
  CheckCheck,
  ChevronDown,
  CreditCard,
  Inbox,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquareCode,
  MessageSquareText,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  User,
  Users,
  UserSquare2,
  Workflow,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import {
  useBillingAuditQuery,
  useChannelsQuery,
  useContactsQuery,
  useConversationsQuery,
  useWorkspacesQuery,
} from '@/hooks/useQueries';
import { getChannelEntitlements, getPlanDefinition } from '@/lib/plans';
import {
  BrowserPushPermission,
  getBrowserPushPermission,
  requestBrowserPushPermission,
  triggerIncomingMessagePush,
} from '@/services/notifications';
import { NavSection } from '@/types';
import { cn } from '@/lib/utils';
import { Avatar } from '@/components/ui/avatar';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { DropdownItem, DropdownMenu } from '@/components/ui/dropdown-menu';
import { Popover } from '@/components/ui/tooltip';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Workspace' | 'Operations' | 'Administration';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, group: 'Workspace' },
  { id: 'inbox', label: 'Unified Inbox', icon: Inbox, group: 'Workspace' },
  { id: 'channels', label: 'Channels', icon: Radio, group: 'Workspace' },
  { id: 'contacts', label: 'CRM Contacts', icon: UserSquare2, group: 'Operations' },
  { id: 'automation', label: 'Automation', icon: Workflow, group: 'Operations' },
  { id: 'ai-assistant', label: 'AI Assistant', icon: Bot, group: 'Operations' },
  { id: 'ecommerce', label: 'Ecommerce', icon: ShoppingBag, group: 'Operations' },
  { id: 'analytics', label: 'Analytics', icon: BarChart3, group: 'Operations' },
  { id: 'team', label: 'Team & Agents', icon: Users, group: 'Administration' },
  { id: 'widget', label: 'Live Chat Widget', icon: MessageSquareCode, group: 'Administration' },
  { id: 'billing', label: 'Billing & Plans', icon: CreditCard, group: 'Administration' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'Administration' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    theme,
    toggleTheme,
    activeSection,
    setActiveSection,
    setSettingsTab,
    sidebarCollapsed,
    setSidebarCollapsed,
    mobileNavOpen,
    setMobileNavOpen,
    activeWorkspaceId,
    setActiveWorkspaceId,
    currentUser,
    setCurrentUserAvailability,
    signOut,
    setOnboardingOpen,
    setWorkspaceSelectorOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    setSelectedConversationId,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
  } = useAppStore();

  const { data: workspaces = [] } = useWorkspacesQuery();
  const conversationsQuery = useConversationsQuery();
  const conversations = conversationsQuery.data ?? [];
  const { data: contacts = [] } = useContactsQuery();
  const { data: billingData } = useBillingAuditQuery();
  const channelEntitlements = getChannelEntitlements(billingData?.subscription);
  const { data: channels = [] } = useChannelsQuery(channelEntitlements.packageActive);
  const channelsLocked = Boolean(billingData) && !channelEntitlements.packageActive;
  const widgetLocked = !channelEntitlements.widgetAccess;

  const [cmdSearch, setCmdSearch] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [pushPerm, setPushPerm] = useState<BrowserPushPermission>(() => getBrowserPushPermission());

  const baselineLoadedRef = useRef(false);
  const knownMessageIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!conversationsQuery.isSuccess) return;

    if (!baselineLoadedRef.current) {
      baselineLoadedRef.current = true;
      for (const conv of conversations) {
        for (const msg of conv.messages) {
          knownMessageIdsRef.current.add(msg.id);
        }
      }
      return;
    }

    for (const conv of conversations) {
      const contact = contacts.find((c) => c.id === conv.contactId);
      for (const msg of conv.messages) {
        if (knownMessageIdsRef.current.has(msg.id)) continue;
        knownMessageIdsRef.current.add(msg.id);
        if (msg.senderType === 'customer' && !msg.isInternalNote) {
          const senderName = contact?.name || msg.senderName || 'Customer';
          triggerIncomingMessagePush({
            id: `notif_${msg.id}`,
            title: `New message from ${senderName}`,
            detail: msg.content || '[Attachment]',
            time: 'Just now',
            conversationId: conv.id,
            avatarUrl: contact?.avatarUrl || msg.senderAvatar,
          });
        }
      }
    }
  }, [conversations, conversationsQuery.isSuccess, contacts]);

  const unreadTotal = conversations.reduce((sum, c) => sum + c.unreadCount, 0);
  const unreadNotifCount = notifications.filter((n) => !n.read).length;
  const currentNav = NAV_ITEMS.find((n) => n.id === activeSection) ?? NAV_ITEMS[0];
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0];

  const groups: Array<NavItem['group']> = ['Workspace', 'Operations', 'Administration'];

  const q = cmdSearch.trim().toLowerCase();
  const matchedNav = NAV_ITEMS.filter((item) => item.label.toLowerCase().includes(q));
  const matchedConversations = q
    ? conversations.filter(
        (c) =>
          c.subject.toLowerCase().includes(q) ||
          c.lastMessagePreview.toLowerCase().includes(q)
      )
    : [];
  const matchedContacts = q
    ? contacts.filter(
        (ct) =>
          ct.name.toLowerCase().includes(q) ||
          ct.email.toLowerCase().includes(q)
      )
    : [];
  const matchedChannels = q
    ? channels.filter((ch) => ch.name.toLowerCase().includes(q))
    : [];

  const renderSidebarBody = (isMobile = false) => (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="flex items-center justify-between gap-2 px-3.5 h-14 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
            <MessageSquareText className="h-4 w-4" />
          </div>
          {(!sidebarCollapsed || isMobile) && (
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
              RelayDesk
            </span>
          )}
        </div>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Workspace Switcher */}
      {(!sidebarCollapsed || isMobile) && (
        <div className="px-3 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Active workspace"
              value={activeWorkspaceId || activeWorkspace?.id || ''}
              onChange={(e) => setActiveWorkspaceId(e.target.value)}
              className="flex-1 h-8 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {workspaces.length === 0 ? (
                <option value="">No workspace</option>
              ) : (
                workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              title="Create workspace"
              aria-label="Create new workspace"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {groups.map((group) => (
          <div key={group}>
            {(!sidebarCollapsed || isMobile) && (
              <p className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                {group}
              </p>
            )}
            <div className="space-y-0.5">
              {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    title={sidebarCollapsed && !isMobile ? item.label : undefined}
                    className={cn(
                      'w-full flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors duration-150 cursor-pointer',
                      active
                        ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100',
                      sidebarCollapsed && !isMobile && 'justify-center px-2'
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      {(!sidebarCollapsed || isMobile) && (
                        <span className="truncate">{item.label}</span>
                      )}
                    </span>
                    {item.id === 'inbox' && unreadTotal > 0 && (!sidebarCollapsed || isMobile) && (
                      <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400 font-semibold">
                        {unreadTotal}
                      </span>
                    )}
                    {((item.id === 'channels' && channelsLocked) ||
                      (item.id === 'widget' && widgetLocked)) &&
                      (!sidebarCollapsed || isMobile) && (
                        <Lock
                          aria-label={
                            item.id === 'channels'
                              ? 'Active package required'
                              : 'Scale Pro required'
                          }
                          className="h-3.5 w-3.5 text-slate-400 shrink-0"
                        />
                      )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Workspace Quick Switch */}
      {(!sidebarCollapsed || isMobile) && (
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setWorkspaceSelectorOpen(true)}
            className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <span className="flex items-center gap-2 truncate">
              <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span className="truncate">
                {billingData && !channelEntitlements.packageActive
                  ? 'No Active Plan'
                  : `${getPlanDefinition(billingData?.subscription.planId ?? activeWorkspace?.plan).name} Plan`}
              </span>
            </span>
            <span className="text-blue-600 dark:text-blue-400 shrink-0">Switch</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:block shrink-0 transition-all duration-150',
          sidebarCollapsed ? 'w-[68px]' : 'w-[248px]'
        )}
      >
        <div className="sticky top-0 h-screen">{renderSidebarBody(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileNavOpen(false)} />
          <div className="relative z-10 w-[264px] max-w-[85vw] h-full">
            {renderSidebarBody(true)}
          </div>
        </div>
      )}

      {/* Main Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <button
                type="button"
                onClick={() => setWorkspaceSelectorOpen(true)}
                className="hidden sm:inline text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 truncate cursor-pointer"
              >
                {activeWorkspace?.name ?? 'Workspace'}
              </button>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentNav.label}
              </h1>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Global Search Trigger */}
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="hidden md:flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-500 hover:text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Search workspace...</span>
              <kbd className="ml-1 font-mono text-[10px] text-slate-400">⌘K</kbd>
            </button>

            {/* Availability Status */}
            <div className="hidden sm:flex items-center gap-1.5 h-9 rounded-lg border border-slate-200 bg-white px-2.5 dark:border-slate-800 dark:bg-slate-900">
              <span
                className={cn(
                  'h-2 w-2 rounded-full shrink-0',
                  currentUser.availability === 'online'
                    ? 'bg-emerald-500'
                    : currentUser.availability === 'away'
                    ? 'bg-amber-400'
                    : 'bg-slate-400'
                )}
              />
              <select
                aria-label="Agent availability"
                value={currentUser.availability}
                onChange={(e) =>
                  setCurrentUserAvailability(e.target.value as 'online' | 'away' | 'offline')
                }
                className="bg-transparent text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none"
              >
                <option value="online">Online</option>
                <option value="away">Away</option>
                <option value="offline">Offline</option>
              </select>
            </div>

            {/* Notifications Menu */}
            <Popover
              open={notifOpen}
              onClose={() => setNotifOpen(false)}
              className="w-80 p-0 overflow-hidden"
              trigger={
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label="Notifications"
                  className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-blue-600 text-[10px] font-mono font-semibold text-white tabular-nums">
                      {unreadNotifCount}
                    </span>
                  )}
                </button>
              }
            >
              <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Notifications
                </span>
                <button
                  type="button"
                  onClick={markAllNotificationsRead}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                >
                  <CheckCheck className="h-3 w-3" /> Mark all read
                </button>
              </div>
              {pushPerm !== 'unsupported' && (
                <div className="px-3.5 py-2 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <BellRing className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                    {pushPerm === 'granted'
                      ? 'Browser push alerts active'
                      : pushPerm === 'denied'
                      ? 'Browser push blocked in site settings'
                      : 'Enable desktop push alerts'}
                  </span>
                  {pushPerm === 'default' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await requestBrowserPushPermission();
                        setPushPerm(res);
                      }}
                      className="text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400 cursor-pointer shrink-0"
                    >
                      Enable
                    </button>
                  )}
                  {pushPerm === 'granted' && (
                    <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                  )}
                </div>
              )}
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {notifications.length === 0 ? (
                  <p className="px-3.5 py-6 text-center text-xs text-slate-400">
                    No notifications yet.
                  </p>
                ) : (
                  notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        markNotificationRead(n.id);
                        if (n.conversationId) {
                          setSelectedConversationId(n.conversationId);
                          setActiveSection('inbox');
                        }
                        setNotifOpen(false);
                      }}
                      className={cn(
                        'w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer flex items-start gap-2.5',
                        !n.read && 'bg-blue-50/40 dark:bg-blue-950/20'
                      )}
                    >
                      <Avatar
                        src={n.avatarUrl}
                        name={n.title.replace(/^New message from\s*/i, '') || 'User'}
                        size="xs"
                        status="online"
                        className="mt-0.5"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {n.title}
                          </p>
                          <span className="text-[10px] text-slate-400 shrink-0">{n.time}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                          {n.detail}
                        </p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </Popover>

            {/* Theme Switcher */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>

            {/* User Profile Dropdown */}
            <DropdownMenu
              width="w-60"
              trigger={
                <button
                  type="button"
                  className="flex items-center gap-2 h-9 pl-1.5 pr-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Avatar
                    src={currentUser.avatarUrl}
                    name={currentUser.name || currentUser.email || 'Account'}
                    size="xs"
                    status={currentUser.availability}
                  />
                  <span className="hidden md:inline text-xs font-medium text-slate-800 dark:text-slate-200 max-w-[100px] truncate">
                    {currentUser.name || currentUser.email || 'Account'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </button>
              }
            >
              {(close) => (
                <div>
                  <div className="px-2.5 py-2 border-b border-slate-100 dark:border-slate-800 mb-1">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {currentUser.name || currentUser.email || 'Account'}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">{currentUser.email}</p>
                  </div>
                  <DropdownItem
                    onClick={() => {
                      setSettingsTab('profile');
                      setActiveSection('settings');
                      close();
                    }}
                  >
                    <User className="h-3.5 w-3.5" /> User Profile
                  </DropdownItem>
                  <DropdownItem
                    onClick={() => {
                      setSettingsTab('security');
                      setActiveSection('settings');
                      close();
                    }}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> Security, 2FA & Sessions
                  </DropdownItem>
                  <DropdownItem
                    onClick={() => {
                      setWorkspaceSelectorOpen(true);
                      close();
                    }}
                  >
                    <Building2 className="h-3.5 w-3.5" /> Switch Workspace
                  </DropdownItem>
                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                  <DropdownItem
                    destructive
                    onClick={() => {
                      close();
                      signOut();
                    }}
                  >
                    <LogOut className="h-3.5 w-3.5" /> Sign Out
                  </DropdownItem>
                </div>
              )}
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 min-w-0">{children}</main>
      </div>

      {/* Global Search Dialog */}
      <Dialog
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        title="Global Search"
        description="Search conversations, CRM contacts, channels, and workspace modules."
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <Input
            autoFocus
            placeholder="Search conversations, contacts, channels, or settings..."
            value={cmdSearch}
            onChange={(e) => setCmdSearch(e.target.value)}
          />
          <div className="max-h-72 overflow-y-auto space-y-4">
            {matchedConversations.length > 0 && (
              <div>
                <p className="text-[11px] font-medium text-slate-400 mb-1 px-2">Conversations</p>
                {matchedConversations.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedConversationId(c.id);
                      setActiveSection('inbox');
                      setCommandPaletteOpen(false);
                      setCmdSearch('');
                    }}
                    className="w-full px-2 py-2 text-left rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{c.subject}</p>
                    <p className="text-[11px] text-slate-500 truncate">{c.lastMessagePreview}</p>
                  </button>
                ))}
              </div>
            )}

            {matchedContacts.length > 0 && (
              <div>
                <p className="text-[11px] font-medium text-slate-400 mb-1 px-2">Contacts</p>
                {matchedContacts.map((ct) => (
                  <button
                    key={ct.id}
                    type="button"
                    onClick={() => {
                      setActiveSection('contacts');
                      setCommandPaletteOpen(false);
                      setCmdSearch('');
                    }}
                    className="w-full px-2 py-2 text-left rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer flex justify-between text-xs"
                  >
                    <span className="font-medium text-slate-900 dark:text-slate-100">{ct.name}</span>
                    <span className="text-slate-400">{ct.email}</span>
                  </button>
                ))}
              </div>
            )}

            {matchedChannels.length > 0 && (
              <div>
                <p className="text-[11px] font-medium text-slate-400 mb-1 px-2">Channels</p>
                {matchedChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setActiveSection('channels');
                      setCommandPaletteOpen(false);
                      setCmdSearch('');
                    }}
                    className="w-full px-2 py-2 text-left rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer flex justify-between text-xs"
                  >
                    <span className="font-medium text-slate-900 dark:text-slate-100">{ch.name}</span>
                    <span className="text-slate-400">{ch.handle}</span>
                  </button>
                ))}
              </div>
            )}

            <div>
              <p className="text-[11px] font-medium text-slate-400 mb-1 px-2">Navigation</p>
              {matchedNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setCommandPaletteOpen(false);
                      setCmdSearch('');
                    }}
                    className="w-full flex items-center justify-between py-2 px-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 font-medium text-slate-800 dark:text-slate-200">
                      <Icon className="h-4 w-4 text-slate-400" />
                      {item.label}
                    </span>
                    <span className="text-xs text-slate-400">{item.group}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
