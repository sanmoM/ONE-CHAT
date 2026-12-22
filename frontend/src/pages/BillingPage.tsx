import { useState } from 'react';
import {
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  Plus,
  Printer,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  useAgentsQuery,
  useAiBundleQuery,
  useBillingAuditQuery,
  useBillingCheckoutMutation,
  useChannelsQuery,
  useCreateBillingInvoiceMutation,
  useDashboardQuery,
  useMarkBillingInvoicePaidMutation,
  useUpdatePaymentMethodMutation,
  useUpdateSubscriptionMutation,
} from '@/hooks/useQueries';
import { billingApi } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import {
  BillingCadence,
  formatBdt,
  getChannelEntitlements,
  getPlanDefinition,
  getPlanRank,
  PLAN_LIST,
  PlanId,
} from '@/lib/plans';
import { BillingInvoice, PaymentTransaction } from '@/types';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ColumnDef, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Drawer } from '@/components/ui/drawer';
import { Input, Select } from '@/components/ui/input';
import { QueryErrorBanner, TableSkeleton } from '@/components/ui/query-state';
import { EmptyState, StatusIndicator } from '@/components/ui/status-indicator';
import { Switch } from '@/components/ui/switch';
import { SegmentedControl, UnderlineTabs } from '@/components/ui/tabs';
import { cn, downloadCsv } from '@/lib/utils';

type CheckoutMethod = 'bkash' | 'nagad' | 'rocket' | 'card' | 'bank';

const CHECKOUT_METHODS: Array<{ id: CheckoutMethod; label: string; kind: 'mfs' | 'card' | 'bank' }> = [
  { id: 'bkash', label: 'bKash', kind: 'mfs' },
  { id: 'nagad', label: 'Nagad', kind: 'mfs' },
  { id: 'rocket', label: 'Rocket', kind: 'mfs' },
  { id: 'card', label: 'Card', kind: 'card' },
  { id: 'bank', label: 'Bank', kind: 'bank' },
];

