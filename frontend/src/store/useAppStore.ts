import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  AgentAvailability,
  AppNotification,
  AuthScreenMode,
  ChatWidgetConfig,
  NavSection,
} from '@/types';

const DEFAULT_WIDGET_CONFIG: ChatWidgetConfig = {
  brandName: 'Support Chat',
  logoMark: 'bubble',
  welcomeHeading: 'How can we help?',
  welcomeSubtext: 'Send us a message and our team will reply shortly.',
  accentColor: '#2563EB',
  position: 'bottom-right',
  requirePreChatEmail: false,
  preChatFields: {
    name: true,
    email: true,
    department: false,
  },
  showAgentAvatars: true,
  offlineHeading: 'We are currently offline',
  offlineMessage: 'Leave your details and we will get back to you by email.',
  language: 'English',
  allowedDomains: [],
};

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'error';
  conversationId?: string;
  avatarUrl?: string;
}

export interface NotificationPreferences {
  soundEnabled: boolean;
  desktopPushEnabled: boolean;
  unassignedAlerts: boolean;
  slaAlerts: boolean;
  dailyDigest: boolean;
}

const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  soundEnabled: true,
  desktopPushEnabled: true,
  unassignedAlerts: true,
  slaAlerts: true,
  dailyDigest: false,
};

export type SettingsTabType =
  | 'profile'
  | 'workspace'
  | 'users'
  | 'team'
  | 'notifications'
  | 'smtp'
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
  signInDemo: (
    email?: string,
    name?: string,
    token?: string,
    id?: string,
    role?: string,
    permissions?: string[]
  ) => void;
  signOut: () => void;

  currentUser: {
    id: string;
    name: string;
    email: string;
    role: string;
    permissions: string[];
    avatarUrl: string;
    availability: AgentAvailability;
  };
  setCurrentUserAvailability: (availability: AgentAvailability) => void;
  updateCurrentUserProfile: (name: string, email: string) => void;
  setCurrentUserAccess: (role: string, permissions: string[]) => void;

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

  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;

  notifications: AppNotification[];
  addNotification: (notification: AppNotification) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  notificationPreferences: NotificationPreferences;
  setNotificationPreferences: (patch: Partial<NotificationPreferences>) => void;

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
      signInDemo: (email, name, token, id, role, permissions) =>
        set((state) => ({
          isAuthenticated: true,
          authToken: token ?? state.authToken,
          currentUser: {
            ...state.currentUser,
            id: id || state.currentUser.id,
            email: email || state.currentUser.email,
            name: name || state.currentUser.name,
            role: role ?? state.currentUser.role,
            permissions: permissions ?? state.currentUser.permissions,
          },
        })),
      signOut: () =>
        set({
          isAuthenticated: false,
          authToken: null,
          authMode: 'login',
          activeWorkspaceId: '',
          selectedConversationId: '',
          currentUser: {
            id: '',
            name: '',
            email: '',
            role: '',
            permissions: [],
            avatarUrl: '',
            availability: 'online',
          },
        }),

      currentUser: {
        id: '',
        name: '',
        email: '',
        role: '',
        permissions: [],
        avatarUrl: '',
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
      setCurrentUserAccess: (role, permissions) =>
        set((state) => ({
          currentUser: { ...state.currentUser, role, permissions },
        })),

      activeWorkspaceId: '',
      setActiveWorkspaceId: (activeWorkspaceId) => set({ activeWorkspaceId }),

      activeSection: 'dashboard',
      setActiveSection: (activeSection) => set({ activeSection, mobileNavOpen: false }),

      settingsTab: 'profile',
      setSettingsTab: (settingsTab) => set({ settingsTab }),

      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      mobileNavOpen: false,
      setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),

      selectedConversationId: '',
      setSelectedConversationId: (selectedConversationId) => set({ selectedConversationId }),

      commandPaletteOpen: false,
      setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),

      notifications: [],
      addNotification: (notification) =>
        set((state) => {
          if (state.notifications.some((n) => n.id === notification.id)) {
            return state;
          }
          return {
            notifications: [notification, ...state.notifications].slice(0, 50),
          };
        }),
      markNotificationRead: (id) =>
        set((state) => ({
          notifications: state.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
        })),
      markAllNotificationsRead: () =>
        set((state) => ({
          notifications: state.notifications.map((n) => ({ ...n, read: true })),
        })),

      notificationPreferences: DEFAULT_NOTIFICATION_PREFS,
      setNotificationPreferences: (patch) =>
        set((state) => ({
          notificationPreferences: { ...state.notificationPreferences, ...patch },
        })),

      widgetConfig: DEFAULT_WIDGET_CONFIG,
      setWidgetConfig: (widgetConfig) => set({ widgetConfig }),

      toasts: [],
      pushToast: (toast) => {
        const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }));
        setTimeout(() => {
          set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
        }, 4500);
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
        notificationPreferences: state.notificationPreferences,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState as Partial<AppState>) ?? {};
        return {
          ...currentState,
          ...persisted,
          notificationPreferences: {
            ...DEFAULT_NOTIFICATION_PREFS,
            ...(persisted.notificationPreferences ?? {}),
          },
          widgetConfig: {
            ...DEFAULT_WIDGET_CONFIG,
            ...(persisted.widgetConfig ?? {}),
            preChatFields: {
              ...DEFAULT_WIDGET_CONFIG.preChatFields,
              ...(persisted.widgetConfig?.preChatFields ?? {}),
            },
            allowedDomains:
              persisted.widgetConfig?.allowedDomains ?? DEFAULT_WIDGET_CONFIG.allowedDomains,
          },
        };
      },
    }
  )
);
