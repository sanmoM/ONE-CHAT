import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Landmark,
  Loader2,
  Lock,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';

interface CheckoutItem {
  productId: string;
  productName: string;
  sku?: string;
  imageUrl?: string;
  quantity: number;
  unitPrice: number;
  variant?: string;
  lineTotal: number;
}

interface CheckoutLink {
  id: string;
  tranId: string;
  items: CheckoutItem[];
  subtotal: number;
  deliveryCharge: number;
  total: number;
  currency: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  deliveryAddress?: string;
  city?: string;
  paymentMethod: 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank' | 'Other';
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
  orderNumber?: string;
  paymentId?: string;
  paymentReference?: string;
  paidAt?: string;
  expiresAt: string;
}

interface CheckoutPayload {
  link: CheckoutLink;
  storeName: string;
  advancePaymentNumber: string;
  deliveryChargeInside: number;
  deliveryChargeOutside: number;
  sslConfigured: boolean;
  sslEnvLabel: 'Sandbox' | 'Live' | null;
}

interface CompletedOrder {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  paymentId: string;
  paymentReference?: string;
  subtotal: number;
  deliveryCharge: number;
  total: number;
  currency: string;
  items: CheckoutItem[];
  deliveryAddress: string;
}

type OnlineMethod = 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank';

const METHODS: Array<{ id: OnlineMethod; label: string; icon: typeof CreditCard }> = [
  { id: 'bKash', label: 'bKash', icon: Smartphone },
  { id: 'Nagad', label: 'Nagad', icon: Smartphone },
  { id: 'Rocket', label: 'Rocket', icon: Smartphone },
  { id: 'Card', label: 'Card / SSLCommerz', icon: CreditCard },
  { id: 'Bank', label: 'Bank Transfer', icon: Landmark },
];

function isInsideDhaka(city: string, address: string): boolean {
  const hint = `${city} ${address}`.toLowerCase();
  return (
    hint.includes('dhaka') ||
    hint.includes('ঢাকা') ||
    hint.includes('mirpur') ||
    hint.includes('dhanmondi') ||
    hint.includes('uttara') ||
    hint.includes('gulshan') ||
    hint.includes('banani') ||
    hint.includes('mohammadpur') ||
    hint.includes('motijheel') ||
    hint.includes('bashundhara')
  );
}

interface PublicCheckoutPageProps {
  token: string;
  sslStatus?: string | null;
}

