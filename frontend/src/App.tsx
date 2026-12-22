import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAppStore } from '@/store/useAppStore';
import { connectWorkspaceSocket, disconnectWorkspaceSocket } from '@/services/socketClient';
import { AppShell } from '@/components/layout/AppShell';
import { AuthScreen } from '@/components/auth/AuthScreen';
import { WorkspaceOnboardingModal } from '@/components/onboarding/WorkspaceOnboardingModal';
import { Toaster } from '@/components/ui/toaster';
import { DashboardPage } from '@/pages/DashboardPage';
import { InboxPage } from '@/pages/InboxPage';
import { ChannelsPage } from '@/pages/ChannelsPage';
import { ContactsPage } from '@/pages/ContactsPage';
import { AnalyticsPage } from '@/pages/AnalyticsPage';
import { AiAssistantPage } from '@/pages/AiAssistantPage';
import { EcommercePage } from '@/pages/EcommercePage';
import { TeamPage } from '@/pages/TeamPage';
import { WidgetPage } from '@/pages/WidgetPage';
import { BillingPage } from '@/pages/BillingPage';
import { SettingsPage } from '@/pages/SettingsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function MainRouter() {
  const {
    isAuthenticated,
    authToken,
    activeWorkspaceId,
    activeSection,
    theme,
    setCommandPaletteOpen,
    setAuthMode,
  } = useAppStore();

  const [resetToken, setResetToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('reset_token');
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('reset_token');
    if (token) {
      setResetToken(token);
      setAuthMode('reset-password');
      params.delete('reset_token');
      const remaining = params.toString();
      const cleanUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }
  }, [setAuthMode]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    if (!isAuthenticated || resetToken) {
      disconnectWorkspaceSocket();
      return;
    }
    const cleanup = connectWorkspaceSocket(activeWorkspaceId, authToken, queryClient);
    return () => {
      cleanup();
    };
  }, [isAuthenticated, authToken, activeWorkspaceId, resetToken]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen]);

  if (!isAuthenticated || resetToken) {
    return (
      <>
        <AuthScreen
          initialResetToken={resetToken}
          onResetTokenConsumed={() => setResetToken(null)}
        />
        <Toaster />
      </>
    );
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return <DashboardPage />;
      case 'inbox':
        return <InboxPage />;
      case 'channels':
        return <ChannelsPage />;
      case 'contacts':
        return <ContactsPage />;
      case 'analytics':
        return <AnalyticsPage />;
      case 'ai-assistant':
        return <AiAssistantPage />;
      case 'ecommerce':
        return <EcommercePage />;
      case 'team':
        return <TeamPage />;
      case 'widget':
        return <WidgetPage />;
      case 'billing':
        return <BillingPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <DashboardPage />;
    }
  };

  return (
    <>
      <AppShell>{renderSection()}</AppShell>
      <WorkspaceOnboardingModal />
      <Toaster />
    </>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MainRouter />
    </QueryClientProvider>
  );
}