export function BillingPage() {
  const { data, isLoading, isError, error, refetch } = useBillingAuditQuery();
  const { data: dashboard } = useDashboardQuery();
  const { data: agents = [] } = useAgentsQuery();
  const billingEntitlements = getChannelEntitlements(data?.subscription);
  const { data: channels = [] } = useChannelsQuery(billingEntitlements.packageActive);
  const { data: aiBundle } = useAiBundleQuery();
  const updateSubscription = useUpdateSubscriptionMutation();
  const checkoutMutation = useBillingCheckoutMutation();
  const createInvoiceMutation = useCreateBillingInvoiceMutation();
  const markInvoicePaidMutation = useMarkBillingInvoicePaidMutation();
  const updatePaymentMethod = useUpdatePaymentMethodMutation();
  const pushToast = useAppStore((s) => s.pushToast);
  const currentUser = useAppStore((s) => s.currentUser);
  const setActiveSection = useAppStore((s) => s.setActiveSection);

  const [tab, setTab] = useState<'overview' | 'invoices' | 'payments'>('overview');
  const [selectedInvoice, setSelectedInvoice] = useState<BillingInvoice | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [deactivateModalOpen, setDeactivateModalOpen] = useState(false);
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<string | null>(null);

  // Create Invoice modal state
  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);
  const [invPlanPreset, setInvPlanPreset] = useState<'Starter' | 'Growth' | 'Scale' | 'custom'>('Starter');
  const [invCadence, setInvCadence] = useState<BillingCadence>('monthly');
  const [invDescription, setInvDescription] = useState('');
  const [invAmount, setInvAmount] = useState('1000');
  const [invTax, setInvTax] = useState('0');
  const [invStatus, setInvStatus] = useState<'Paid' | 'Pending'>('Paid');
  const [invMethod, setInvMethod] = useState<CheckoutMethod>('bkash');
  const [invSenderNumber, setInvSenderNumber] = useState('');
  const [invTrxId, setInvTrxId] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invError, setInvError] = useState('');

  // Checkout modal state
  const [checkoutPlan, setCheckoutPlan] = useState<PlanId | null>(null);
  const [checkoutCadence, setCheckoutCadence] = useState<BillingCadence>('monthly');
  const [checkoutMethod, setCheckoutMethod] = useState<CheckoutMethod>('bkash');
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [checkoutCardBrand, setCheckoutCardBrand] = useState('Visa');
  const [checkoutCardLast4, setCheckoutCardLast4] = useState('');
  const [checkoutCardExpiry, setCheckoutCardExpiry] = useState('');
  const [billingEmail, setBillingEmail] = useState('');

  // Saved card modal state
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [cardBrand, setCardBrand] = useState('Visa');
  const [cardLast4, setCardLast4] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');

  if (isLoading) {
    return (
      <div className="p-5 lg:p-6 max-w-7xl mx-auto">
        <TableSkeleton rows={5} />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="p-5 lg:p-6 max-w-7xl mx-auto">
        <QueryErrorBanner
          title="Unable to load billing workspace"
          error={error}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  const { invoices, payments, subscription } = data;
  const activePlanDef = getPlanDefinition(subscription.planId);
  const activeSocialChannels = billingEntitlements.packageActive
    ? channels.filter((c) => c.status !== 'disconnected' && c.type !== 'webchat').length
    : 0;

  const usageMeters: Array<{
    label: string;
    used: number;
    limit: number | null;
    unlimitedLabel?: string;
  }> = [
    {
      label: 'Monthly Active Chats',
      used: dashboard?.totalConversations ?? 0,
      limit: billingEntitlements.packageActive ? activePlanDef.maxMonthlyChats : 0,
      unlimitedLabel: 'Unlimited',
    },
    {
      label: 'Agent Seats',
      used: agents.length,
      limit: billingEntitlements.packageActive ? activePlanDef.maxAgents : 0,
      unlimitedLabel: 'Unlimited',
    },
    {
      label: 'Social Channels',
      used: activeSocialChannels,
      limit: billingEntitlements.maxSocialChannels,
      unlimitedLabel: 'All channels',
    },
    {
      label: 'AI Support Credits',
      used: aiBundle?.usage.creditsUsed ?? 0,
      limit: aiBundle?.usage.creditsLimit ?? activePlanDef.aiCreditsLimit,
    },
  ];

  const openCheckout = (planId: PlanId, cadence: BillingCadence = subscription.cadence) => {
    setCheckoutPlan(planId);
    setCheckoutCadence(cadence);
    setCheckoutError('');
    setSenderNumber('');
    setTransactionId('');
    setCheckoutCardBrand(subscription.cardBrand || 'Visa');
    setCheckoutCardLast4(subscription.cardLast4 || '');
    setCheckoutCardExpiry(subscription.cardExpiry || '');
    setBillingEmail(currentUser.email || '');
  };

  const handleCheckoutSubmit = async () => {
    if (!checkoutPlan) return;
    setCheckoutError('');

    if (checkoutMethod === 'bkash' || checkoutMethod === 'nagad' || checkoutMethod === 'rocket') {
      const cleanPhone = senderNumber.replace(/\s+/g, '');
      if (!/^(?:\+?880|0)1[3-9]\d{8}$/.test(cleanPhone)) {
        setCheckoutError(`Enter a valid ${checkoutMethod.toUpperCase()} number (e.g. 01712345678).`);
        return;
      }
      if (transactionId.trim().length < 4) {
        setCheckoutError(`Enter the ${checkoutMethod.toUpperCase()} Transaction ID (TrxID).`);
        return;
      }
    } else if (checkoutMethod === 'bank') {
      if (transactionId.trim().length < 4) {
        setCheckoutError('Enter the Bank Transfer reference number.');
        return;
      }
    } else if (checkoutMethod === 'card') {
      if (checkoutCardLast4.length !== 4) {
        setCheckoutError('Enter the last 4 digits of your card.');
        return;
      }
      if (checkoutCardExpiry.trim().length < 4) {
        setCheckoutError('Enter card expiry date (MM/YYYY).');
        return;
      }
    }

    try {
      const result = await checkoutMutation.mutateAsync({
        planId: checkoutPlan,
        cadence: checkoutCadence,
        paymentMethod: checkoutMethod,
        senderNumber: senderNumber.trim() || undefined,
        transactionId: transactionId.trim() || undefined,
        cardBrand: checkoutMethod === 'card' ? checkoutCardBrand : undefined,
        cardLast4: checkoutMethod === 'card' ? checkoutCardLast4 : undefined,
        cardExpiry: checkoutMethod === 'card' ? checkoutCardExpiry.trim() : undefined,
        billingEmail: billingEmail.trim() || undefined,
      });

      const activatedPlan = getPlanDefinition(result.subscription.planId);
      setCheckoutPlan(null);
      setTab('invoices');
      setSelectedInvoice(result.invoice);
      pushToast({
        title: `${activatedPlan.name} Plan activated`,
        description: `Invoice ${result.invoice.id} created (${formatBdt(result.invoice.amount)}). Ready to download.`,
        variant: 'success',
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to complete checkout. Please check your details.';
      setCheckoutError(msg);
    }
  };

  const openCreateInvoiceModal = () => {
    const presetPlan = subscription.planId || 'Starter';
    const def = getPlanDefinition(presetPlan);
    const amount =
      subscription.cadence === 'annual' ? def.annualTotalPrice : def.monthlyPrice;
    setInvPlanPreset(presetPlan);
    setInvCadence(subscription.cadence);
    setInvDescription(`${def.name} Plan (${subscription.cadence})`);
    setInvAmount(String(amount));
    setInvTax('0');
    setInvStatus('Paid');
    setInvMethod('bkash');
    setInvSenderNumber('');
    setInvTrxId('');
    setInvEmail(currentUser.email || '');
    setInvError('');
    setCreateInvoiceOpen(true);
  };

  const applyInvoicePreset = (preset: 'Starter' | 'Growth' | 'Scale' | 'custom', cadence: BillingCadence) => {
    setInvPlanPreset(preset);
    setInvCadence(cadence);
    if (preset === 'custom') return;
    const def = getPlanDefinition(preset);
    setInvDescription(`${def.name} Plan (${cadence})`);
    setInvAmount(String(cadence === 'annual' ? def.annualTotalPrice : def.monthlyPrice));
  };

  const handleCreateInvoiceSubmit = async () => {
    setInvError('');
    const amt = Number(invAmount);
    const tax = Number(invTax || 0);
    if (!invDescription.trim() || invDescription.trim().length < 2) {
      setInvError('Enter an invoice description.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setInvError('Enter a valid amount greater than 0.');
      return;
    }
    if (!Number.isFinite(tax) || tax < 0) {
      setInvError('Tax must be 0 or greater.');
      return;
    }
    try {
      const res = await createInvoiceMutation.mutateAsync({
        planId: invPlanPreset === 'custom' ? undefined : invPlanPreset,
        cadence: invCadence,
        description: invDescription.trim(),
        amount: amt,
        tax,
        status: invStatus,
        paymentMethod: invMethod,
        senderNumber: invSenderNumber.trim() || undefined,
        transactionId: invTrxId.trim() || undefined,
        billingEmail: invEmail.trim() || undefined,
      });
      setCreateInvoiceOpen(false);
      setTab('invoices');
      setSelectedInvoice(res.invoice);
      pushToast({
        title: `Invoice ${res.invoice.id} created`,
        description:
          res.payment
            ? `Recorded in Payment History (${formatBdt(res.invoice.amount)}).`
            : `Saved as Pending (${formatBdt(res.invoice.amount)}).`,
        variant: 'success',
      });
    } catch (err) {
      setInvError(err instanceof Error ? err.message : 'Unable to create invoice.');
    }
  };

  const handleDownloadInvoice = async (invoiceId: string) => {
    setDownloadingInvoiceId(invoiceId);
    try {
      const blob = await billingApi.downloadInvoice(invoiceId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `invoice-${invoiceId.replace(/[^A-Za-z0-9_-]/g, '')}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      pushToast({
        title: `Downloaded ${invoiceId}`,
        description: 'Open the file to view or save as PDF.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Failed to download invoice',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setDownloadingInvoiceId(null);
    }
  };

  const handleMarkInvoicePaid = async (inv: BillingInvoice) => {
    try {
      const res = await markInvoicePaidMutation.mutateAsync({
        id: inv.id,
        paymentMethod: inv.paymentMethod || 'Manual Payment',
        transactionRef: inv.transactionRef,
      });
      setSelectedInvoice(res.invoice);
      pushToast({
        title: `Invoice ${inv.id} marked Paid`,
        description: `Payment ${res.payment.id} added to Payment History.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Could not update invoice',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'error',
      });
    }
  };

  const handlePrintInvoice = (inv: BillingInvoice) => {
    const win = document.createElement('iframe');
    win.style.position = 'fixed';
    win.style.right = '0';
    win.style.bottom = '0';
    win.style.width = '0';
    win.style.height = '0';
    win.style.border = '0';
    document.body.appendChild(win);

    const escapeHtml = (s: string) =>
      String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const rowsHtml = inv.lineItems
      .map(
        (li) =>
          `<tr><td style="padding:10px;border-bottom:1px solid #e2e8f0;">${escapeHtml(li.label)}</td><td style="padding:10px;border-bottom:1px solid #e2e8f0;text-align:center;">${li.qty}</td><td style="padding:10px;border-bottom:1px solid #e2e8f0;text-align:right;">${escapeHtml(formatBdt(li.qty * li.unitPrice))}</td></tr>`
      )
      .join('');

    const doc = win.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(`<!doctype html><html><head><title>Invoice ${escapeHtml(inv.id)}</title></head><body style="font-family:system-ui,-apple-system,sans-serif;padding:32px;color:#0f172a;max-width:680px;margin:auto;">
        <h2 style="margin:0 0 4px;">RelayDesk Subscription Invoice</h2>
        <p style="margin:0 0 24px;color:#64748b;font-size:13px;">Invoice #${escapeHtml(inv.id)} &middot; Issued ${escapeHtml(inv.date)}</p>
        <p style="font-size:13px;margin:4px 0;"><strong>Billed To:</strong> ${escapeHtml(inv.billingEmail || 'Workspace Admin')}</p>
        <p style="font-size:13px;margin:4px 0;"><strong>Payment Method:</strong> ${escapeHtml(inv.paymentMethod || `Card ending ${inv.paymentLast4}`)}</p>
        ${inv.transactionRef ? `<p style="font-size:13px;margin:4px 0;"><strong>Reference / TrxID:</strong> ${escapeHtml(inv.transactionRef)}</p>` : ''}
        <p style="font-size:13px;margin:4px 0 20px;"><strong>Status:</strong> ${escapeHtml(inv.status)}</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead><tr style="background:#f8fafc;"><th style="padding:10px;text-align:left;border-bottom:1px solid #cbd5e1;">Item</th><th style="padding:10px;text-align:center;border-bottom:1px solid #cbd5e1;">Qty</th><th style="padding:10px;text-align:right;border-bottom:1px solid #cbd5e1;">Amount</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div style="margin-top:20px;text-align:right;font-size:16px;font-weight:700;">Total Paid: ${escapeHtml(formatBdt(inv.amount))}</div>
      </body></html>`);
      doc.close();
      win.contentWindow?.focus();
      win.contentWindow?.print();
    }
    setTimeout(() => win.remove(), 2000);
  };

  const invoiceColumns: ColumnDef<BillingInvoice>[] = [
    {
      key: 'id',
      header: 'Invoice',
      render: (inv) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {inv.id}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{inv.description}</p>
        </div>
      ),
    },
    {
      key: 'method',
      header: 'Method',
      render: (inv) => (
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {inv.paymentMethod || (inv.paymentLast4 ? `•••• ${inv.paymentLast4}` : '—')}
        </span>
      ),
    },
    {
      key: 'date',
      header: 'Billing Date',
      render: (inv) => (
        <span className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">{inv.date}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (inv) => (
        <StatusIndicator
          tone={inv.status === 'Paid' ? 'success' : 'warning'}
          label={inv.status}
        />
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (inv) => (
        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
          {formatBdt(inv.amount)}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Receipt',
      align: 'right',
      render: (inv) => (
        <div className="inline-flex items-center gap-1">
          {inv.status === 'Pending' && (
            <Button
              variant="outline"
              size="sm"
              disabled={markInvoicePaidMutation.isPending}
              onClick={(e) => {
                e.stopPropagation();
                void handleMarkInvoicePaid(inv);
              }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Mark Paid
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={downloadingInvoiceId === inv.id}
            onClick={(e) => {
              e.stopPropagation();
              void handleDownloadInvoice(inv.id);
            }}
          >
            <Download className="h-3.5 w-3.5" />
            {downloadingInvoiceId === inv.id ? '...' : 'Download'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedInvoice(inv);
            }}
          >
            <FileText className="h-3.5 w-3.5" />
            Details
          </Button>
        </div>
      ),
    },
  ];

  const paymentColumns: ColumnDef<PaymentTransaction>[] = [
    {
      key: 'id',
      header: 'Transaction ID',
      render: (p) => (
        <div>
          <p className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
            {p.id}
          </p>
          {p.reference && (
            <p className="font-mono text-[11px] text-slate-400">Ref: {p.reference}</p>
          )}
        </div>
      ),
    },
    {
      key: 'invoice',
      header: 'Invoice',
      render: (p) => (
        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
          {p.invoiceId}
        </span>
      ),
    },
    {
      key: 'method',
      header: 'Payment Method',
      render: (p) => (
        <span className="text-xs text-slate-700 dark:text-slate-300">{p.method}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (p) => (
        <StatusIndicator
          tone={
            p.status === 'Succeeded' ? 'success' : p.status === 'Refunded' ? 'warning' : 'danger'
          }
          label={p.status}
        />
      ),
    },
    {
      key: 'date',
      header: 'Date',
      render: (p) => (
        <span className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">{p.date}</span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (p) => (
        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
          {formatBdt(p.amount)}
        </span>
      ),
    },
    {
      key: 'receipt',
      header: 'Invoice',
      align: 'right',
      render: (p) => (
        <Button
          variant="outline"
          size="sm"
          disabled={downloadingInvoiceId === p.invoiceId}
          onClick={(e) => {
            e.stopPropagation();
            void handleDownloadInvoice(p.invoiceId);
          }}
        >
          <Download className="h-3.5 w-3.5" />
          Download
        </Button>
      ),
    },
  ];

  const selectedPlanDef = checkoutPlan ? getPlanDefinition(checkoutPlan) : null;
  const checkoutTotal = selectedPlanDef
    ? checkoutCadence === 'annual'
      ? selectedPlanDef.annualTotalPrice
      : selectedPlanDef.monthlyPrice
    : 0;

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Subscription & Billing
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            All plans billed in BDT. Manage plan upgrades, bKash / Nagad / Rocket / Card checkout, invoices, and Scale Pro Widget access.
          </p>
        </div>
        <SegmentedControl
          value={subscription.cadence}
          onChange={(cadence) => {
            updateSubscription.mutate({ cadence });
            pushToast({ title: `Billing cadence switched to ${cadence}` });
          }}
          options={[
            { id: 'monthly', label: 'Monthly' },
            { id: 'annual', label: 'Annual (2 Months Free)' },
          ]}
        />
      </div>

      <UnderlineTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Subscription & Plans' },
          { id: 'invoices', label: `Invoices (${invoices.length})` },
          { id: 'payments', label: `Payment History (${payments.length})` },
        ]}
      />

      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Current Subscription & Usage */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between gap-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {billingEntitlements.packageActive
                        ? `Current Plan · ${activePlanDef.name} (${formatBdt(activePlanDef.monthlyPrice)}/mo)`
                        : 'No Active Package · All Channels Locked'}
                    </h3>
                    <StatusIndicator
                      tone={
                        subscription.status === 'Active'
                          ? 'success'
                          : subscription.status === 'Inactive'
                          ? 'danger'
                          : 'warning'
                      }
                      label={
                        subscription.status === 'Inactive'
                          ? 'Inactive'
                          : subscription.status
                      }
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <CalendarClock className="h-3.5 w-3.5" />
                    <span>
                      {subscription.status === 'Inactive'
                        ? 'Activate a package below to unlock messaging channels according to your plan.'
                        : subscription.autoRenew
                        ? `Renews automatically on ${subscription.renewsAt || 'next cycle'}`
                        : `Scheduled to pause on ${subscription.renewsAt || 'current cycle end'}`}
                    </span>
                  </p>
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    {billingEntitlements.widgetAccess ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        Website Live Chat Widget unlocked{' '}
                        <button
                          type="button"
                          onClick={() => setActiveSection('widget')}
                          className="underline ml-1 cursor-pointer"
                        >
                          Open Widget
                        </button>
                      </span>
                    ) : (
                      <span>
                        Website Live Chat Widget requires{' '}
                        <button
                          type="button"
                          onClick={() => openCheckout('Scale', subscription.cadence)}
                          className="font-semibold text-blue-600 dark:text-blue-400 underline cursor-pointer"
                        >
                          Scale Pro (5,000 BDT/mo)
                        </button>
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    size="sm"
                    onClick={() => openCheckout(subscription.planId, subscription.cadence)}
                  >
                    {billingEntitlements.packageActive ? 'Pay / Renew Now' : 'Activate Package'}
                  </Button>
                  {billingEntitlements.packageActive && (
                    <Switch
                      checked={subscription.autoRenew}
                      label="Auto-renew"
                      onCheckedChange={(autoRenew) => {
                        updateSubscription.mutate({
                          autoRenew,
                          status: autoRenew ? 'Active' : 'Canceling',
                        });
                        pushToast({
                          title: autoRenew ? 'Auto-renewal enabled' : 'Auto-renewal paused',
                        });
                      }}
                    />
                  )}
                  {subscription.status === 'Active' ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCancelModalOpen(true)}
                      >
                        Cancel Renewal
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDeactivateModalOpen(true)}
                      >
                        Deactivate Package
                      </Button>
                    </>
                  ) : subscription.status === 'Canceling' ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          updateSubscription.mutate({ status: 'Active', autoRenew: true });
                          pushToast({ title: 'Subscription renewal reactivated', variant: 'success' });
                        }}
                      >
                        Reactivate
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDeactivateModalOpen(true)}
                      >
                        Deactivate Now
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openCheckout(subscription.planId, subscription.cadence)}
                    >
                      Choose Plan
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                {usageMeters.map((m) => {
                  const pct =
                    m.limit === null
                      ? 12
                      : Math.min(100, Math.round((m.used / Math.max(1, m.limit)) * 100));
                  return (
                    <div key={m.label} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="text-slate-600 dark:text-slate-300 truncate">
                          {m.label}
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                          {m.limit === null ? '∞' : `${pct}%`}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={cn(
                            'h-full rounded-full',
                            m.limit === null
                              ? 'bg-emerald-500'
                              : pct >= 90
                              ? 'bg-amber-500'
                              : 'bg-blue-600'
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {m.limit === null
                          ? `${m.used.toLocaleString()} / ${m.unlimitedLabel || 'Unlimited'}`
                          : `${m.used.toLocaleString()} / ${m.limit.toLocaleString()}`}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Payment Method */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Default Payment Method
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Card profile on file (bKash, Nagad, Rocket & Bank supported at checkout)
                </p>
                <div className="mt-4 flex items-center gap-3 rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
                  <CreditCard className="h-5 w-5 text-slate-500 shrink-0" />
                  <div className="min-w-0">
                    {subscription.cardLast4 ? (
                      <>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 font-mono">
                          {subscription.cardBrand} •••• {subscription.cardLast4}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          Expires {subscription.cardExpiry} · Default
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          No saved card on file
                        </p>
                        <p className="text-xs text-slate-500">
                          Pay with bKash, Nagad, Rocket, Bank or save a card
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={() => setCardModalOpen(true)}>
                {subscription.cardLast4 ? 'Update Saved Card' : 'Add Payment Card'}
              </Button>
            </div>
          </div>

          {/* Available Plans (BDT) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {PLAN_LIST.map((plan) => {
              const isCurrent = subscription.planId === plan.id;
              const price =
                subscription.cadence === 'monthly' ? plan.monthlyPrice : plan.annualMonthlyPrice;
              const isUpgrade = getPlanRank(plan.id) > getPlanRank(subscription.planId);
              const isScale = plan.id === 'Scale';

              return (
                <div
                  key={plan.id}
                  className={cn(
                    'rounded-xl border p-5 flex flex-col justify-between gap-5 bg-white dark:bg-slate-900',
                    isCurrent
                      ? 'border-blue-600 ring-1 ring-blue-600/20'
                      : isScale
                      ? 'border-slate-300 dark:border-slate-700'
                      : 'border-slate-200 dark:border-slate-800'
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {plan.audience}
                      </p>
                      {isScale && (
                        <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                          Includes Widget
                        </span>
                      )}
                    </div>
                    <h4 className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
                      {plan.name}
                    </h4>
                    <div className="mt-3 flex items-baseline gap-1.5">
                      <span className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {price.toLocaleString('en-US')}
                      </span>
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        BDT
                      </span>
                      <span className="text-xs text-slate-500">/ month</span>
                    </div>
                    {subscription.cadence === 'annual' && (
                      <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                        Billed {formatBdt(plan.annualTotalPrice)} / year (save{' '}
                        {formatBdt(plan.monthlyPrice * 12 - plan.annualTotalPrice)})
                      </p>
                    )}

                    <ul className="mt-4 space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Button
                    variant={isCurrent ? 'outline' : 'default'}
                    onClick={() => openCheckout(plan.id, subscription.cadence)}
                  >
                    {isCurrent
                      ? `Renew ${plan.name}`
                      : isUpgrade
                      ? `Upgrade to ${plan.name}`
                      : `Switch to ${plan.name}`}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'invoices' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Invoices ({invoices.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Total paid:{' '}
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                  {formatBdt(
                    invoices
                      .filter((i) => i.status === 'Paid')
                      .reduce((sum, i) => sum + i.amount, 0)
                  )}
                </span>{' '}
                · Create invoices manually or automatically after subscribing.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => openCheckout(subscription.planId, subscription.cadence)}>
                Subscribe / Checkout
              </Button>
              <Button size="sm" onClick={openCreateInvoiceModal}>
                <Plus className="h-4 w-4" />
                Create Invoice
              </Button>
            </div>
          </div>

          <DataTable
            data={invoices}
            columns={invoiceColumns}
            rowKey={(inv) => inv.id}
            onRowClick={(inv) => setSelectedInvoice(inv)}
            emptyState={
              <EmptyState
                icon={FileText}
                title="No invoices yet"
                description="Complete a plan checkout or click Create Invoice to generate and download your first BDT invoice."
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button size="sm" onClick={openCreateInvoiceModal}>
                      <Plus className="h-4 w-4" />
                      Create Invoice
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openCheckout(subscription.planId, subscription.cadence)}
                    >
                      Subscribe & Generate Invoice
                    </Button>
                  </div>
                }
              />
            }
          />
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Payment History ({payments.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Total succeeded:{' '}
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                  {formatBdt(
                    payments
                      .filter((p) => p.status === 'Succeeded')
                      .reduce((sum, p) => sum + p.amount, 0)
                  )}
                </span>{' '}
                · Every paid subscription and invoice appears here with downloadable receipt.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {payments.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    downloadCsv(
                      'payment-history.csv',
                      payments.map((p) => ({
                        TransactionID: p.id,
                        InvoiceID: p.invoiceId,
                        Date: p.date,
                        Method: p.method,
                        Reference: p.reference || '',
                        Status: p.status,
                        AmountBDT: p.amount,
                      }))
                    );
                    pushToast({ title: 'Exported payment history CSV', variant: 'success' });
                  }}
                >
                  <Download className="h-4 w-4" />
                  Export CSV
                </Button>
              )}
              <Button size="sm" onClick={openCreateInvoiceModal}>
                <Plus className="h-4 w-4" />
                Record Payment / Invoice
              </Button>
            </div>
          </div>

          <DataTable
            data={payments}
            columns={paymentColumns}
            rowKey={(p) => p.id}
            onRowClick={(p) => {
              const match = invoices.find((i) => i.id === p.invoiceId);
              if (match) setSelectedInvoice(match);
            }}
            emptyState={
              <EmptyState
                icon={CreditCard}
                title="No payments recorded"
                description="Completed bKash, Nagad, Rocket, Card, and Bank payments will appear here automatically."
                action={
                  <Button size="sm" onClick={openCreateInvoiceModal}>
                    <Plus className="h-4 w-4" />
                    Record Payment / Invoice
                  </Button>
                }
              />
            }
          />
        </div>
      )}

      {/* Checkout Dialog */}
      <Dialog
        open={Boolean(checkoutPlan && selectedPlanDef)}
        onClose={() => setCheckoutPlan(null)}
        title={selectedPlanDef ? `Checkout · ${selectedPlanDef.name} Plan` : 'Plan Checkout'}
        description="Complete payment to activate your plan, update limits immediately, and generate a paid invoice."
        maxWidth="max-w-lg"
      >
        {selectedPlanDef && (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selectedPlanDef.name} Plan
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {checkoutCadence === 'annual' ? 'Annual billing (12 months)' : 'Monthly billing (30 days)'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatBdt(checkoutTotal)}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setCheckoutCadence((c) => (c === 'monthly' ? 'annual' : 'monthly'))
                  }
                  className="text-[11px] font-medium text-blue-600 dark:text-blue-400 underline cursor-pointer"
                >
                  Switch to {checkoutCadence === 'monthly' ? 'Annual' : 'Monthly'}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Select Payment Method
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {CHECKOUT_METHODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setCheckoutMethod(m.id);
                      setCheckoutError('');
                    }}
                    className={cn(
                      'flex flex-col items-center justify-center gap-1 rounded-lg border py-2 px-1 text-xs font-medium transition-colors cursor-pointer',
                      checkoutMethod === m.id
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-400'
                    )}
                  >
                    {m.kind === 'mfs' ? (
                      <Smartphone className="h-3.5 w-3.5" />
                    ) : m.kind === 'card' ? (
                      <CreditCard className="h-3.5 w-3.5" />
                    ) : (
                      <Building2 className="h-3.5 w-3.5" />
                    )}
                    <span>{m.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {(checkoutMethod === 'bkash' ||
              checkoutMethod === 'nagad' ||
              checkoutMethod === 'rocket') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {checkoutMethod.toUpperCase()} Number
                  </label>
                  <Input
                    placeholder="017XXXXXXXX"
                    value={senderNumber}
                    onChange={(e) => setSenderNumber(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Transaction ID (TrxID)
                  </label>
                  <Input
                    placeholder="e.g. BL74K2M9PX"
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                  />
                </div>
              </div>
            )}

            {checkoutMethod === 'bank' && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  Bank Transfer / Deposit Reference
                </label>
                <Input
                  placeholder="e.g. CITY-2026-88412"
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                />
              </div>
            )}

            {checkoutMethod === 'card' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Card Network</label>
                  <Select
                    value={checkoutCardBrand}
                    onChange={(e) => setCheckoutCardBrand(e.target.value)}
                  >
                    <option value="Visa">Visa</option>
                    <option value="Mastercard">Mastercard</option>
                    <option value="Amex">American Express</option>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Last 4 Digits</label>
                    <Input
                      maxLength={4}
                      placeholder="4242"
                      value={checkoutCardLast4}
                      onChange={(e) => setCheckoutCardLast4(e.target.value.replace(/\D/g, ''))}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Expiry (MM/YYYY)</label>
                    <Input
                      placeholder="08/2028"
                      value={checkoutCardExpiry}
                      onChange={(e) => setCheckoutCardExpiry(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">Billing Email (for invoice)</label>
              <Input
                type="email"
                placeholder="you@company.com"
                value={billingEmail}
                onChange={(e) => setBillingEmail(e.target.value)}
              />
            </div>

            {selectedPlanDef.id === 'Scale' && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                Activating Scale Pro immediately unlocks the Website Live Chat Widget.
              </p>
            )}

            {checkoutError && (
              <p className="text-xs text-red-600 dark:text-red-400">{checkoutError}</p>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button variant="outline" onClick={() => setCheckoutPlan(null)}>
                Cancel
              </Button>
              <Button
                disabled={checkoutMutation.isPending}
                onClick={() => void handleCheckoutSubmit()}
              >
                {checkoutMutation.isPending
                  ? 'Processing...'
                  : `Confirm & Pay ${formatBdt(checkoutTotal)}`}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* Invoice Details Drawer */}
      <Drawer
        open={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={selectedInvoice ? `Invoice ${selectedInvoice.id}` : 'Invoice Details'}
        description={selectedInvoice ? `Issued ${selectedInvoice.date}` : undefined}
      >
        {selectedInvoice && (
          <div className="space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <p className="text-xs text-slate-500">Billed To</p>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selectedInvoice.billingEmail || currentUser.email || 'Workspace Owner'}
                </p>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  {selectedInvoice.paymentMethod ||
                    `Card ending in •••• ${selectedInvoice.paymentLast4}`}
                </p>
                {selectedInvoice.transactionRef && (
                  <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                    Ref / TrxID: {selectedInvoice.transactionRef}
                  </p>
                )}
              </div>
              <StatusIndicator
                tone={selectedInvoice.status === 'Paid' ? 'success' : 'warning'}
                label={selectedInvoice.status}
              />
            </div>

            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Line Items
              </p>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {selectedInvoice.lineItems.map((li, idx) => (
                  <div key={idx} className="p-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-slate-100">{li.label}</p>
                      <p className="text-slate-500 tabular-nums">Qty {li.qty}</p>
                    </div>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatBdt(li.qty * li.unitPrice)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">
                  {formatBdt(selectedInvoice.subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>VAT / Tax</span>
                <span className="font-mono tabular-nums">{formatBdt(selectedInvoice.tax)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span>Total Paid</span>
                <span className="font-mono tabular-nums">
                  {formatBdt(selectedInvoice.amount)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
              <Button variant="outline" onClick={() => setSelectedInvoice(null)}>
                Close
              </Button>
              {selectedInvoice.status === 'Pending' && (
                <Button
                  variant="outline"
                  disabled={markInvoicePaidMutation.isPending}
                  onClick={() => void handleMarkInvoicePaid(selectedInvoice)}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Mark as Paid
                </Button>
              )}
              <Button variant="outline" onClick={() => handlePrintInvoice(selectedInvoice)}>
                <Printer className="h-4 w-4" />
                Print / PDF
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  downloadCsv(
                    `${selectedInvoice.id}.csv`,
                    selectedInvoice.lineItems.map((li) => ({
                      InvoiceID: selectedInvoice.id,
                      Date: selectedInvoice.date,
                      Item: li.label,
                      Qty: li.qty,
                      UnitPriceBDT: li.unitPrice,
                      TotalBDT: li.qty * li.unitPrice,
                      PaymentMethod: selectedInvoice.paymentMethod || selectedInvoice.paymentLast4,
                      TransactionRef: selectedInvoice.transactionRef || '',
                    }))
                  );
                  pushToast({
                    title: `Downloaded ${selectedInvoice.id} CSV`,
                    variant: 'success',
                  });
                }}
              >
                CSV
              </Button>
              <Button
                disabled={downloadingInvoiceId === selectedInvoice.id}
                onClick={() => void handleDownloadInvoice(selectedInvoice.id)}
              >
                <Download className="h-4 w-4" />
                {downloadingInvoiceId === selectedInvoice.id
                  ? 'Downloading...'
                  : 'Download Invoice'}
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* Create Invoice Dialog */}
      <Dialog
        open={createInvoiceOpen}
        onClose={() => setCreateInvoiceOpen(false)}
        title="Create Billing Invoice"
        description="Generate a BDT invoice. Paid invoices are added to Payment History automatically and can be downloaded immediately."
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Plan Preset</label>
              <Select
                value={invPlanPreset}
                onChange={(e) =>
                  applyInvoicePreset(
                    e.target.value as 'Starter' | 'Growth' | 'Scale' | 'custom',
                    invCadence
                  )
                }
              >
                <option value="Starter">Starter (1,000 BDT/mo)</option>
                <option value="Growth">Growth (3,000 BDT/mo)</option>
                <option value="Scale">Scale Pro (5,000 BDT/mo)</option>
                <option value="custom">Custom Invoice</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Billing Cycle</label>
              <Select
                value={invCadence}
                onChange={(e) =>
                  applyInvoicePreset(invPlanPreset, e.target.value as BillingCadence)
                }
              >
                <option value="monthly">Monthly</option>
                <option value="annual">Annual (2 Months Free)</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Description *</label>
            <Input
              value={invDescription}
              onChange={(e) => setInvDescription(e.target.value)}
              placeholder="e.g. Scale Plan (monthly)"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Amount (BDT) *</label>
              <Input
                type="number"
                min={1}
                value={invAmount}
                onChange={(e) => setInvAmount(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">VAT / Tax (BDT)</label>
              <Input
                type="number"
                min={0}
                value={invTax}
                onChange={(e) => setInvTax(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Status</label>
              <Select
                value={invStatus}
                onChange={(e) => setInvStatus(e.target.value as 'Paid' | 'Pending')}
              >
                <option value="Paid">Paid (log payment)</option>
                <option value="Pending">Pending</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Payment Method</label>
              <Select
                value={invMethod}
                onChange={(e) => setInvMethod(e.target.value as CheckoutMethod)}
              >
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="rocket">Rocket</option>
                <option value="card">Card</option>
                <option value="bank">Bank Transfer</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Sender Number (optional)</label>
              <Input
                placeholder="017XXXXXXXX"
                value={invSenderNumber}
                onChange={(e) => setInvSenderNumber(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">TrxID / Reference</label>
              <Input
                placeholder="e.g. BL74K2M9PX"
                value={invTrxId}
                onChange={(e) => setInvTrxId(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Billing Email</label>
              <Input
                type="email"
                placeholder="you@company.com"
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
              />
            </div>
          </div>

          {invError && <p className="text-xs text-red-600 dark:text-red-400">{invError}</p>}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button variant="outline" onClick={() => setCreateInvoiceOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={createInvoiceMutation.isPending}
              onClick={() => void handleCreateInvoiceSubmit()}
            >
              {createInvoiceMutation.isPending ? 'Creating...' : 'Create Invoice'}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Cancel Renewal Confirm */}
      <ConfirmDialog
        open={cancelModalOpen}
        onClose={() => setCancelModalOpen(false)}
        destructive
        confirmLabel="Pause Renewal"
        title="Pause automatic subscription renewal?"
        description={`Your workspace remains active until ${subscription.renewsAt || 'the end of your billing cycle'}, after which scheduled billing will pause.`}
        onConfirm={async () => {
          await updateSubscription.mutateAsync({ status: 'Canceling', autoRenew: false });
          pushToast({ title: 'Subscription renewal paused' });
          setCancelModalOpen(false);
        }}
      />

      {/* Deactivate Package Immediately Confirm */}
      <ConfirmDialog
        open={deactivateModalOpen}
        onClose={() => setDeactivateModalOpen(false)}
        destructive
        confirmLabel="Deactivate Package"
        title="Deactivate package and lock all channels?"
        description="All messaging channels (WhatsApp, Instagram, Facebook Messenger, Telegram, TikTok, LinkedIn, and Website Live Chat Widget) will be deactivated immediately until a package is activated again. Saved tokens and credentials remain intact."
        onConfirm={async () => {
          await updateSubscription.mutateAsync({ status: 'Inactive', autoRenew: false });
          pushToast({
            title: 'Package deactivated',
            description: 'All channels are now locked until a package is activated.',
          });
          setDeactivateModalOpen(false);
        }}
      />

      {/* Update Payment Method Dialog */}
      <Dialog
        open={cardModalOpen}
        onClose={() => setCardModalOpen(false)}
        title="Update Payment Card"
        description="Save a default payment card profile for your billing workspace."
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Card Network</label>
            <Select value={cardBrand} onChange={(e) => setCardBrand(e.target.value)}>
              <option value="Visa">Visa</option>
              <option value="Mastercard">Mastercard</option>
              <option value="Amex">American Express</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Last 4 Digits</label>
              <Input
                maxLength={4}
                placeholder="1234"
                value={cardLast4}
                onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, ''))}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Expiry (MM/YYYY)</label>
              <Input
                placeholder="MM/YYYY"
                value={cardExpiry}
                onChange={(e) => setCardExpiry(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button variant="outline" onClick={() => setCardModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={cardLast4.length !== 4 || !cardExpiry.trim()}
              onClick={async () => {
                await updatePaymentMethod.mutateAsync({
                  cardBrand,
                  cardLast4,
                  cardExpiry,
                });
                setCardModalOpen(false);
                pushToast({ title: 'Default payment method updated', variant: 'success' });
              }}
            >
              Save Card
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