export function PublicCheckoutPage({ token, sslStatus }: PublicCheckoutPageProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [payload, setPayload] = useState<CheckoutPayload | null>(null);
  const [completedOrder, setCompletedOrder] = useState<CompletedOrder | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [city, setCity] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [method, setMethod] = useState<OnlineMethod>('bKash');
  const [senderNumber, setSenderNumber] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successModalOpen, setSuccessModalOpen] = useState(false);
  const [copiedOrderId, setCopiedOrderId] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    fetch(`/api/v1/payments/checkout/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.message || 'Unable to load payment link.');
        return data as CheckoutPayload;
      })
      .then((data) => {
        if (!active) return;
        setPayload(data);
        setCustomerName(data.link.customerName || '');
        setCustomerPhone(data.link.customerPhone || '');
        setCustomerEmail(data.link.customerEmail || '');
        setCity(data.link.city || '');
        setDeliveryAddress(data.link.deliveryAddress || '');
        const initialMethod = data.link.paymentMethod;
        if (
          initialMethod === 'bKash' ||
          initialMethod === 'Nagad' ||
          initialMethod === 'Rocket' ||
          initialMethod === 'Card' ||
          initialMethod === 'Bank'
        ) {
          setMethod(initialMethod);
        } else if (data.sslConfigured) {
          setMethod('Card');
        }
        if (data.link.status === 'paid' && sslStatus === 'success') {
          setSuccessModalOpen(true);
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Payment link is invalid.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const effectiveDelivery = useMemo(() => {
    if (!payload) return 0;
    if (!city.trim() && !deliveryAddress.trim()) return payload.link.deliveryCharge;
    return isInsideDhaka(city, deliveryAddress)
      ? payload.deliveryChargeInside
      : payload.deliveryChargeOutside;
  }, [payload, city, deliveryAddress]);

  const effectiveTotal = Number(((payload?.link.subtotal ?? 0) + effectiveDelivery).toFixed(2));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payload) return;
    setSubmitError('');

    if (customerName.trim().length < 2) {
      setSubmitError('Please enter your full name.');
      return;
    }
    if (customerPhone.trim().length < 6) {
      setSubmitError('Please enter a valid mobile number.');
      return;
    }
    if (deliveryAddress.trim().length < 4) {
      setSubmitError('Please enter your full delivery address.');
      return;
    }

    setSubmitting(true);
    try {
      // Use real SSLCommerz redirect when Card / SSLCommerz is chosen and SSLCommerz is configured
      if (method === 'Card' && payload.sslConfigured) {
        const resp = await fetch(`/api/v1/payments/checkout/${encodeURIComponent(token)}/ssl-init`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            customerEmail: customerEmail.trim(),
            city: city.trim(),
            deliveryAddress: deliveryAddress.trim(),
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data.gatewayUrl) {
          throw new Error(data.message || 'Unable to start SSLCommerz checkout.');
        }
        window.location.href = data.gatewayUrl;
        return;
      }

      const resp = await fetch(`/api/v1/payments/checkout/${encodeURIComponent(token)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim(),
          city: city.trim(),
          deliveryAddress: deliveryAddress.trim(),
          paymentMethod: method,
          senderNumber: senderNumber.trim(),
          paymentReference: paymentReference.trim(),
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.order) {
        throw new Error(data.message || 'Unable to complete payment.');
      }
      setCompletedOrder(data.order as CompletedOrder);
      setPayload((prev) => (prev ? { ...prev, link: data.link || prev.link } : prev));
      setSuccessModalOpen(true);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Payment failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading your secure payment summary...
        </div>
      </div>
    );
  }

  if (loadError || !payload) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3 shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Payment Link Unavailable
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {loadError || 'This payment link is invalid or has expired. Please request a new link in chat.'}
          </p>
        </div>
      </div>
    );
  }

  const isAlreadyPaid = Boolean(completedOrder) || payload.link.status === 'paid';
  const currency = payload.link.currency || 'BDT';

  if (isAlreadyPaid) {
    const orderNum = completedOrder?.orderNumber || payload.link.orderNumber || 'Confirmed';
    const payId = completedOrder?.paymentId || payload.link.paymentId || payload.link.tranId;
    const paidAmount = completedOrder?.total ?? payload.link.total;
    const paidMethod = completedOrder?.paymentMethod || payload.link.paymentMethod;
    const refText = completedOrder?.paymentReference || payload.link.paymentReference || payload.link.tranId;

    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Payment Successful
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Your order has been confirmed and recorded in {payload.storeName}&apos;s Order List and Payment History.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Order ID</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{orderNum}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Payment ID</span>
              <span className="font-mono text-slate-800 dark:text-slate-200">{payId}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Method</span>
              <span className="font-medium text-slate-800 dark:text-slate-200">{paidMethod} · Paid</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Reference</span>
              <span className="font-mono text-xs text-slate-700 dark:text-slate-300 break-all text-right">{refText}</span>
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between gap-4">
              <span className="font-semibold text-slate-900 dark:text-slate-100">Total Paid</span>
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                {paidAmount} {currency}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Items</p>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
              {(completedOrder?.items || payload.link.items).map((it, idx) => (
                <div key={`${it.productId}_${idx}`} className="p-3 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {it.productName}
                    </p>
                    <p className="text-xs text-slate-500">
                      {it.unitPrice} {currency} × {it.quantity}
                      {it.variant ? ` · ${it.variant}` : ''}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-medium text-slate-800 dark:text-slate-200 shrink-0">
                    {it.lineTotal} {currency}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSuccessModalOpen(true)}
            >
              View Success Summary
            </Button>
          </div>

          <p className="text-center text-xs text-slate-500">
            A confirmation receipt has also been sent back to your inbox conversation.
          </p>
        </div>

        {successModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-success-modal-title"
          >
            <div className="relative w-full max-w-md rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-6 shadow-2xl space-y-5">
              <button
                type="button"
                onClick={() => setSuccessModalOpen(false)}
                aria-label="Close success modal"
                className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="text-center space-y-2 pt-1">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 ring-8 ring-emerald-50 dark:ring-emerald-950/30">
                  <CheckCircle2 className="h-9 w-9" />
                </div>
                <h2
                  id="payment-success-modal-title"
                  className="text-xl font-bold text-slate-900 dark:text-slate-100"
                >
                  Payment Successful!
                </h2>
                <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  পেমেন্ট সফল হয়েছে — আপনার অর্ডার নিশ্চিত করা হয়েছে।
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recorded automatically in {payload.storeName}&apos;s Order List and Payment History.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Order ID</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {orderNum}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(orderNum).catch(() => {});
                        setCopiedOrderId(true);
                        setTimeout(() => setCopiedOrderId(false), 1800);
                      }}
                      className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      aria-label="Copy Order ID"
                    >
                      {copiedOrderId ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Payment ID</span>
                  <span className="font-mono text-xs text-slate-800 dark:text-slate-200">{payId}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Method</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {paidMethod} · Paid
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Quantity</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {(completedOrder?.items || payload.link.items).reduce((s, i) => s + i.quantity, 0)}
                  </span>
                </div>
                <div className="flex justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">Total Paid</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {paidAmount} {currency}
                  </span>
                </div>
              </div>

              <Button
                type="button"
                className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={() => setSuccessModalOpen(false)}
              >
                Done &amp; View Full Receipt
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              {payload.storeName}
            </p>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              Complete Your Payment
            </h1>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="h-3.5 w-3.5 text-emerald-600" />
            <span>Ref: <span className="font-mono">{payload.link.tranId}</span></span>
          </div>
        </div>

        {sslStatus && sslStatus !== 'success' && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            {sslStatus === 'cancelled'
              ? 'Your previous payment attempt was cancelled. You can try again below.'
              : sslStatus === 'amount_mismatch'
              ? 'Payment amount could not be matched. Please contact support.'
              : 'The previous payment attempt could not be verified. Please try again.'}
          </div>
        )}

        {payload.link.status === 'expired' || payload.link.status === 'cancelled' ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
            <AlertCircle className="mx-auto h-8 w-8 text-rose-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              This payment link is {payload.link.status}
            </h2>
            <p className="text-sm text-slate-500">
              Please reply in chat to receive a fresh payment link.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            {/* Order Summary */}
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 h-fit">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Order Summary
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {payload.link.items.map((it, idx) => (
                  <div key={`${it.productId}_${idx}`} className="py-3 flex items-start gap-3">
                    {it.imageUrl && /^https?:|^data:image\//i.test(it.imageUrl) ? (
                      <img
                        src={it.imageUrl}
                        alt={it.productName}
                        className="h-12 w-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                    ) : (
                      <div className="h-12 w-12 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                        <CreditCard className="h-5 w-5 text-slate-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                        {it.productName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {it.unitPrice} {currency} × {it.quantity}
                        {it.variant ? ` · ${it.variant}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                      {it.lineTotal} {currency}
                    </span>
                  </div>
                ))}
              </div>
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2 text-sm">
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Subtotal</span>
                  <span className="font-mono">{payload.link.subtotal} {currency}</span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Delivery Charge</span>
                  <span className="font-mono">{effectiveDelivery} {currency}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-base font-bold text-slate-900 dark:text-slate-100">
                  <span>Total Payable</span>
                  <span className="font-mono text-blue-600 dark:text-blue-400">
                    {effectiveTotal} {currency}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 flex items-start gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                Prices are locked from the store catalog. Your order is confirmed automatically after payment.
              </p>
            </div>

            {/* Checkout Form */}
            <form
              onSubmit={handleSubmit}
              className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5"
            >
              {submitError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                  {submitError}
                </div>
              )}

              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Delivery Details
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Full Name *
                    </label>
                    <Input
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Your full name"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Mobile Number *
                    </label>
                    <Input
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      City / Area
                    </label>
                    <Input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Dhaka / Chattogram / ..."
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Email (Optional)
                    </label>
                    <Input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="you@example.com"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Delivery Address *
                  </label>
                  <Textarea
                    rows={2}
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="House, Road, Area, Thana..."
                  />
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Select Payment Method
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {METHODS.map((m) => {
                    const Icon = m.icon;
                    const active = method === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMethod(m.id)}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                {method === 'Card' && payload.sslConfigured ? (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-300">
                    You will be redirected securely to SSLCommerz ({payload.sslEnvLabel}) to pay{' '}
                    <span className="font-mono font-semibold">
                      {effectiveTotal} {currency}
                    </span>
                    . Your order confirms automatically once SSLCommerz verifies the payment.
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3.5 space-y-3">
                    {payload.advancePaymentNumber && (
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Send{' '}
                        <span className="font-mono font-semibold">
                          {effectiveTotal} {currency}
                        </span>{' '}
                        to <span className="font-mono font-semibold">{payload.advancePaymentNumber}</span>{' '}
                        via <strong>{method}</strong>, then confirm below:
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Sender Number / Account
                        </label>
                        <Input
                          value={senderNumber}
                          onChange={(e) => setSenderNumber(e.target.value)}
                          placeholder="01XXXXXXXXX"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Transaction ID (TrxID)
                        </label>
                        <Input
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          placeholder="e.g. BL98XYZ123"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <Button type="submit" className="w-full h-11 text-sm font-semibold" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Processing Payment...
                  </>
                ) : method === 'Card' && payload.sslConfigured ? (
                  `Pay ${effectiveTotal} ${currency} via SSLCommerz`
                ) : (
                  `Confirm & Pay ${effectiveTotal} ${currency}`
                )}
              </Button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
