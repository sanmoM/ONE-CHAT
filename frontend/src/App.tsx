import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { hasClientPermission, SECTION_PERMISSION_MAP } from '@/lib/rbac';
import { authApi } from '@/services/apiClient';
import { connectWorkspaceSocket, disconnectWorkspaceSocket } from '@/services/socketClient';
import { AppShell } from '@/components/layout/AppShell';
import { AuthScreen } from '@/components/auth/AuthScreen';
import { DatabaseConnectionGate } from '@/components/system/DatabaseConnectionGate';
import { ErrorBoundary } from '@/components/system/ErrorBoundary';
import { Button } from '@/components/ui/button';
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
import { PublicCheckoutPage } from '@/pages/PublicCheckoutPage';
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
    currentUser,
    activeWorkspaceId,
    activeSection,
    setActiveSection,
    setCurrentUserAccess,
    signOut,
    setCommandPaletteOpen,
    setAuthMode,
  } = useAppStore();

  const [resetToken, setResetToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('reset_token');
  });

  const [payToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('pay_token');
  });
  const [sslStatus] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('ssl_status');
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
    if (!isAuthenticated || !authToken || resetToken) return;
    let active = true;
    authApi
      .me()
      .then((me) => {
        if (!active) return;
        setCurrentUserAccess(me.role, me.permissions);
      })
      .catch((err) => {
        if (!active) return;
        if (err && typeof err === 'object' && 'status' in err && (err as { status?: number }).status === 401) {
          signOut();
        }
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, authToken, resetToken, setCurrentUserAccess, signOut]);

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

  if (payToken) {
    return (
      <>
        <PublicCheckoutPage token={payToken} sslStatus={sslStatus} />
        <Toaster />
      </>
    );
  }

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
    const requiredPerm = SECTION_PERMISSION_MAP[activeSection];
    if (
      requiredPerm &&
      currentUser.role &&
      !hasClientPermission(currentUser.role, currentUser.permissions, requiredPerm)
    ) {
      return (
        <div className="p-8 max-w-lg mx-auto my-12 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Access Restricted
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Your current role ({currentUser.role}) does not include permission to open this module. Contact your workspace administrator to update your access specification.
          </p>
          <div className="pt-2">
            <Button size="sm" variant="outline" onClick={() => setActiveSection('settings')}>
              Go to Account Settings
            </Button>
          </div>
        </div>
      );
    }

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
      <Toaster />
    </>
  );
}

export default function App() {
  const theme = useAppStore((state) => state.theme);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <DatabaseConnectionGate>
          <MainRouter />
        </DatabaseConnectionGate>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
