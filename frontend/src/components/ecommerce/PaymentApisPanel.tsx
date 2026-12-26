import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import {
  useCreatePaymentApiMutation,
  useDeletePaymentApiMutation,
  useSyncEcommercePaymentsMutation,
  useUpdatePaymentApiMutation,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import type {
  EcommercePaymentProvider,
  EcommercePublicConfig,
  EcommercePublicPaymentApiEntry,
} from '@/types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { formatRelativeTime } from '@/lib/utils';

interface ProviderMeta {
  id: EcommercePaymentProvider;
  label: string;
  defaultEntryLabel: string;
  urlPlaceholder: string;
  keyLabel: string;
  keyPlaceholder: string;
  secretLabel: string;
  secretPlaceholder: string;
  icon: typeof CreditCard;
  accentClass: string;
}

const PROVIDER_META: Record<EcommercePaymentProvider, ProviderMeta> = {
  ssl: {
    id: 'ssl',
    label: 'SSL (SSLCommerz)',
    defaultEntryLabel: 'SSLCommerz API',
    urlPlaceholder: 'https://sandbox.sslcommerz.com or https://securepay.sslcommerz.com',
    keyLabel: 'Store ID / API Key',
    keyPlaceholder: 'Enter SSLCommerz Store ID',
    secretLabel: 'Store Password / Secret',
    secretPlaceholder: 'Enter SSLCommerz Store Password',
    icon: ShieldCheck,
    accentClass: 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400',
  },
  bkash: {
    id: 'bkash',
    label: 'bKash',
    defaultEntryLabel: 'bKash Merchant API',
    urlPlaceholder: 'https://yourstore.com/api/payments/bkash',
    keyLabel: 'App Key / Bearer Token (Optional)',
    keyPlaceholder: 'Enter bKash App Key or Bearer token',
    secretLabel: 'App Secret (Optional)',
    secretPlaceholder: 'Enter bKash App Secret',
    icon: Smartphone,
    accentClass: 'bg-pink-50 text-pink-600 dark:bg-pink-950/40 dark:text-pink-400',
  },
  nagad: {
    id: 'nagad',
    label: 'Nagad',
    defaultEntryLabel: 'Nagad Merchant API',
    urlPlaceholder: 'https://yourstore.com/api/payments/nagad',
    keyLabel: 'Merchant API Key / Token (Optional)',
    keyPlaceholder: 'Enter Nagad API key or token',
    secretLabel: 'Private / Secret Key (Optional)',
    secretPlaceholder: 'Enter Nagad secret key',
    icon: Smartphone,
    accentClass: 'bg-orange-50 text-orange-600 dark:bg-orange-950/40 dark:text-orange-400',
  },
  bank: {
    id: 'bank',
    label: 'Bank',
    defaultEntryLabel: 'Bank Transfer API',
    urlPlaceholder: 'https://yourstore.com/api/payments/bank',
    keyLabel: 'API Key / Bearer Token (Optional)',
    keyPlaceholder: 'Enter Bank API key or token',
    secretLabel: 'Client Secret (Optional)',
    secretPlaceholder: 'Enter Bank client secret',
    icon: Landmark,
    accentClass: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400',
  },
};

const PROVIDER_LIST: ProviderMeta[] = [
  PROVIDER_META.ssl,
  PROVIDER_META.bkash,
  PROVIDER_META.nagad,
  PROVIDER_META.bank,
];

interface PaymentApisPanelProps {
  config?: EcommercePublicConfig;
}

export function PaymentApisPanel({ config }: PaymentApisPanelProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const createApi = useCreatePaymentApiMutation();
  const updateApi = useUpdatePaymentApiMutation();
  const deleteApi = useDeletePaymentApiMutation();
  const syncPayments = useSyncEcommercePaymentsMutation();

  const paymentApis = config?.paymentApis ?? [];
  const enabledCount = paymentApis.filter((a) => a.enabled).length;

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<EcommercePublicPaymentApiEntry | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<EcommercePublicPaymentApiEntry | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [verifyEntry, setVerifyEntry] = useState<EcommercePublicPaymentApiEntry | null>(null);
  const [verifyTranId, setVerifyTranId] = useState('');
  const [verifyError, setVerifyError] = useState('');

  const [provider, setProvider] = useState<EcommercePaymentProvider>('ssl');
  const [label, setLabel] = useState(PROVIDER_META.ssl.defaultEntryLabel);
  const [apiUrl, setApiUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [clearApiSecret, setClearApiSecret] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [formError, setFormError] = useState('');

  const meta = PROVIDER_META[provider];

  const openAddModal = (initialProvider: EcommercePaymentProvider = 'ssl') => {
    setEditingEntry(null);
    setProvider(initialProvider);
    setLabel(PROVIDER_META[initialProvider].defaultEntryLabel);
    setApiUrl('');
    setApiKey('');
    setApiSecret('');
    setClearApiKey(false);
    setClearApiSecret(false);
    setEnabled(true);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (entry: EcommercePublicPaymentApiEntry) => {
    setEditingEntry(entry);
    setProvider(entry.provider);
    setLabel(entry.label || PROVIDER_META[entry.provider].defaultEntryLabel);
    setApiUrl(entry.apiUrl);
    setApiKey('');
    setApiSecret('');
    setClearApiKey(false);
    setClearApiSecret(false);
    setEnabled(entry.enabled);
    setFormError('');
    setModalOpen(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const cleanUrl = apiUrl.trim();
    const cleanLabel = label.trim() || meta.defaultEntryLabel;
    if (!cleanUrl) {
      setFormError('Payment API URL is required.');
      return;
    }
    if (!/^https?:\/\//i.test(cleanUrl)) {
      setFormError('API URL must start with https:// or http://');
      return;
    }

    try {
      if (editingEntry) {
        await updateApi.mutateAsync({
          id: editingEntry.id,
          provider,
          label: cleanLabel,
          apiUrl: cleanUrl,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          ...(apiSecret.trim() ? { apiSecret: apiSecret.trim() } : {}),
          ...(clearApiKey ? { clearApiKey: true } : {}),
          ...(clearApiSecret ? { clearApiSecret: true } : {}),
          enabled,
        });
        pushToast({
          title: `${cleanLabel} updated`,
          variant: 'success',
        });
      } else {
        await createApi.mutateAsync({
          provider,
          label: cleanLabel,
          apiUrl: cleanUrl,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          ...(apiSecret.trim() ? { apiSecret: apiSecret.trim() } : {}),
          enabled,
        });
        pushToast({
          title: `${meta.label} API added`,
          description: `${cleanLabel} is saved and ready to sync.`,
          variant: 'success',
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save payment API.');
    }
  };

  const handleToggleEnabled = async (entry: EcommercePublicPaymentApiEntry, next: boolean) => {
    try {
      await updateApi.mutateAsync({ id: entry.id, enabled: next });
      pushToast({
        title: `${entry.label} ${next ? 'enabled' : 'disabled'}`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to update API status',
        variant: 'error',
      });
    }
  };

  const handleSyncSingle = async (entry: EcommercePublicPaymentApiEntry) => {
    setSyncingId(entry.id);
    try {
      const res = await syncPayments.mutateAsync(entry.id);
      pushToast({
        title: res.verifiedConnection && res.fetched === 0 ? `${entry.label} connected` : `${entry.label} synced`,
        description: res.message || `${res.created} new, ${res.updated} updated payments.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : `${entry.label} sync failed`,
        variant: 'error',
      });
    } finally {
      setSyncingId(null);
    }
  };

  const handleVerifyTranId = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyEntry) return;
    const cleanTran = verifyTranId.trim();
    if (!cleanTran) {
      setVerifyError('Enter a Transaction ID (tran_id) from SSLCommerz.');
      return;
    }
    setVerifyError('');
    setSyncingId(verifyEntry.id);
    try {
      const res = await syncPayments.mutateAsync({
        apiId: verifyEntry.id,
        tranId: cleanTran,
      });
      pushToast({
        title: res.fetched > 0 ? 'Transaction verified & saved' : 'Lookup complete',
        description: res.message || `${res.created} new, ${res.updated} updated payments.`,
        variant: 'success',
      });
      setVerifyEntry(null);
      setVerifyTranId('');
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to verify transaction.');
    } finally {
      setSyncingId(null);
    }
  };

  const handleSyncAll = async () => {
    setSyncingId('__all__');
    try {
      const res = await syncPayments.mutateAsync(undefined);
      pushToast({
        title: 'Payment APIs synced',
        description: res.message || `${res.created} new, ${res.updated} updated across enabled gateways.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Payment API sync failed',
        variant: 'error',
      });
    } finally {
      setSyncingId(null);
    }
  };

  const isSaving = createApi.isPending || updateApi.isPending;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
            <CreditCard className="h-4 w-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Payment API Configuration
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Add multiple payment history endpoints for SSL (SSLCommerz), bKash, Nagad, and Bank to sync and verify customer payments.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(enabledCount > 0 || Boolean(config?.paymentApiUrl)) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSyncAll}
              disabled={syncPayments.isPending}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncingId === '__all__' ? 'animate-spin' : ''}`}
              />
              Sync All{enabledCount > 0 ? ` (${enabledCount})` : ''}
            </Button>
          )}
          <Button type="button" size="sm" onClick={() => openAddModal('ssl')}>
            <Plus className="h-3.5 w-3.5" />
            Add Payment API
          </Button>
        </div>
      </div>

      {/* Quick Add Gateway Chips */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Quick add:
        </span>
        {PROVIDER_LIST.map((p) => {
          const Icon = p.icon;
          const count = paymentApis.filter((a) => a.provider === p.id).length;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => openAddModal(p.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:text-blue-300 cursor-pointer transition-colors"
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{p.label}</span>
              {count > 0 && (
                <span className="text-[10px] font-mono tabular-nums text-slate-400">
                  ({count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {config?.lastPaymentSyncStatus && (
        <div className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          {config.lastPaymentSyncStatus.toLowerCase().includes('fail') ? (
            <AlertCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          )}
          <span>{config.lastPaymentSyncStatus}</span>
        </div>
      )}

      {/* Configured Payment API List */}
      {paymentApis.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center dark:border-slate-700 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
            No payment APIs added yet
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Click &ldquo;Add Payment API&rdquo; or pick SSL, bKash, Nagad, or Bank above to connect your endpoints.
          </p>
          {config?.paymentApiUrl && (
            <p className="mt-2 text-[11px] font-mono text-slate-500 break-all">
              Legacy endpoint active: {config.paymentApiUrl}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {paymentApis.map((entry) => {
            const pMeta = PROVIDER_META[entry.provider] ?? PROVIDER_META.bank;
            const Icon = pMeta.icon;
            const syncFailed = entry.lastSyncStatus?.toLowerCase().includes('fail');
            return (
              <div
                key={entry.id}
                className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${pMeta.accentClass}`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {entry.label}
                      </p>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {pMeta.label}
                      </span>
                      {!entry.enabled && (
                        <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                          · Disabled
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                      {entry.apiUrl}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        Key:{' '}
                        <span className="font-mono">
                          {entry.hasApiKey ? entry.maskedApiKey : 'None'}
                        </span>
                      </span>
                      {entry.hasApiSecret && (
                        <span>
                          Secret: <span className="font-mono">{entry.maskedApiSecret}</span>
                        </span>
                      )}
                      {entry.lastSyncedAt && (
                        <span className={syncFailed ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}>
                          {entry.lastSyncStatus} ({formatRelativeTime(entry.lastSyncedAt)})
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <Switch
                    checked={entry.enabled}
                    onCheckedChange={(checked) => handleToggleEnabled(entry, checked)}
                  />
                  {entry.provider === 'ssl' && entry.apiUrl.toLowerCase().includes('sslcommerz.com') && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!entry.enabled || syncPayments.isPending}
                      onClick={() => {
                        setVerifyEntry(entry);
                        setVerifyTranId('');
                        setVerifyError('');
                      }}
                    >
                      Verify Tran ID
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleSyncSingle(entry)}
                    disabled={!entry.enabled || syncPayments.isPending}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${syncingId === entry.id ? 'animate-spin' : ''}`}
                    />
                    Sync
                  </Button>
                  <button
                    type="button"
                    onClick={() => openEditModal(entry)}
                    aria-label={`Edit ${entry.label}`}
                    className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingEntry(entry)}
                    aria-label={`Remove ${entry.label}`}
                    className="p-1.5 rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        All Payment API keys and secrets are encrypted on the server and never exposed back to the browser.
      </p>

      {/* Add / Edit Payment API Dialog */}
      <Dialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingEntry ? `Edit ${editingEntry.label}` : 'Add Payment API'}
        description="Connect a JSON payment history endpoint for SSL (SSLCommerz), bKash, Nagad, or Bank."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveEntry} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Payment Gateway *
              </label>
              <Select
                value={provider}
                onChange={(e) => {
                  const next = e.target.value as EcommercePaymentProvider;
                  const prevDefault = PROVIDER_META[provider].defaultEntryLabel;
                  setProvider(next);
                  if (!editingEntry && (!label.trim() || label === prevDefault)) {
                    setLabel(PROVIDER_META[next].defaultEntryLabel);
                  }
                }}
              >
                {PROVIDER_LIST.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Display Label *
              </label>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={meta.defaultEntryLabel}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Payment API URL *
            </label>
            <Input
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder={meta.urlPlaceholder}
            />
            {provider === 'ssl' ? (
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                You can enter{' '}
                <code className="font-mono text-[10px]">https://sandbox.sslcommerz.com</code> or{' '}
                <code className="font-mono text-[10px]">https://securepay.sslcommerz.com</code>{' '}
                directly with your Store ID &amp; Store Password, or a custom JSON payment history URL from your store backend.
              </p>
            ) : (
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Endpoint must return JSON (<code className="font-mono text-[10px]">application/json</code>), not an HTML web or login page.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {meta.keyLabel}
              </label>
              <Input
                type="password"
                value={apiKey}
                disabled={clearApiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  editingEntry?.hasApiKey
                    ? `Saved (${editingEntry.maskedApiKey})`
                    : meta.keyPlaceholder
                }
              />
              {editingEntry?.hasApiKey && (
                <Checkbox
                  label="Clear saved key"
                  checked={clearApiKey}
                  onCheckedChange={(v) => {
                    setClearApiKey(v);
                    if (v) setApiKey('');
                  }}
                />
              )}
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {meta.secretLabel}
              </label>
              <Input
                type="password"
                value={apiSecret}
                disabled={clearApiSecret}
                onChange={(e) => setApiSecret(e.target.value)}
                placeholder={
                  editingEntry?.hasApiSecret
                    ? `Saved (${editingEntry.maskedApiSecret})`
                    : meta.secretPlaceholder
                }
              />
              {editingEntry?.hasApiSecret && (
                <Checkbox
                  label="Clear saved secret"
                  checked={clearApiSecret}
                  onCheckedChange={(v) => {
                    setClearApiSecret(v);
                    if (v) setApiSecret('');
                  }}
                />
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 py-2 border-y border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                Enable for Sync
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Include this endpoint when clicking &ldquo;Sync All&rdquo;
              </p>
            </div>
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving
                ? 'Saving...'
                : editingEntry
                ? 'Update Payment API'
                : 'Add Payment API'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Verify SSLCommerz Transaction ID */}
      <Dialog
        open={Boolean(verifyEntry)}
        onClose={() => setVerifyEntry(null)}
        title={`Verify Transaction · ${verifyEntry?.label ?? 'SSLCommerz'}`}
        description="Enter an SSLCommerz Transaction ID (tran_id) to validate and save the payment into Payment History."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleVerifyTranId} className="space-y-4">
          {verifyError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
              {verifyError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Transaction ID (tran_id) *
            </label>
            <Input
              value={verifyTranId}
              onChange={(e) => setVerifyTranId(e.target.value)}
              placeholder="e.g. REF123456789"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setVerifyEntry(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={syncPayments.isPending}>
              {syncPayments.isPending ? 'Verifying...' : 'Verify & Import'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingEntry)}
        onClose={() => setDeletingEntry(null)}
        destructive
        confirmLabel="Remove API"
        title={`Remove "${deletingEntry?.label ?? ''}"?`}
        description="This removes the endpoint configuration. Previously synced payment records stay safely in Payment History."
        onConfirm={async () => {
          if (!deletingEntry) return;
          try {
            await deleteApi.mutateAsync(deletingEntry.id);
            pushToast({
              title: `${deletingEntry.label} removed`,
              variant: 'success',
            });
            setDeletingEntry(null);
          } catch (err) {
            pushToast({
              title: err instanceof Error ? err.message : 'Unable to remove payment API',
              variant: 'error',
            });
            setDeletingEntry(null);
          }
        }}
      />
    </div>
  );
}
