import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, CreditCard, Loader2, Send } from 'lucide-react';
import { useEcommerceOverviewQuery } from '@/hooks/useQueries';
import { httpClient } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import type { ChannelType, EcommercePaymentMethod } from '@/types';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/hooks/useQueries';

interface SendPaymentLinkModalProps {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  contactId?: string;
  channel: ChannelType;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
}

export function SendPaymentLinkModal({
  open,
  onClose,
  conversationId,
  contactId,
  channel,
  customerName,
  customerPhone,
  customerEmail,
}: SendPaymentLinkModalProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const qc = useQueryClient();
  const { data: ecom, isLoading } = useEcommerceOverviewQuery();

  const activeProducts = useMemo(
    () => (ecom?.products ?? []).filter((p) => p.active && p.stock > 0),
    [ecom?.products]
  );

  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [variant, setVariant] = useState('');
  const [city, setCity] = useState('Dhaka');
  const [paymentMethod, setPaymentMethod] = useState<Exclude<EcommercePaymentMethod, 'COD'>>('bKash');
  const [isBengali, setIsBengali] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [generatedUrl, setGeneratedUrl] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setError('');
      setGeneratedUrl('');
      setCopied(false);
      if (!productId && activeProducts[0]) {
        setProductId(activeProducts[0].id);
      }
    }
  }, [open, activeProducts, productId]);

  const selectedProduct = activeProducts.find((p) => p.id === productId);
  const unitPrice = selectedProduct
    ? selectedProduct.salePrice &&
      selectedProduct.salePrice > 0 &&
      selectedProduct.salePrice < selectedProduct.price
      ? selectedProduct.salePrice
      : selectedProduct.price
    : 0;
  const currency = ecom?.config?.currency || 'BDT';
  const subtotal = unitPrice * Math.max(1, quantity);
  const insideDhaka = city.toLowerCase().includes('dhaka') || city.includes('ঢাকা');
  const deliveryCharge = insideDhaka
    ? Number(ecom?.config?.deliveryChargeInside ?? 60)
    : Number(ecom?.config?.deliveryChargeOutside ?? 120);
  const total = subtotal + deliveryCharge;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      setError('Select an in-stock product first.');
      return;
    }
    const safeQty = Math.max(1, Math.min(selectedProduct.stock, Math.floor(quantity || 1)));
    setSubmitting(true);
    setError('');
    try {
      const { data } = await httpClient.post<{ paymentUrl: string; messageSent: boolean }>(
        '/payments/links',
        {
          conversationId,
          contactId,
          channel,
          items: [
            {
              productId: selectedProduct.id,
              quantity: safeQty,
              variant: variant.trim(),
            },
          ],
          customerName: customerName || '',
          customerPhone: customerPhone || '',
          customerEmail: customerEmail || '',
          city: city.trim(),
          paymentMethod,
          sendToInbox: true,
          isBengali,
        }
      );
      setGeneratedUrl(data.paymentUrl);
      void qc.invalidateQueries({ queryKey: queryKeys.conversations });
      pushToast({
        title: 'Payment URL sent to inbox',
        description: `${selectedProduct.name} × ${safeQty} · Total ${total} ${currency}`,
        variant: 'success',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate payment link.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!generatedUrl) return;
    try {
      await navigator.clipboard.writeText(generatedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast({ title: 'Could not copy link', variant: 'error' });
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Send Online Payment URL"
      description="Calculates total from the current product price, quantity, and delivery charge, then sends the checkout URL to this customer's inbox."
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSend} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center gap-2 text-xs text-slate-500 py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading products...
          </div>
        ) : activeProducts.length === 0 ? (
          <p className="text-xs text-amber-600 dark:text-amber-400 py-2">
            No active in-stock products found. Add products under Ecommerce first.
          </p>
        ) : (
          <>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Product *
              </label>
              <Select
                value={productId}
                onChange={(e) => {
                  setProductId(e.target.value);
                  setVariant('');
                }}
              >
                {activeProducts.map((p) => {
                  const price =
                    p.salePrice && p.salePrice > 0 && p.salePrice < p.price ? p.salePrice : p.price;
                  return (
                    <option key={p.id} value={p.id}>
                      {p.name} — {price} {currency} ({p.stock} in stock)
                    </option>
                  );
                })}
              </Select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Quantity *
                </label>
                <Input
                  type="number"
                  min={1}
                  max={selectedProduct?.stock || 99}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value || 1)))}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Delivery Area
                </label>
                <Input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Dhaka"
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Default Method
                </label>
                <Select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as Exclude<EcommercePaymentMethod, 'COD'>)
                  }
                >
                  <option value="bKash">bKash</option>
                  <option value="Nagad">Nagad</option>
                  <option value="Rocket">Rocket</option>
                  <option value="Card">Card / SSL</option>
                  <option value="Bank">Bank</option>
                </Select>
              </div>
            </div>

            {selectedProduct && selectedProduct.variants.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Variant (Optional)
                </label>
                <Select value={variant} onChange={(e) => setVariant(e.target.value)}>
                  <option value="">Default</option>
                  {selectedProduct.variants.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>
                  {selectedProduct?.name} ({unitPrice} × {quantity})
                </span>
                <span className="font-mono">
                  {subtotal} {currency}
                </span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Delivery Charge ({insideDhaka ? 'Inside Dhaka' : 'Outside Dhaka'})</span>
                <span className="font-mono">
                  {deliveryCharge} {currency}
                </span>
              </div>
              <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100">
                <span>Total Payable</span>
                <span className="font-mono text-blue-600 dark:text-blue-400">
                  {total} {currency}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setIsBengali(false)}
                className={`px-2.5 py-1 rounded-md border cursor-pointer ${
                  !isBengali
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                    : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                }`}
              >
                English Message
              </button>
              <button
                type="button"
                onClick={() => setIsBengali(true)}
                className={`px-2.5 py-1 rounded-md border cursor-pointer ${
                  isBengali
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                    : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                }`}
              >
                বাংলা মেসেজ
              </button>
            </div>

            {generatedUrl && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/30 p-3 space-y-1.5">
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Payment URL sent to inbox! Once paid, the order and payment history update automatically.
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 truncate">
                    {generatedUrl}
                  </code>
                  <Button type="button" size="sm" variant="outline" onClick={handleCopy}>
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            {generatedUrl ? 'Done' : 'Cancel'}
          </Button>
          {!generatedUrl && (
            <Button type="submit" disabled={submitting || activeProducts.length === 0}>
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  Sending...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5 mr-1.5" />
                  <CreditCard className="h-3.5 w-3.5 mr-1 hidden" />
                  Create &amp; Send Payment URL
                </>
              )}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
