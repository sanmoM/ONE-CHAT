import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { INITIAL_WIDGET_CONFIG } from '@/data/mockData';
import {
  AgentAvailability,
  AppNotification,
  AuthScreenMode,
  ChatWidgetConfig,
  NavSection,
} from '@/types';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'error';
}

export type SettingsTabType =
  | 'profile'
  | 'workspace'
  | 'team'
  | 'notifications'
  | 'security'
  | 'audit'
  | 'api';

interface AppState {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setTheme: (theme: 'light' | 'dark') => void;

  isAuthenticated: boolean;
  authToken: string | null;
  setAuthToken: (token: string | null) => void;
  authMode: AuthScreenMode;
  setAuthMode: (mode: AuthScreenMode) => void;
  signInDemo: (email?: string, name?: string, token?: string) => void;
  signOut: () => void;

  currentUser: {
    id: string;
    name: string;
    email: string;
    avatarUrl: string;
    availability: AgentAvailability;
  };
  setCurrentUserAvailability: (availability: AgentAvailability) => void;
  updateCurrentUserProfile: (name: string, email: string) => void;

  activeWorkspaceId: string;
  setActiveWorkspaceId: (id: string) => void;

  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;

  settingsTab: SettingsTabType;
  setSettingsTab: (tab: SettingsTabType) => void;

  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;

  selectedConversationId: string;
  setSelectedConversationId: (id: string) => void;

  onboardingOpen: boolean;
  setOnboardingOpen: (open: boolean) => void;

  workspaceSelectorOpen: boolean;
  setWorkspaceSelectorOpen: (open: boolean) => void;

  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;

  notifications: AppNotification[];
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  widgetConfig: ChatWidgetConfig;
  setWidgetConfig: (config: ChatWidgetConfig) => void;

  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      theme: 'light',
      toggleTheme: () =>
        set((state) => {
          const next = state.theme === 'light' ? 'dark' : 'light';
          if (typeof document !== 'undefined') {
            document.documentElement.classList.toggle('dark', next === 'dark');
          }
          return { theme: next };
        }),
      setTheme: (theme) =>
        set(() => {
          if (typeof document !== 'undefined') {
            document.documentElement.classList.toggle('dark', theme === 'dark');
          }
          return { theme };
        }),

      isAuthenticated: false,
      authToken: null,
      setAuthToken: (authToken) => set({ authToken }),
      authMode: 'login',
      setAuthMode: (authMode) => set({ authMode }),
      signInDemo: (email, name, token) =>
        set((state) => ({
          isAuthenticated: true,
          authToken: token ?? state.authToken,
          currentUser: {
            ...state.currentUser,
            email: email || state.currentUser.email,
            name: name || state.currentUser.name,
          },
        })),
      signOut: () => set({ isAuthenticated: false, authToken: null, authMode: 'login' }),

      currentUser: {
        id: 'ag_sarah',
        name: 'Sarah Lin',
        email: 'sarah.lin@northstar.co',
        avatarUrl: '/src/assets/images/avatar_agent_sarah_1797157142875.jpg',
        availability: 'online',
      },
      setCurrentUserAvailability: (availability) =>
        set((state) => ({
          currentUser: { ...state.currentUser, availability },
        })),
      updateCurrentUserProfile: (name, email) =>
        set((state) => ({
          currentUser: { ...state.currentUser, name, email },
        })),

      activeWorkspaceId: 'ws_acme',
      setActiveWorkspaceId: (activeWorkspaceId) => set({ activeWorkspaceId }),

      activeSection: 'dashboard',
      setActiveSection: (activeSection) => set({ activeSection, mobileNavOpen: false }),

      settingsTab: 'profile',
      setSettingsTab: (settingsTab) => set({ settingsTab }),

      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      mobileNavOpen: false,
      setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),

      selectedConversationId: 'conv_101',
      setSelectedConversationId: (selectedConversationId) => set({ selectedConversationId }),

      onboardingOpen: false,
      setOnboardingOpen: (onboardingOpen) => set({ onboardingOpen }),

      workspaceSelectorOpen: false,
      setWorkspaceSelectorOpen: (workspaceSelectorOpen) => set({ workspaceSelectorOpen }),

      commandPaletteOpen: false,
      setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),

      notifications: [
        {
          id: 'notif_1',
          title: 'Urgent Telegram inquiry unassigned',
          detail: 'Hana Takahashi flagged a customs invoice mismatch (#JP-402).',
          time: '31m ago',
          read: false,
          conversationId: 'conv_103',
        },
        {
          id: 'notif_2',
          title: 'VIP WhatsApp reply received',
          detail: 'Elena Rostova asked about Chicago hub dispatch for #NS-9842.',
          time: '4m ago',
          read: false,
          conversationId: 'conv_101',
        },
        {
          id: 'notif_3',
          title: 'TikTok Business API approval pending',
          detail: 'Complete partner API verification in Channel Management.',
          time: '2h ago',
          read: true,
        },
      ],
      markNotificationRead: (id) =>
        set((state) => ({
          notifications: state.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
        })),
      markAllNotificationsRead: () =>
        set((state) => ({
          notifications: state.notifications.map((n) => ({ ...n, read: true })),
        })),

      widgetConfig: INITIAL_WIDGET_CONFIG,
      setWidgetConfig: (widgetConfig) => set({ widgetConfig }),

      toasts: [],
      pushToast: (toast) => {
        const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }));
        setTimeout(() => {
          set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
        }, 3800);
      },
      dismissToast: (id) =>
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
    }),
    {
      name: 'relaydesk-app-state',
      partialize: (state) => ({
        theme: state.theme,
        activeWorkspaceId: state.activeWorkspaceId,
        sidebarCollapsed: state.sidebarCollapsed,
        widgetConfig: state.widgetConfig,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState as Partial<AppState>) ?? {};
        return {
          ...currentState,
          ...persisted,
          widgetConfig: {
            ...INITIAL_WIDGET_CONFIG,
            ...(persisted.widgetConfig ?? {}),
            preChatFields: {
              ...INITIAL_WIDGET_CONFIG.preChatFields,
              ...(persisted.widgetConfig?.preChatFields ?? {}),
            },
            allowedDomains:
              persisted.widgetConfig?.allowedDomains ?? INITIAL_WIDGET_CONFIG.allowedDomains,
          },
        };
      },
    }
  )
);
