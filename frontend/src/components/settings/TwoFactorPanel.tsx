import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { authApi } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { formatRelativeTime } from '@/lib/utils';

interface SetupData {
  qrCodeDataUrl: string;
  manualEntryKey: string;
  issuer: string;
  accountName: string;
  periodSeconds: number;
  digits: number;
}

function getApiErrorMessage(err: unknown, fallback: string): string {
  const anyErr = err as { response?: { data?: { message?: string } }; message?: string };
  return anyErr?.response?.data?.message || anyErr?.message || fallback;
}

export function TwoFactorPanel() {
  const pushToast = useAppStore((s) => s.pushToast);

  const [loadingStatus, setLoadingStatus] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [verifiedAt, setVerifiedAt] = useState<string | null>(null);

  const [setupData, setSetupData] = useState<SetupData | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const [confirmCode, setConfirmCode] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [verifyCode, setVerifyCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifySuccess, setVerifySuccess] = useState<string | null>(null);

  const [disableOpen, setDisableOpen] = useState(false);
  const [disableCode, setDisableCode] = useState('');
  const [disabling, setDisabling] = useState(false);
  const [disableError, setDisableError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    authApi
      .getTwoFactorStatus()
      .then((status) => {
        if (!active) return;
        setEnabled(Boolean(status.enabled));
        setVerifiedAt(status.verifiedAt);
      })
      .catch(() => {
        if (!active) return;
        setEnabled(false);
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleStartSetup = async () => {
    setSettingUp(true);
    setConfirmError(null);
    setConfirmCode('');
    setVerifyError(null);
    setVerifySuccess(null);
    try {
      const data = await authApi.setupTwoFactor();
      setSetupData(data);
    } catch (err) {
      pushToast({
        title: 'Could not generate QR code',
        description: getApiErrorMessage(err, 'Please try again.'),
        variant: 'error',
      });
    } finally {
      setSettingUp(false);
    }
  };

  const handleCancelSetup = async () => {
    setSetupData(null);
    setConfirmCode('');
    setConfirmError(null);
    try {
      await authApi.cancelTwoFactorSetup();
    } catch {
      // ignore cancel cleanup failure
    }
  };

  const handleToggle = (nextChecked: boolean) => {
    if (nextChecked) {
      if (!enabled) {
        void handleStartSetup();
      }
      return;
    }
    if (setupData && !enabled) {
      void handleCancelSetup();
      return;
    }
    if (enabled) {
      setDisableCode('');
      setDisableError(null);
      setDisableOpen(true);
    }
  };

  const handleCopyManualKey = async () => {
    if (!setupData?.manualEntryKey) return;
    try {
      await navigator.clipboard.writeText(setupData.manualEntryKey.replace(/\s+/g, ''));
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      pushToast({ title: 'Could not copy key', variant: 'error' });
    }
  };

  const handleConfirmSetup = async () => {
    const cleanCode = confirmCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setConfirmError('Enter the 6-digit code from Google Authenticator.');
      return;
    }
    setConfirming(true);
    setConfirmError(null);
    try {
      const res = await authApi.confirmTwoFactor(cleanCode);
      setEnabled(Boolean(res.enabled));
      setVerifiedAt(res.verifiedAt);
      setSetupData(null);
      setConfirmCode('');
      setVerifySuccess('Authenticator app connected and verified.');
      pushToast({
        title: '2FA enabled successfully',
        description: 'Your Google Authenticator code is verified.',
        variant: 'success',
      });
    } catch (err) {
      setConfirmError(getApiErrorMessage(err, 'Invalid 6-digit code. Please try again.'));
    } finally {
      setConfirming(false);
    }
  };

  const handleVerifyCurrent = async () => {
    const cleanCode = verifyCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setVerifyError('Enter a 6-digit code from your authenticator app.');
      setVerifySuccess(null);
      return;
    }
    setVerifying(true);
    setVerifyError(null);
    setVerifySuccess(null);
    try {
      const res = await authApi.verifyCurrentTwoFactor(cleanCode);
      setVerifiedAt(res.verifiedAt);
      setVerifyCode('');
      setVerifySuccess('Code verified successfully.');
      pushToast({
        title: '2FA code verified',
        description: 'Your authenticator app is properly synced.',
        variant: 'success',
      });
    } catch (err) {
      setVerifyError(getApiErrorMessage(err, 'Invalid 6-digit code.'));
    } finally {
      setVerifying(false);
    }
  };

  const handleDisable = async () => {
    const cleanCode = disableCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setDisableError('Enter the current 6-digit code from your authenticator app.');
      return;
    }
    setDisabling(true);
    setDisableError(null);
    try {
      await authApi.disableTwoFactor(cleanCode);
      setEnabled(false);
      setVerifiedAt(null);
      setSetupData(null);
      setVerifySuccess(null);
      setVerifyError(null);
      setDisableOpen(false);
      setDisableCode('');
      pushToast({
        title: 'Two-factor authentication disabled',
        variant: 'success',
      });
    } catch (err) {
      setDisableError(getApiErrorMessage(err, 'Invalid 6-digit code.'));
    } finally {
      setDisabling(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-4 pb-6 border-b border-slate-100 dark:border-slate-800">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2 flex-wrap">
            <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Two-Factor Authentication (TOTP)</span>
            {!loadingStatus && (
              <span
                className={`text-[11px] font-medium ${
                  enabled
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                · {enabled ? 'Active' : 'Not configured'}
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Protect your account by scanning a QR code with Google Authenticator and verifying a 6-digit code.
          </p>
        </div>
        <Switch
          checked={enabled || Boolean(setupData)}
          disabled={loadingStatus || settingUp}
          onCheckedChange={handleToggle}
        />
      </div>

      {loadingStatus && (
        <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Checking 2FA status...
        </div>
      )}

      {!loadingStatus && !enabled && !setupData && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/70 dark:bg-slate-950">
          <div className="text-xs space-y-1">
            <p className="font-medium text-slate-900 dark:text-slate-100">
              Set up Google Authenticator
            </p>
            <p className="text-slate-500">
              Generate a QR code, scan it in Google Authenticator, then enter the 6-digit code to activate.
            </p>
          </div>
          <Button
            size="sm"
            onClick={handleStartSetup}
            disabled={settingUp}
            className="shrink-0"
          >
            {settingUp ? (
              <>
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <QrCode className="h-3.5 w-3.5 mr-1.5" />
                Generate QR Code
              </>
            )}
          </Button>
        </div>
      )}

      {!loadingStatus && setupData && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-slate-50/80 dark:bg-slate-950 p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {enabled ? 'Re-pair Authenticator App' : 'Scan QR Code with Google Authenticator'}
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Open Google Authenticator (or Authy / 1Password), tap <strong>+</strong> →{' '}
                <strong>Scan a QR code</strong>, then enter the 6-digit code shown.
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleStartSetup}
              disabled={settingUp}
              title="Generate a new QR code"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${settingUp ? 'animate-spin' : ''}`} />
            </Button>
          </div>

          <div className="flex flex-col sm:flex-row gap-5 items-start">
            <div className="rounded-xl bg-white p-3 border border-slate-200 shadow-xs shrink-0 mx-auto sm:mx-0">
              <img
                src={setupData.qrCodeDataUrl}
                alt="Two-factor authentication QR code"
                className="h-44 w-44 block"
              />
            </div>

            <div className="flex-1 w-full space-y-4">
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Or enter setup key manually
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 tracking-wider select-all break-all">
                    {setupData.manualEntryKey}
                  </code>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleCopyManualKey}
                    className="shrink-0"
                  >
                    {copiedKey ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Account: <span className="font-medium text-slate-700 dark:text-slate-300">{setupData.accountName}</span> · Time-based (30s)
                </p>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Enter the 6-digit code from your app to verify
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  <Input
                    className="w-36 h-9 font-mono text-sm text-center tracking-[0.25em] tabular-nums"
                    placeholder="123456"
                    inputMode="numeric"
                    maxLength={6}
                    value={confirmCode}
                    onChange={(e) => {
                      setConfirmCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (confirmError) setConfirmError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleConfirmSetup();
                      }
                    }}
                  />
                  <Button
                    size="sm"
                    onClick={handleConfirmSetup}
                    disabled={confirming || confirmCode.length !== 6}
                  >
                    {confirming ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                        Verifying...
                      </>
                    ) : (
                      'Verify & Enable'
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleCancelSetup}
                    disabled={confirming}
                  >
                    Cancel
                  </Button>
                </div>
                {confirmError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{confirmError}</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {!loadingStatus && enabled && !setupData && (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/70 dark:bg-slate-950">
            <div className="text-xs space-y-1">
              <p className="font-medium text-slate-900 dark:text-slate-100">
                Authenticator Verification
              </p>
              <p className="text-slate-500">
                Enter a 6-digit code from Google Authenticator to verify your connection
                {verifiedAt ? ` · Last verified ${formatRelativeTime(verifiedAt)}` : ''}:
              </p>
              {verifyError && (
                <p className="text-red-600 dark:text-red-400 pt-0.5">{verifyError}</p>
              )}
              {verifySuccess && (
                <p className="text-emerald-600 dark:text-emerald-400 pt-0.5">{verifySuccess}</p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Input
                className="w-28 h-8 font-mono text-xs text-center tracking-[0.2em] tabular-nums"
                placeholder="123456"
                inputMode="numeric"
                maxLength={6}
                value={verifyCode}
                onChange={(e) => {
                  setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (verifyError) setVerifyError(null);
                  if (verifySuccess) setVerifySuccess(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleVerifyCurrent();
                  }
                }}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={verifying || verifyCode.length !== 6}
                onClick={handleVerifyCurrent}
              >
                {verifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Verify'}
              </Button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="outline"
              onClick={handleStartSetup}
              disabled={settingUp}
            >
              <QrCode className="h-3.5 w-3.5 mr-1.5" />
              Re-scan / New QR Code
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
              onClick={() => {
                setDisableCode('');
                setDisableError(null);
                setDisableOpen(true);
              }}
            >
              <ShieldOff className="h-3.5 w-3.5 mr-1.5" />
              Disable 2FA
            </Button>
          </div>
        </div>
      )}

      <Dialog
        open={disableOpen}
        onClose={() => {
          if (!disabling) setDisableOpen(false);
        }}
        title="Disable Two-Factor Authentication"
        description="Enter the current 6-digit code from Google Authenticator to confirm turning off 2FA."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <Input
            className="font-mono text-center text-base tracking-[0.3em] tabular-nums"
            placeholder="123456"
            inputMode="numeric"
            maxLength={6}
            value={disableCode}
            onChange={(e) => {
              setDisableCode(e.target.value.replace(/\D/g, '').slice(0, 6));
              if (disableError) setDisableError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleDisable();
              }
            }}
          />
          {disableError && (
            <p className="text-xs text-red-600 dark:text-red-400">{disableError}</p>
          )}
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDisableOpen(false)}
              disabled={disabling}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleDisable}
              disabled={disabling || disableCode.length !== 6}
            >
              {disabling ? 'Disabling...' : 'Confirm Disable'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
