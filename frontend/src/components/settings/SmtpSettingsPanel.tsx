import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Send,
  Trash2,
} from 'lucide-react';
import {
  useSmtpConfigQuery,
  useTestSmtpConfigMutation,
  useUpdateSmtpConfigMutation,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { QueryErrorBanner, TableSkeleton } from '@/components/ui/query-state';
import { StatusIndicator } from '@/components/ui/status-indicator';
import { Switch } from '@/components/ui/switch';
import { formatRelativeTime } from '@/lib/utils';

interface SmtpPreset {
  id: string;
  label: string;
  host: string;
  port: number;
  secure: boolean;
}

const SMTP_PRESETS: SmtpPreset[] = [
  { id: 'gmail', label: 'Gmail', host: 'smtp.gmail.com', port: 587, secure: false },
  { id: 'hostinger', label: 'Hostinger', host: 'smtp.hostinger.com', port: 465, secure: true },
  { id: 'zoho', label: 'Zoho Mail', host: 'smtp.zoho.com', port: 465, secure: true },
  { id: 'outlook', label: 'Outlook / 365', host: 'smtp.office365.com', port: 587, secure: false },
  { id: 'brevo', label: 'Brevo', host: 'smtp-relay.brevo.com', port: 587, secure: false },
  { id: 'custom', label: 'Custom', host: '', port: 587, secure: false },
];

export function SmtpSettingsPanel() {
  const { currentUser, pushToast } = useAppStore();
  const { data: smtp, isLoading, isError, error, refetch } = useSmtpConfigQuery();
  const updateSmtp = useUpdateSmtpConfigMutation();
  const testSmtp = useTestSmtpConfigMutation();

  const [enabled, setEnabled] = useState(false);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('587');
  const [secure, setSecure] = useState(false);
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [fromName, setFromName] = useState('RelayDesk');
  const [fromEmail, setFromEmail] = useState('');
  const [appPublicUrl, setAppPublicUrl] = useState('');

  const [testRecipient, setTestRecipient] = useState(currentUser.email || '');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const [testFeedback, setTestFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!smtp) return;
    setEnabled(smtp.enabled);
    setHost(smtp.host);
    setPort(String(smtp.port || 587));
    setSecure(smtp.secure);
    setUser(smtp.user);
    setFromName(smtp.fromName || 'RelayDesk');
    setFromEmail(smtp.fromEmail || '');
    setAppPublicUrl(smtp.appPublicUrl || '');
    setPassword('');
    setClearPassword(false);
  }, [smtp]);

  useEffect(() => {
    if (!testRecipient && currentUser.email) {
      setTestRecipient(currentUser.email);
    }
  }, [currentUser.email, testRecipient]);

  if (isLoading) {
    return <TableSkeleton rows={5} />;
  }

  if (isError) {
    return (
      <QueryErrorBanner
        title="Unable to load SMTP settings"
        error={error}
        onRetry={() => refetch()}
      />
    );
  }

  const parsedPort = Number(port) || 587;
  const hasSavedPassword = Boolean(smtp?.hasPassword) && !clearPassword;

  const applyPreset = (preset: SmtpPreset) => {
    setFeedback(null);
    if (preset.host) {
      setHost(preset.host);
    }
    setPort(String(preset.port));
    setSecure(preset.secure);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const updated = await updateSmtp.mutateAsync({
        enabled,
        host: host.trim(),
        port: parsedPort,
        secure,
        user: user.trim(),
        password: password.trim() ? password : undefined,
        clearPassword,
        fromName: fromName.trim() || 'RelayDesk',
        fromEmail: fromEmail.trim(),
        appPublicUrl: appPublicUrl.trim(),
      });
      setPassword('');
      setClearPassword(false);
      setFeedback({
        type: 'success',
        message: updated.enabled
          ? 'SMTP settings saved and active for password reset and system emails.'
          : 'SMTP settings saved (currently disabled).',
      });
      pushToast({ title: 'SMTP settings saved', variant: 'success' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save SMTP settings.',
      });
    }
  };

  const handleSendTest = async () => {
    setTestFeedback(null);
    const recipient = testRecipient.trim();
    if (!recipient) {
      setTestFeedback({ type: 'error', message: 'Enter a recipient email address to test.' });
      return;
    }
    try {
      const res = await testSmtp.mutateAsync({
        to: recipient,
        host: host.trim(),
        port: parsedPort,
        secure,
        user: user.trim(),
        password: password.trim() ? password : undefined,
        fromName: fromName.trim() || 'RelayDesk',
        fromEmail: fromEmail.trim(),
      });
      setTestFeedback({ type: 'success', message: res.message });
      pushToast({
        title: 'Test email sent',
        description: `Delivered to ${recipient}`,
        variant: 'success',
      });
    } catch (err) {
      setTestFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'SMTP test email failed.',
      });
      refetch();
    }
  };

  const statusTone =
    smtp?.source === 'panel'
      ? 'success'
      : smtp?.source === 'env'
      ? 'warning'
      : 'danger';
  const statusLabel =
    smtp?.source === 'panel'
      ? 'Active (Panel SMTP)'
      : smtp?.source === 'env'
      ? 'Using Server Fallback'
      : 'Not Configured';

  return (
    <div className="space-y-6">
      {/* Status Banner */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/70 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Mail className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Outbound SMTP Email Server
            </p>
            <StatusIndicator tone={statusTone} label={statusLabel} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Forgot Password reset links and system emails use this SMTP configuration. Passwords are encrypted server-side and never displayed again.
          </p>
        </div>
        {smtp?.lastTestedAt && (
          <div className="text-xs text-slate-500 dark:text-slate-400 text-right">
            <p className="font-medium text-slate-700 dark:text-slate-300">
              Last test:{' '}
              <span
                className={
                  smtp.lastTestStatus === 'success'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }
              >
                {smtp.lastTestStatus === 'success' ? 'Passed' : 'Failed'}
              </span>
            </p>
            <p className="tabular-nums">{formatRelativeTime(smtp.lastTestedAt)}</p>
          </div>
        )}
      </div>

      {/* Quick Presets */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Quick Provider Presets
        </p>
        <div className="flex flex-wrap gap-2">
          {SMTP_PRESETS.map((preset) => {
            const active =
              Boolean(preset.host) &&
              host.toLowerCase() === preset.host.toLowerCase() &&
              parsedPort === preset.port;
            return (
              <Button
                key={preset.id}
                type="button"
                variant={active ? 'default' : 'outline'}
                size="sm"
                onClick={() => applyPreset(preset)}
              >
                {preset.label}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Main Form */}
      <form onSubmit={handleSave} className="space-y-5 max-w-2xl">
        <div className="flex items-center justify-between py-3 px-4 rounded-lg border border-slate-200 dark:border-slate-800">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Enable Panel SMTP Delivery
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Send password reset URLs directly through the mail server configured below.
            </p>
          </div>
          <Switch checked={enabled} onCheckedChange={setEnabled} />
        </div>

        {feedback && (
          <div
            className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">SMTP Host</label>
            <Input
              placeholder="smtp.gmail.com"
              value={host}
              onChange={(e) => setHost(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">SMTP Port</label>
            <Input
              type="number"
              min={1}
              max={65535}
              className="font-mono tabular-nums"
              value={port}
              onChange={(e) => {
                const next = e.target.value;
                setPort(next);
                if (Number(next) === 465) setSecure(true);
                else if (Number(next) === 587) setSecure(false);
              }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between py-2 border-y border-slate-100 dark:border-slate-800">
          <div>
            <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
              Use SSL/TLS Direct Connection (Port 465)
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Turn off for port 587 — STARTTLS encryption upgrades automatically when supported.
            </p>
          </div>
          <Switch checked={secure} onCheckedChange={setSecure} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">SMTP Username / Email</label>
            <Input
              placeholder="you@yourdomain.com"
              autoComplete="off"
              value={user}
              onChange={(e) => setUser(e.target.value)}
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium">SMTP Password / App Password</label>
              {hasSavedPassword && (
                <button
                  type="button"
                  onClick={() => {
                    setClearPassword(true);
                    setPassword('');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:underline dark:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear saved
                </button>
              )}
            </div>
            <div className="relative">
              <Input
                type={showPassword ? 'text' : 'password'}
                className="pr-10"
                autoComplete="new-password"
                placeholder={
                  hasSavedPassword
                    ? `${smtp?.maskedPassword || '••••'} (Saved — leave blank to keep)`
                    : 'Enter SMTP or App Password'
                }
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (clearPassword && e.target.value) {
                    setClearPassword(false);
                  }
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {clearPassword && (
              <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                Saved password will be removed when you click Save.
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Sender Display Name</label>
            <Input
              placeholder="RelayDesk"
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Sender From Email <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <Input
              type="email"
              placeholder="Defaults to SMTP username"
              value={fromEmail}
              onChange={(e) => setFromEmail(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">
            Public App URL for Reset Links{' '}
            <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <Input
            type="url"
            placeholder="https://app.yourdomain.com (defaults to current site URL)"
            value={appPublicUrl}
            onChange={(e) => setAppPublicUrl(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button type="submit" size="sm" disabled={updateSmtp.isPending}>
            {updateSmtp.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {updateSmtp.isPending ? 'Saving...' : 'Save SMTP Settings'}
          </Button>
          {smtp?.updatedAt && (
            <span className="text-xs text-slate-400">
              Updated {formatRelativeTime(smtp.updatedAt)}
            </span>
          )}
        </div>
      </form>

      {/* Live Test Email */}
      <div className="pt-6 border-t border-slate-100 dark:border-slate-800 max-w-2xl space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Verify Connection with a Test Email
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Sends a live verification email using the fields above (or your saved password if left blank).
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <Input
            type="email"
            placeholder="recipient@example.com"
            value={testRecipient}
            onChange={(e) => setTestRecipient(e.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={testSmtp.isPending}
            onClick={handleSendTest}
          >
            {testSmtp.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            <span>{testSmtp.isPending ? 'Sending...' : 'Send Test Email'}</span>
          </Button>
        </div>
        {testFeedback && (
          <div
            className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
              testFeedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300'
            }`}
          >
            {testFeedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{testFeedback.message}</span>
          </div>
        )}
        {!testFeedback && smtp?.lastTestStatus === 'error' && smtp.lastTestError && (
          <p className="text-xs text-red-600 dark:text-red-400">
            Last test error: {smtp.lastTestError}
          </p>
        )}
      </div>
    </div>
  );
}
