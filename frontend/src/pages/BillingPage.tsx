import { useState } from 'react';
import { CalendarClock, Check, CreditCard, Download, FileText } from 'lucide-react';
import {
  useAgentsQuery,
  useAiBundleQuery,
  useBillingAuditQuery,
  useChannelsQuery,
  useDashboardQuery,
  useUpdatePaymentMethodMutation,
  useUpdateSubscriptionMutation,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import { BillingInvoice, PaymentTransaction, SubscriptionState } from '@/types';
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

const PLANS: Array<{
  id: SubscriptionState['planId'];
  audience: string;
  monthly: number;
  annual: number;
  limits: string[];
}> = [
  {
    id: 'Starter',
    audience: 'For early-stage teams',
    monthly: 99,
    annual: 79,
    limits: [
      'Up to 5 agent seats',
      '3 social channels',
      '2,500 monthly active chats',
      'Standard reporting',
    ],
  },
  {
    id: 'Growth',
    audience: 'For scaling operations',
    monthly: 299,
    annual: 249,
    limits: [
      'Up to 20 agent seats',
      'All 6 social channels + Web Chat',
      '25,000 monthly active chats',
      'AI Copilot & Automation Builder',
    ],
  },
  {
    id: 'Scale',
    audience: 'For multi-region enterprise',
    monthly: 699,
    annual: 589,
    limits: [
      'Unlimited agent seats',
      'Custom SLA & dedicated webhook cluster',
      '150,000 monthly active chats',
      'SAML SSO & full audit exports',
    ],
  },
];

export function BillingPage() {
  const { data, isLoading, isError, error, refetch } = useBillingAuditQuery();
  const { data: dashboard } = useDashboardQuery();
  const { data: agents = [] } = useAgentsQuery();
  const { data: channels = [] } = useChannelsQuery();
  const { data: aiBundle } = useAiBundleQuery();
  const updateSubscription = useUpdateSubscriptionMutation();
  const updatePaymentMethod = useUpdatePaymentMethodMutation();
  const pushToast = useAppStore((s) => s.pushToast);

  const [tab, setTab] = useState<'overview' | 'invoices' | 'payments'>('overview');
  const [selectedInvoice, setSelectedInvoice] = useState<BillingInvoice | null>(null);
  const [planToConfirm, setPlanToConfirm] = useState<SubscriptionState['planId'] | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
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

  const usageMeters = [
    {
      label: 'Monthly Active Conversations',
      used: dashboard?.totalConversations ?? 0,
      limit: subscription.planId === 'Starter' ? 2500 : subscription.planId === 'Growth' ? 25000 : 150000,
    },
    {
      label: 'Agent Seats',
      used: agents.length,
      limit: subscription.planId === 'Starter' ? 5 : subscription.planId === 'Growth' ? 20 : 100,
    },
    {
      label: 'Connected Channels',
      used: channels.filter((c) => c.status === 'connected').length,
      limit: subscription.planId === 'Starter' ? 3 : 6,
    },
    {
      label: 'AI Copilot Credits',
      used: aiBundle?.usage.creditsUsed ?? 0,
      limit:
        aiBundle?.usage.creditsLimit ??
        (subscription.planId === 'Starter' ? 2000 : subscription.planId === 'Growth' ? 10000 : 50000),
    },
  ];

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
          ${inv.amount.toFixed(2)}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Receipt',
      align: 'right',
      render: (inv) => (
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
      ),
    },
  ];

  const paymentColumns: ColumnDef<PaymentTransaction>[] = [
    {
      key: 'id',
      header: 'Transaction ID',
      render: (p) => (
        <span className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
          {p.id}
        </span>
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
        <span className="text-xs font-mono text-slate-700 dark:text-slate-300">{p.method}</span>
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
          ${p.amount.toFixed(2)}
        </span>
      ),
    },
  ];

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Subscription & Billing
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Manage your active plan, cycle usage limits, renewal schedule, payment history, and itemized invoices.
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
            { id: 'annual', label: 'Annual (Save 17%)' },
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
          {/* Current Subscription & Renewal Card */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between gap-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Current Subscription · {subscription.planId} Plan
                    </h3>
                    <StatusIndicator
                      tone={subscription.status === 'Active' ? 'success' : 'warning'}
                      label={subscription.status}
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <CalendarClock className="h-3.5 w-3.5" />
                    <span>
                      {subscription.autoRenew
                        ? `Renews automatically on ${subscription.renewsAt || 'current cycle end'}`
                        : `Scheduled to pause on ${subscription.renewsAt || 'current cycle end'}`}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-3">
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
                  {subscription.status === 'Active' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCancelModalOpen(true)}
                    >
                      Cancel Renewal
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => {
                        updateSubscription.mutate({ status: 'Active', autoRenew: true });
                        pushToast({ title: 'Subscription renewal reactivated', variant: 'success' });
                      }}
                    >
                      Reactivate Renewal
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                {usageMeters.map((m) => {
                  const pct = Math.min(100, Math.round((m.used / m.limit) * 100));
                  return (
                    <div key={m.label} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600 dark:text-slate-300 truncate">
                          {m.label}
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {pct}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={cn(
                            'h-full rounded-full',
                            pct >= 90 ? 'bg-amber-500' : 'bg-blue-600'
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {m.used.toLocaleString()} / {m.limit.toLocaleString()}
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
                  Tokenized card profile stored by billing provider
                </p>
                <div className="mt-4 flex items-center gap-3 rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
                  <CreditCard className="h-5 w-5 text-slate-500" />
                  <div>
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
                          No payment method on file
                        </p>
                        <p className="text-xs text-slate-500">
                          Add a card to enable automatic billing
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={() => setCardModalOpen(true)}>
                Update Payment Method
              </Button>
            </div>
          </div>

          {/* Available Plans (Upgrade / Downgrade) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {PLANS.map((plan) => {
              const isCurrent = subscription.planId === plan.id;
              const price = subscription.cadence === 'monthly' ? plan.monthly : plan.annual;
              const isUpgrade =
                (subscription.planId === 'Starter' && plan.id !== 'Starter') ||
                (subscription.planId === 'Growth' && plan.id === 'Scale');
              return (
                <div
                  key={plan.id}
                  className={cn(
                    'rounded-xl border p-5 flex flex-col justify-between gap-5 bg-white dark:bg-slate-900',
                    isCurrent ? 'border-blue-600' : 'border-slate-200 dark:border-slate-800'
                  )}
                >
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {plan.audience}
                    </p>
                    <h4 className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
                      {plan.id}
                    </h4>
                    <div className="mt-3 flex items-baseline gap-1">
                      <span className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        ${price}
                      </span>
                      <span className="text-xs text-slate-500">/ month</span>
                    </div>
                    <ul className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      {plan.limits.map((lim) => (
                        <li key={lim} className="flex items-start gap-2">
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>{lim}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Button
                    variant={isCurrent ? 'outline' : 'default'}
                    disabled={isCurrent}
                    onClick={() => setPlanToConfirm(plan.id)}
                  >
                    {isCurrent
                      ? 'Current Plan'
                      : isUpgrade
                      ? `Upgrade to ${plan.id}`
                      : `Downgrade to ${plan.id}`}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'invoices' && (
        <DataTable
          data={invoices}
          columns={invoiceColumns}
          rowKey={(inv) => inv.id}
          onRowClick={(inv) => setSelectedInvoice(inv)}
          emptyState={
            <EmptyState
              icon={FileText}
              title="No invoices yet"
              description="Invoices generated from subscription charges will appear here."
            />
          }
        />
      )}

      {tab === 'payments' && (
        <DataTable
          data={payments}
          columns={paymentColumns}
          rowKey={(p) => p.id}
          emptyState={
            <EmptyState
              icon={CreditCard}
              title="No payments recorded"
              description="Completed card charges and refunds will appear here."
            />
          }
        />
      )}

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
                  {selectedInvoice.billingEmail}
                </p>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  Card ending in •••• {selectedInvoice.paymentLast4}
                </p>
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
                      ${(li.qty * li.unitPrice).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">${selectedInvoice.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Estimated Tax</span>
                <span className="font-mono tabular-nums">${selectedInvoice.tax.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span>Total Paid</span>
                <span className="font-mono tabular-nums">${selectedInvoice.amount.toFixed(2)}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
              <Button variant="outline" onClick={() => setSelectedInvoice(null)}>
                Close
              </Button>
              <Button
                onClick={() => {
                  downloadCsv(
                    `${selectedInvoice.id}.csv`,
                    selectedInvoice.lineItems.map((li) => ({
                      InvoiceID: selectedInvoice.id,
                      Date: selectedInvoice.date,
                      Item: li.label,
                      Qty: li.qty,
                      UnitPriceUSD: li.unitPrice,
                      TotalUSD: li.qty * li.unitPrice,
                    }))
                  );
                  pushToast({
                    title: `Downloaded ${selectedInvoice.id} receipt`,
                    variant: 'success',
                  });
                }}
              >
                <Download className="h-4 w-4" />
                Download Statement
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* Plan Upgrade / Downgrade Confirm */}
      <ConfirmDialog
        open={Boolean(planToConfirm)}
        onClose={() => setPlanToConfirm(null)}
        confirmLabel={`Confirm ${planToConfirm ?? ''} Plan`}
        title={`Switch workspace to ${planToConfirm ?? ''} Plan?`}
        description="Seat limits and monthly conversation quotas update immediately on your billing cycle."
        onConfirm={async () => {
          if (!planToConfirm) return;
          await updateSubscription.mutateAsync({ planId: planToConfirm });
          pushToast({
            title: `Switched to ${planToConfirm} Plan`,
            description: `Billing cadence: ${subscription.cadence}.`,
            variant: 'success',
          });
          setPlanToConfirm(null);
        }}
      />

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

      {/* Update Payment Method Dialog */}
      <Dialog
        open={cardModalOpen}
        onClose={() => setCardModalOpen(false)}
        title="Update Payment Card"
        description="Update the billing card metadata synced with your payment processor."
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
