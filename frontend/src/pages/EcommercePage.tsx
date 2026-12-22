import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  Edit3,
  ExternalLink,
  Globe,
  ImagePlus,
  Link2,
  MessageSquareText,
  Package,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  useCreateEcommerceOrderMutation,
  useCreateEcommercePaymentMutation,
  useCreateEcommerceProductMutation,
  useDeleteEcommerceOrderMutation,
  useDeleteEcommercePaymentMutation,
  useDeleteEcommerceProductMutation,
  useEcommerceOverviewQuery,
  useImportEcommerceProductsMutation,
  useSeedDemoEcommercePaymentsMutation,
  useSeedDemoEcommerceProductsMutation,
  useSyncEcommercePaymentsMutation,
  useSyncEcommerceProductsMutation,
  useUpdateEcommerceCancelRequestMutation,
  useUpdateEcommerceConfigMutation,
  useUpdateEcommerceOrderPaymentStatusMutation,
  useUpdateEcommerceOrderStatusMutation,
  useUpdateEcommerceProductMutation,
} from '@/hooks/useQueries';
import { ecommerceApi } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import type {
  EcommerceOrder,
  EcommerceOrderPaymentStatus,
  EcommerceOrderStatus,
  EcommercePaymentMethod,
  EcommercePaymentRecord,
  EcommercePaymentRecordStatus,
  EcommercePlatform,
  EcommerceProduct,
} from '@/types';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Drawer } from '@/components/ui/drawer';
import { Input, Select, Textarea } from '@/components/ui/input';
import { TableSkeleton } from '@/components/ui/query-state';
import { StatusIndicator } from '@/components/ui/status-indicator';
import { Switch } from '@/components/ui/switch';
import { UnderlineTabs } from '@/components/ui/tabs';
import { formatRelativeTime } from '@/lib/utils';

const ORDER_STATUSES: EcommerceOrderStatus[] = [
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
];

const STATUS_BADGE_CLASS: Record<EcommerceOrderStatus, string> = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900',
  Confirmed: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900',
  Processing: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900',
  Shipped: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-900',
  Delivered: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900',
};

const PAYMENT_STATUS_BADGE_CLASS: Record<EcommercePaymentRecordStatus, string> = {
  Paid: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900',
  Pending: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900',
  Failed: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900',
  Refunded: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900',
};

const PAYMENT_METHODS: EcommercePaymentMethod[] = [
  'bKash',
  'Nagad',
  'Rocket',
  'Card',
  'Bank',
  'COD',
  'Other',
];

const PAYMENT_STATUSES: EcommercePaymentRecordStatus[] = [
  'Paid',
  'Pending',
  'Failed',
  'Refunded',
];

const ORDER_PAYMENT_STATUSES: EcommerceOrderPaymentStatus[] = [
  'Paid',
  'COD',
  'Pending',
  'Refunded',
];

const ORDER_PAYMENT_BADGE_CLASS: Record<EcommerceOrderPaymentStatus, string> = {
  Paid: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900',
  COD: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900',
  Pending: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900',
  Refunded: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900',
};

function getOrderPaymentStatus(order: EcommerceOrder): EcommerceOrderPaymentStatus {
  if (order.paymentStatus) return order.paymentStatus;
  return order.paymentMethod === 'COD' ? 'COD' : 'Pending';
}

function getOrderPaymentStatusLabel(status: EcommerceOrderPaymentStatus): string {
  if (status === 'COD') return 'Cash on Delivery';
  return status;
}

const PRODUCTS_PER_PAGE = 15;
const ORDERS_PER_PAGE = 15;

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const SAFE_IMAGE_DATA_URI_RX = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

function isSafeImageSrc(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('data:')) {
    return SAFE_IMAGE_DATA_URI_RX.test(trimmed);
  }
  return isSafeHttpUrl(trimmed);
}

function isPrivateLanUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const host = new URL(url.trim()).hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
    const parts = host.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false;
    }
    const [a, b] = parts;
    return (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  } catch {
    return false;
  }
}

function splitCommaList(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

function csvCell(val: unknown): string {
  const str = String(val ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

export function EcommercePage() {
  const { data, isLoading } = useEcommerceOverviewQuery();
  const updateConfig = useUpdateEcommerceConfigMutation();
  const syncProducts = useSyncEcommerceProductsMutation();
  const createProduct = useCreateEcommerceProductMutation();
  const updateProduct = useUpdateEcommerceProductMutation();
  const deleteProduct = useDeleteEcommerceProductMutation();
  const importProducts = useImportEcommerceProductsMutation();
  const seedDemoProducts = useSeedDemoEcommerceProductsMutation();
  const createOrder = useCreateEcommerceOrderMutation();
  const updateOrderStatus = useUpdateEcommerceOrderStatusMutation();
  const updateOrderPaymentStatus = useUpdateEcommerceOrderPaymentStatusMutation();
  const updateCancelRequest = useUpdateEcommerceCancelRequestMutation();
  const deleteOrder = useDeleteEcommerceOrderMutation();
  const createPayment = useCreateEcommercePaymentMutation();
  const seedDemoPayments = useSeedDemoEcommercePaymentsMutation();
  const syncPayments = useSyncEcommercePaymentsMutation();
  const deletePayment = useDeleteEcommercePaymentMutation();

  const pushToast = useAppStore((s) => s.pushToast);
  const setActiveSection = useAppStore((s) => s.setActiveSection);
  const setSelectedConversationId = useAppStore((s) => s.setSelectedConversationId);

  const [activeTab, setActiveTab] = useState('orders');

  // Config form state
  const [storeName, setStoreName] = useState('');
  const [storeUrl, setStoreUrl] = useState('');
  const [platform, setPlatform] = useState<EcommercePlatform>('manual');
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiSecretInput, setApiSecretInput] = useState('');
  const [currency, setCurrency] = useState('BDT');
  const [deliveryInside, setDeliveryInside] = useState('60');
  const [deliveryOutside, setDeliveryOutside] = useState('120');
  const [cashOnDelivery, setCashOnDelivery] = useState(true);
  const [autoConfirmOrders, setAutoConfirmOrders] = useState(true);
  const [autoReduceStock, setAutoReduceStock] = useState(true);
  const [advancePaymentNumber, setAdvancePaymentNumber] = useState('01870988047');
  const [paymentApiUrl, setPaymentApiUrl] = useState('');
  const [paymentApiKeyInput, setPaymentApiKeyInput] = useState('');

  useEffect(() => {
    if (!data?.config) return;
    setStoreName(data.config.storeName || '');
    setStoreUrl(data.config.storeUrl || '');
    setPlatform(data.config.platform || 'manual');
    setApiBaseUrl(data.config.apiBaseUrl || '');
    setCurrency(data.config.currency || 'BDT');
    setDeliveryInside(String(data.config.deliveryChargeInside ?? 60));
    setDeliveryOutside(String(data.config.deliveryChargeOutside ?? 120));
    setCashOnDelivery(data.config.cashOnDelivery !== false);
    setAutoConfirmOrders(data.config.autoConfirmOrders !== false);
    setAutoReduceStock(data.config.autoReduceStock !== false);
    setAdvancePaymentNumber(data.config.advancePaymentNumber || '01870988047');
    setPaymentApiUrl(data.config.paymentApiUrl || '');
  }, [data?.config]);

  // Products state
  const [productSearch, setProductSearch] = useState('');
  const [productPage, setProductPage] = useState(1);
  const [testQuery, setTestQuery] = useState('');
  const [testResults, setTestResults] = useState<Array<EcommerceProduct & { score: number }> | null>(null);
  const [testingSearch, setTestingSearch] = useState(false);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [pName, setPName] = useState('');
  const [pSku, setPSku] = useState('');
  const [pCategory, setPCategory] = useState('General');
  const [pPrice, setPPrice] = useState('');
  const [pSalePrice, setPSalePrice] = useState('');
  const [pStock, setPStock] = useState('0');
  const [pUnit, setPUnit] = useState('pcs');
  const [pVariants, setPVariants] = useState('');
  const [pKeywords, setPKeywords] = useState('');
  const [pImageUrl, setPImageUrl] = useState('');
  const [pProductUrl, setPProductUrl] = useState('');
  const [pPaymentUrl, setPPaymentUrl] = useState('');
  const [pDescription, setPDescription] = useState('');
  const [pActive, setPActive] = useState(true);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importText, setImportText] = useState('');

  // Orders state
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | EcommerceOrderStatus>('all');
  const [orderPaymentFilter, setOrderPaymentFilter] = useState<'all' | EcommerceOrderPaymentStatus>('all');
  const [orderPage, setOrderPage] = useState(1);
  const [selectedOrder, setSelectedOrder] = useState<EcommerceOrder | null>(null);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [ordProductId, setOrdProductId] = useState('');
  const [ordQty, setOrdQty] = useState('1');
  const [ordVariant, setOrdVariant] = useState('');
  const [ordName, setOrdName] = useState('');
  const [ordPhone, setOrdPhone] = useState('');
  const [ordAddress, setOrdAddress] = useState('');
  const [ordCity, setOrdCity] = useState('Dhaka');
  const [ordPaymentMethod, setOrdPaymentMethod] = useState<EcommercePaymentMethod>('COD');
  const [ordPaymentStatus, setOrdPaymentStatus] = useState<EcommerceOrderPaymentStatus>('COD');
  const [ordPaymentRef, setOrdPaymentRef] = useState('');
  const [ordNote, setOrdNote] = useState('');

  // Payment history state
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | EcommercePaymentRecordStatus>('all');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<'all' | EcommercePaymentMethod>('all');
  const [selectedPayment, setSelectedPayment] = useState<EcommercePaymentRecord | null>(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [payIdInput, setPayIdInput] = useState('');
  const [payOrderNum, setPayOrderNum] = useState('');
  const [payName, setPayName] = useState('');
  const [payPhone, setPayPhone] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<EcommercePaymentMethod>('bKash');
  const [payStatus, setPayStatus] = useState<EcommercePaymentRecordStatus>('Paid');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');

  const config = data?.config;
  const products = data?.products ?? [];
  const orders = data?.orders ?? [];
  const payments = data?.payments ?? [];
  const activeCurrency = config?.currency || 'BDT';

  const stats = useMemo(() => {
    const activeProducts = products.filter((p) => p.active);
    const inStockCount = activeProducts.filter((p) => p.stock > 0).length;
    const lowStockCount = activeProducts.filter((p) => p.stock > 0 && p.stock <= 5).length;
    const aiOrders = orders.filter((o) => o.source === 'ai').length;
    const revenue = orders
      .filter((o) => o.status !== 'Cancelled')
      .reduce((sum, o) => sum + o.total, 0);
    return { activeProducts: activeProducts.length, inStockCount, lowStockCount, aiOrders, revenue };
  }, [products, orders]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [products, productSearch]);

  const totalProductPages = Math.max(1, Math.ceil(filteredProducts.length / PRODUCTS_PER_PAGE));
  const safeProductPage = Math.min(productPage, totalProductPages);
  const productPageStart = (safeProductPage - 1) * PRODUCTS_PER_PAGE;
  const paginatedProducts = useMemo(
    () => filteredProducts.slice(productPageStart, productPageStart + PRODUCTS_PER_PAGE),
    [filteredProducts, productPageStart]
  );
  const productPageNumbers = useMemo(() => {
    if (totalProductPages <= 7) {
      return Array.from({ length: totalProductPages }, (_, i) => i + 1);
    }
    const pages: Array<number | 'ellipsis'> = [1];
    const left = Math.max(2, safeProductPage - 1);
    const right = Math.min(totalProductPages - 1, safeProductPage + 1);
    if (left > 2) pages.push('ellipsis');
    for (let p = left; p <= right; p += 1) pages.push(p);
    if (right < totalProductPages - 1) pages.push('ellipsis');
    pages.push(totalProductPages);
    return pages;
  }, [totalProductPages, safeProductPage]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
      const oPayStatus = getOrderPaymentStatus(o);
      if (orderPaymentFilter !== 'all' && oPayStatus !== orderPaymentFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        (o.paymentId || '').toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.items.some((i) => i.productName.toLowerCase().includes(q))
      );
    });
  }, [orders, orderSearch, orderStatusFilter, orderPaymentFilter]);

  const totalOrderPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PER_PAGE));
  const safeOrderPage = Math.min(orderPage, totalOrderPages);
  const orderPageStart = (safeOrderPage - 1) * ORDERS_PER_PAGE;
  const paginatedOrders = useMemo(
    () => filteredOrders.slice(orderPageStart, orderPageStart + ORDERS_PER_PAGE),
    [filteredOrders, orderPageStart]
  );

  const openNewOrderModal = () => {
    const firstInStock = products.find((p) => p.active && p.stock > 0) || products.find((p) => p.active);
    setOrdProductId(firstInStock?.id || '');
    setOrdQty('1');
    setOrdVariant('');
    setOrdName('');
    setOrdPhone('');
    setOrdAddress('');
    setOrdCity('Dhaka');
    setOrdPaymentMethod('COD');
    setOrdPaymentStatus('COD');
    setOrdPaymentRef('');
    setOrdNote('');
    setOrderModalOpen(true);
  };

  const handleCreateManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.floor(Number(ordQty));
    if (!ordProductId) {
      pushToast({ title: 'Select a product first', variant: 'error' });
      return;
    }
    if (!Number.isFinite(qty) || qty < 1) {
      pushToast({ title: 'Quantity must be at least 1', variant: 'error' });
      return;
    }
    if (!ordName.trim() || !ordPhone.trim() || ordAddress.trim().length < 3) {
      pushToast({ title: 'Enter customer name, mobile number, and address', variant: 'error' });
      return;
    }
    try {
      const created = await createOrder.mutateAsync({
        customerName: ordName.trim(),
        customerPhone: ordPhone.trim(),
        deliveryAddress: ordAddress.trim(),
        city: ordCity.trim(),
        paymentMethod: ordPaymentMethod,
        paymentStatus: ordPaymentStatus,
        paymentReference: ordPaymentRef.trim(),
        note: ordNote.trim(),
        items: [{ productId: ordProductId, quantity: qty, variant: ordVariant.trim() }],
      });
      setOrderModalOpen(false);
      setSelectedOrder(created);
      pushToast({
        title: `Order ${created.orderNumber} confirmed`,
        description: `Payment ${created.paymentId || ''} (${getOrderPaymentStatusLabel(getOrderPaymentStatus(created))}) logged & stock updated.`,
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to create order',
        variant: 'error',
      });
    }
  };

  const filteredPayments = useMemo(() => {
    const rawQ = paymentSearch.trim().toLowerCase();
    const qDigits = rawQ.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).replace(/\D/g, '');
    return payments.filter((p) => {
      if (paymentStatusFilter !== 'all' && p.status !== paymentStatusFilter) return false;
      if (paymentMethodFilter !== 'all' && p.method !== paymentMethodFilter) return false;
      if (!rawQ) return true;
      const phoneDigits = (p.customerPhone || '').replace(/\D/g, '');
      return (
        p.paymentId.toLowerCase().includes(rawQ) ||
        p.customerName.toLowerCase().includes(rawQ) ||
        p.customerPhone.toLowerCase().includes(rawQ) ||
        (p.orderNumber || '').toLowerCase().includes(rawQ) ||
        (p.reference || '').toLowerCase().includes(rawQ) ||
        (qDigits.length >= 3 && phoneDigits.includes(qDigits))
      );
    });
  }, [payments, paymentSearch, paymentStatusFilter, paymentMethodFilter]);

  const openAddProduct = () => {
    setEditingProductId(null);
    setPName('');
    setPSku('');
    setPCategory('General');
    setPPrice('');
    setPSalePrice('');
    setPStock('10');
    setPUnit('pcs');
    setPVariants('');
    setPKeywords('');
    setPImageUrl('');
    setPProductUrl('');
    setPPaymentUrl('');
    setPDescription('');
    setPActive(true);
    setProductModalOpen(true);
  };

  const openEditProduct = (p: EcommerceProduct) => {
    setEditingProductId(p.id);
    setPName(p.name);
    setPSku(p.sku || '');
    setPCategory(p.category || 'General');
    setPPrice(String(p.price));
    setPSalePrice(p.salePrice ? String(p.salePrice) : '');
    setPStock(String(p.stock));
    setPUnit(p.unit || 'pcs');
    setPVariants(p.variants.join(', '));
    setPKeywords(p.keywords.join(', '));
    setPImageUrl(p.imageUrl || '');
    setPProductUrl(p.productUrl || '');
    setPPaymentUrl(p.paymentUrl || '');
    setPDescription(p.description || '');
    setPActive(p.active);
    setProductModalOpen(true);
  };

  const handleProductImageUpload = async (file?: File | null) => {
    if (!file) return;
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    if (!allowed.has(file.type)) {
      pushToast({ title: 'Upload a JPG, PNG, WebP, or GIF image', variant: 'error' });
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      pushToast({ title: 'Image file must be under 8 MB', variant: 'error' });
      return;
    }
    setUploadingImage(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.onload = () => {
          const rawResult = typeof reader.result === 'string' ? reader.result : '';
          if (file.type === 'image/gif' && rawResult.length <= 2_000_000) {
            resolve(rawResult);
            return;
          }
          const img = new Image();
          img.onerror = () => reject(new Error('Invalid image file'));
          img.onload = () => {
            const maxDim = 960;
            const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
            const w = Math.max(1, Math.round(img.width * scale));
            const h = Math.max(1, Math.round(img.height * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(rawResult);
              return;
            }
            ctx.drawImage(img, 0, 0, w, h);
            const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
            let compressed = canvas.toDataURL(mime, 0.82);
            if (compressed.length > 2_000_000 && mime === 'image/png') {
              compressed = canvas.toDataURL('image/jpeg', 0.82);
            }
            if (compressed.length > 2_200_000) {
              compressed = canvas.toDataURL('image/jpeg', 0.65);
            }
            resolve(compressed);
          };
          img.src = rawResult;
        };
        reader.readAsDataURL(file);
      });
      if (!SAFE_IMAGE_DATA_URI_RX.test(dataUrl) || dataUrl.length > 2_400_000) {
        pushToast({ title: 'Image is too large after compression. Try a smaller image.', variant: 'error' });
        return;
      }
      setPImageUrl(dataUrl);
      pushToast({ title: 'Product image ready — click Update/Save Product to store it' });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to load image',
        variant: 'error',
      });
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSaveProduct = async () => {
    if (!pName.trim()) {
      pushToast({ title: 'Product name is required', variant: 'error' });
      return;
    }
    const priceNum = Number(pPrice);
    const stockNum = Math.floor(Number(pStock));
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      pushToast({ title: 'Enter a valid price', variant: 'error' });
      return;
    }
    if (!Number.isFinite(stockNum) || stockNum < 0) {
      pushToast({ title: 'Enter a valid stock quantity', variant: 'error' });
      return;
    }
    const saleNum = pSalePrice.trim() ? Number(pSalePrice) : null;
    const payload = {
      name: pName.trim(),
      sku: pSku.trim(),
      category: pCategory.trim() || 'General',
      price: priceNum,
      salePrice: saleNum && Number.isFinite(saleNum) && saleNum > 0 ? saleNum : null,
      currency: activeCurrency,
      stock: stockNum,
      unit: pUnit.trim() || 'pcs',
      variants: splitCommaList(pVariants),
      keywords: splitCommaList(pKeywords),
      imageUrl: pImageUrl.trim(),
      productUrl: pProductUrl.trim(),
      paymentUrl: pPaymentUrl.trim(),
      description: pDescription.trim(),
      active: pActive,
    };

    try {
      if (editingProductId) {
        await updateProduct.mutateAsync({ id: editingProductId, ...payload });
        pushToast({ title: 'Product updated' });
      } else {
        await createProduct.mutateAsync(payload);
        pushToast({ title: 'Product added to AI catalog' });
      }
      setProductModalOpen(false);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to save product',
        variant: 'error',
      });
    }
  };

  const handleSaveConfig = async () => {
    try {
      await updateConfig.mutateAsync({
        storeName: storeName.trim(),
        storeUrl: storeUrl.trim(),
        platform,
        apiBaseUrl: apiBaseUrl.trim(),
        ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        ...(apiSecretInput.trim() ? { apiSecret: apiSecretInput.trim() } : {}),
        currency: currency.trim() || 'BDT',
        deliveryChargeInside: Number(deliveryInside) || 0,
        deliveryChargeOutside: Number(deliveryOutside) || 0,
        cashOnDelivery,
        autoConfirmOrders,
        autoReduceStock,
        advancePaymentNumber: advancePaymentNumber.trim() || '01870988047',
        paymentApiUrl: paymentApiUrl.trim(),
        ...(paymentApiKeyInput.trim() ? { paymentApiKey: paymentApiKeyInput.trim() } : {}),
      });
      setApiKeyInput('');
      setApiSecretInput('');
      setPaymentApiKeyInput('');
      pushToast({ title: 'Ecommerce store configuration saved' });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to save configuration',
        variant: 'error',
      });
    }
  };

  const handleSyncPayments = async () => {
    try {
      const res = await syncPayments.mutateAsync();
      pushToast({
        title: 'Payment history synced',
        description: `${res.created} added, ${res.updated} updated from Payment API.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Payment API sync failed',
        variant: 'error',
      });
    }
  };

  const handleSeedDemoPayments = async () => {
    try {
      const res = await seedDemoPayments.mutateAsync();
      pushToast({
        title: 'Demo payment history loaded',
        description: `${res.created} added, ${res.updated} updated.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to load demo payments',
        variant: 'error',
      });
    }
  };

  const handleSaveManualPayment = async () => {
    if (!payIdInput.trim() || !payName.trim() || !payPhone.trim()) {
      pushToast({
        title: 'Payment ID, customer name, and phone number are required',
        variant: 'error',
      });
      return;
    }
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt < 0) {
      pushToast({ title: 'Enter a valid amount', variant: 'error' });
      return;
    }
    try {
      await createPayment.mutateAsync({
        paymentId: payIdInput.trim(),
        orderNumber: payOrderNum.trim(),
        customerName: payName.trim(),
        customerPhone: payPhone.trim(),
        amount: amt,
        currency: activeCurrency,
        method: payMethod,
        status: payStatus,
        reference: payRef.trim(),
        note: payNote.trim(),
      });
      setPaymentModalOpen(false);
      setPayIdInput('');
      setPayOrderNum('');
      setPayName('');
      setPayPhone('');
      setPayAmount('');
      setPayRef('');
      setPayNote('');
      pushToast({ title: 'Payment record added', variant: 'success' });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to save payment record',
        variant: 'error',
      });
    }
  };

  const handleSyncWebsite = async () => {
    try {
      const res = await syncProducts.mutateAsync();
      pushToast({
        title: 'Store sync complete',
        description: `${res.created} added, ${res.updated} updated from website.`,
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Website sync failed',
        variant: 'error',
      });
    }
  };

  const handleSeedDemoProducts = async () => {
    try {
      const res = await seedDemoProducts.mutateAsync();
      pushToast({
        title: 'Demo products loaded',
        description: `${res.created} added, ${res.updated} updated. AI Store is active.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to load demo products',
        variant: 'error',
      });
    }
  };

  const handleRunKeywordSearch = async () => {
    const q = testQuery.trim();
    if (!q) {
      setTestResults(null);
      return;
    }
    setTestingSearch(true);
    try {
      const res = await ecommerceApi.searchProducts(q);
      setTestResults(res.matches);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Search failed',
        variant: 'error',
      });
    } finally {
      setTestingSearch(false);
    }
  };

  const handleImportProducts = async () => {
    const raw = importText.trim();
    if (!raw) return;
    try {
      let parsedProducts: Array<{
        name: string;
        sku?: string;
        category?: string;
        price: number;
        salePrice?: number | null;
        stock: number;
        unit?: string;
        currency?: string;
        variants?: string[];
        keywords?: string[];
        description?: string;
        imageUrl?: string;
        productUrl?: string;
        active?: boolean;
      }> = [];

      if (raw.startsWith('[') || raw.startsWith('{')) {
        const json = JSON.parse(raw);
        const list = Array.isArray(json) ? json : json.products || json.items || json.data || [];
        if (!Array.isArray(list)) throw new Error('JSON must be an array of products.');
        parsedProducts = list
          .filter((item) => item && typeof item.name === 'string' && item.name.trim())
          .map((item) => ({
            name: String(item.name).trim(),
            sku: String(item.sku || '').trim(),
            category: String(item.category || 'General').trim(),
            price: Number(item.price) || 0,
            salePrice: item.salePrice ? Number(item.salePrice) : null,
            stock: Math.max(0, Math.floor(Number(item.stock ?? item.quantity ?? 0))),
            unit: String(item.unit || 'pcs').trim(),
            currency: String(item.currency || activeCurrency).trim(),
            variants: Array.isArray(item.variants)
              ? item.variants.map(String)
              : splitCommaList(String(item.variants || '')),
            keywords: Array.isArray(item.keywords)
              ? item.keywords.map(String)
              : splitCommaList(String(item.keywords || '')),
            description: String(item.description || '').trim(),
            imageUrl: String(item.imageUrl || '').trim(),
            productUrl: String(item.productUrl || '').trim(),
            active: item.active !== false,
          }));
      } else {
        const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length < 2) {
          throw new Error('Provide a CSV header row plus at least one product row.');
        }
        const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
        const idx = (names: string[]) => headers.findIndex((h) => names.includes(h));
        const nameIdx = idx(['name', 'title', 'product']);
        const priceIdx = idx(['price', 'regular_price']);
        const stockIdx = idx(['stock', 'quantity', 'qty']);
        const skuIdx = idx(['sku']);
        const catIdx = idx(['category']);
        const descIdx = idx(['description', 'details']);
        const kwIdx = idx(['keywords', 'tags']);
        if (nameIdx < 0 || priceIdx < 0) {
          throw new Error('CSV must include "name" and "price" columns.');
        }
        for (const line of lines.slice(1)) {
          const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
          const name = cols[nameIdx];
          if (!name) continue;
          parsedProducts.push({
            name,
            price: Number(cols[priceIdx]) || 0,
            stock: stockIdx >= 0 ? Math.max(0, Math.floor(Number(cols[stockIdx]) || 0)) : 0,
            sku: skuIdx >= 0 ? cols[skuIdx] || '' : '',
            category: catIdx >= 0 ? cols[catIdx] || 'General' : 'General',
            description: descIdx >= 0 ? cols[descIdx] || '' : '',
            keywords: kwIdx >= 0 ? splitCommaList(cols[kwIdx] || '') : [],
            currency: activeCurrency,
            active: true,
          });
        }
      }

      if (!parsedProducts.length) {
        throw new Error('No valid products found to import.');
      }

      const res = await importProducts.mutateAsync(
        parsedProducts.map((p) => ({
          name: p.name,
          sku: p.sku || '',
          category: p.category || 'General',
          price: p.price,
          salePrice: p.salePrice ?? null,
          currency: p.currency || activeCurrency,
          stock: p.stock,
          unit: p.unit || 'pcs',
          variants: p.variants || [],
          keywords: p.keywords || [],
          description: p.description || '',
          imageUrl: p.imageUrl || '',
          productUrl: p.productUrl || '',
          active: p.active !== false,
        }))
      );
      setImportModalOpen(false);
      setImportText('');
      pushToast({
        title: 'Products imported',
        description: `${res.created} added, ${res.updated} updated.`,
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Import failed',
        variant: 'error',
      });
    }
  };

  const handleExportOrdersCsv = () => {
    const header = [
      'Order ID',
      'Payment ID',
      'Date',
      'Source',
      'Channel',
      'Customer',
      'Mobile',
      'Address',
      'Items',
      'Subtotal',
      'Delivery Charge',
      'Total',
      'Currency',
      'Payment Method',
      'Payment Status',
      'Transaction Ref',
      'Order Status',
    ];
    const rows = orders.map((o) => [
      o.orderNumber,
      o.paymentId || '',
      o.createdAt,
      o.source,
      o.channel,
      o.customerName,
      o.customerPhone,
      o.deliveryAddress,
      o.items.map((i) => `${i.productName} x${i.quantity}`).join('; '),
      o.subtotal,
      o.deliveryCharge,
      o.total,
      o.currency,
      o.paymentMethod,
      getOrderPaymentStatusLabel(getOrderPaymentStatus(o)),
      o.paymentReference || '',
      o.status,
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="p-5 lg:p-6 max-w-7xl mx-auto">
        <TableSkeleton rows={5} />
      </div>
    );
  }

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Ecommerce Store & AI Orders
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Connect your online store catalog so AI finds products by keyword, quotes price and stock, and accepts orders from the inbox.
          </p>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900 shrink-0">
          <StatusIndicator
            tone={config?.enabled ? 'success' : 'neutral'}
            label={config?.enabled ? 'AI Store Active' : 'AI Store Paused'}
          />
          <Switch
            checked={Boolean(config?.enabled)}
            aria-label="Enable AI Ecommerce Support"
            onCheckedChange={async (enabled) => {
              await updateConfig.mutateAsync({ enabled });
              pushToast({ title: `AI Ecommerce Support ${enabled ? 'enabled' : 'paused'}` });
            }}
          />
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Products</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.activeProducts}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats.inStockCount} in stock
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Low Stock Alerts</p>
          <p className="mt-1.5 text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {stats.lowStockCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">5 units or fewer</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Orders</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {orders.length}
          </p>
          <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400 tabular-nums">
            {stats.aiOrders} captured by AI
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Order Volume</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.revenue.toLocaleString('en-US')} {activeCurrency}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Excludes cancelled</p>
        </div>
      </div>

      <UnderlineTabs
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'orders', label: `Orders (${orders.length})` },
          { id: 'products', label: `Products (${products.length})` },
          { id: 'payments', label: `Payments (${payments.length})` },
          { id: 'config', label: 'Store Configuration' },
        ]}
      />

      {/* ORDERS TAB — ORDER HISTORY TABLE */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
              <div className="relative flex-1 max-w-xs">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={orderSearch}
                  onChange={(e) => {
                    setOrderSearch(e.target.value);
                    setOrderPage(1);
                  }}
                  placeholder="Search order ID, payment ID, name, phone..."
                  className="pl-9 h-9"
                />
              </div>
              <Select
                value={orderStatusFilter}
                onChange={(e) => {
                  setOrderStatusFilter(e.target.value as 'all' | EcommerceOrderStatus);
                  setOrderPage(1);
                }}
                className="h-9 w-40"
              >
                <option value="all">All Order Status</option>
                {ORDER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
              <Select
                value={orderPaymentFilter}
                onChange={(e) => {
                  setOrderPaymentFilter(e.target.value as 'all' | EcommerceOrderPaymentStatus);
                  setOrderPage(1);
                }}
                className="h-9 w-44"
              >
                <option value="all">All Payment Status</option>
                {ORDER_PAYMENT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {getOrderPaymentStatusLabel(st)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {orders.length > 0 && (
                <Button variant="outline" size="sm" onClick={handleExportOrdersCsv}>
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </Button>
              )}
              <Button size="sm" onClick={openNewOrderModal}>
                <Plus className="h-3.5 w-3.5" />
                New Order
              </Button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            {filteredOrders.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <ShoppingBag className="h-9 w-9 mx-auto text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No orders in order history yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Confirmed orders from AI chat or manual creation appear here automatically with Order ID, details, Paid / Cash on Delivery payment history, and updated product stock.
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[920px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <th className="py-3 px-4">Order ID</th>
                        <th className="py-3 px-4">Customer</th>
                        <th className="py-3 px-4">Order Details</th>
                        <th className="py-3 px-4">Total</th>
                        <th className="py-3 px-4">Payment</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {paginatedOrders.map((order) => {
                        const payStatus = getOrderPaymentStatus(order);
                        return (
                          <tr
                            key={order.id}
                            onClick={() => setSelectedOrder(order)}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                          >
                            <td className="py-3 px-4">
                              <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {order.orderNumber}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {formatRelativeTime(order.createdAt)} ·{' '}
                                <span className="capitalize">
                                  {order.source === 'ai' ? 'AI' : 'Manual'}
                                </span>
                              </p>
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-medium text-slate-900 dark:text-slate-100">
                                {order.customerName}
                              </p>
                              <p className="text-xs text-slate-500 font-mono">{order.customerPhone}</p>
                            </td>
                            <td className="py-3 px-4">
                              <p className="text-xs text-slate-800 dark:text-slate-200 max-w-[230px] truncate">
                                {order.items.map((i) => `${i.productName} x${i.quantity}`).join(', ')}
                              </p>
                              <p className="text-[11px] text-slate-400 max-w-[230px] truncate">
                                {order.deliveryAddress}
                              </p>
                            </td>
                            <td className="py-3 px-4 font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {order.total.toLocaleString('en-US')} {order.currency}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex flex-col items-start gap-1">
                                <span
                                  className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${ORDER_PAYMENT_BADGE_CLASS[payStatus]}`}
                                >
                                  {getOrderPaymentStatusLabel(payStatus)}
                                </span>
                                <span className="text-[11px] text-slate-500 font-mono whitespace-nowrap">
                                  {order.paymentMethod}
                                  {order.paymentId ? ` · ${order.paymentId}` : ''}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE_CLASS[order.status]}`}
                                >
                                  {order.status}
                                </span>
                                {order.cancellationRequestedAt && order.status !== 'Cancelled' && (
                                  <span className="inline-flex rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                                    Cancel Pending (Yes/No)
                                  </span>
                                )}
                              </div>
                            </td>
                            <td
                              className="py-3 px-4 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteOrder.mutateAsync(order.id);
                                  pushToast({ title: 'Order deleted' });
                                }}
                                aria-label={`Delete ${order.orderNumber}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/60 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                  <span className="tabular-nums">
                    Showing <strong className="font-semibold text-slate-900 dark:text-slate-100">{orderPageStart + 1}</strong>–
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {Math.min(orderPageStart + ORDERS_PER_PAGE, filteredOrders.length)}
                    </strong>{' '}
                    of <strong className="font-semibold text-slate-900 dark:text-slate-100">{filteredOrders.length}</strong> orders
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safeOrderPage <= 1}
                      onClick={() => setOrderPage(safeOrderPage - 1)}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Previous
                    </Button>
                    <span className="px-2 tabular-nums text-slate-500">
                      {safeOrderPage} / {totalOrderPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safeOrderPage >= totalOrderPages}
                      onClick={() => setOrderPage(safeOrderPage + 1)}
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* PRODUCTS TAB */}
      {activeTab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 max-w-xs">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={productSearch}
                onChange={(e) => {
                  setProductSearch(e.target.value);
                  setProductPage(1);
                }}
                placeholder="Filter catalog by name, SKU..."
                className="pl-9 h-9"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {config?.platform && config.platform !== 'manual' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSyncWebsite}
                  disabled={syncProducts.isPending}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncProducts.isPending ? 'animate-spin' : ''}`} />
                  Sync Website
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handleSeedDemoProducts}
                disabled={seedDemoProducts.isPending}
              >
                <PackagePlus className="h-3.5 w-3.5" />
                {seedDemoProducts.isPending ? 'Loading...' : 'Load Demo Products'}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setImportModalOpen(true)}>
                <Upload className="h-3.5 w-3.5" />
                Import CSV / JSON
              </Button>
              <Button size="sm" onClick={openAddProduct}>
                <Plus className="h-3.5 w-3.5" />
                Add Product
              </Button>
            </div>
          </div>

          {/* Live AI Keyword Search Tester */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="flex-1">
                <Input
                  value={testQuery}
                  onChange={(e) => setTestQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleRunKeywordSearch();
                  }}
                  placeholder='Test inbox keyword search (e.g. "black hoodie er dam koto?" or "হুডি স্টক")'
                  className="h-9"
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRunKeywordSearch}
                disabled={testingSearch}
              >
                <Search className="h-3.5 w-3.5" />
                {testingSearch ? 'Searching...' : 'Test AI Search'}
              </Button>
            </div>
            {testResults !== null && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                {testResults.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No matching products found for "{testQuery}". Add relevant keywords or product names.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                      AI Matched {testResults.length} Product{testResults.length > 1 ? 's' : ''}
                    </p>
                    {testResults.map((m) => (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-xs py-1 border-b border-slate-200/70 last:border-b-0 dark:border-slate-800"
                      >
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {m.name} {m.sku ? `(${m.sku})` : ''}
                        </span>
                        <span className="tabular-nums text-slate-600 dark:text-slate-300">
                          {(m.salePrice || m.price).toLocaleString('en-US')} {m.currency} · Stock:{' '}
                          <strong>
                            {m.stock} {m.unit}
                          </strong>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            {filteredProducts.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <Package className="h-9 w-9 mx-auto text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No products in catalog yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Add products manually, import CSV/JSON, load sample demo products, or connect your WooCommerce / Shopify / Custom API store to sync live inventory.
                </p>
                {products.length === 0 && (
                  <div className="pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleSeedDemoProducts}
                      disabled={seedDemoProducts.isPending}
                    >
                      <PackagePlus className="h-3.5 w-3.5" />
                      {seedDemoProducts.isPending ? 'Loading...' : 'Load Demo Products'}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[760px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <th className="py-3 px-4">Product</th>
                        <th className="py-3 px-4">Category</th>
                        <th className="py-3 px-4">Price</th>
                        <th className="py-3 px-4">Stock</th>
                        <th className="py-3 px-4">Active</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                      {paginatedProducts.map((p) => (
                    <tr key={p.id} className={p.active ? '' : 'opacity-60'}>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {isSafeImageSrc(p.imageUrl) ? (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              className="h-10 w-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800 shrink-0">
                              <Package className="h-4 w-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[240px]">
                              {p.name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate max-w-[240px]">
                              {p.sku ? `SKU: ${p.sku}` : p.source}
                              {p.variants.length ? ` · ${p.variants.join(', ')}` : ''}
                            </p>
                            {isSafeHttpUrl(p.paymentUrl) && (
                              <a
                                href={p.paymentUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 max-w-[240px] truncate"
                              >
                                <Link2 className="h-3 w-3 shrink-0" />
                                Payment URL
                              </a>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {p.category}
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        {p.salePrice && p.salePrice > 0 && p.salePrice < p.price ? (
                          <div>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {p.salePrice.toLocaleString('en-US')} {p.currency}
                            </span>
                            <span className="ml-1.5 text-xs line-through text-slate-400">
                              {p.price.toLocaleString('en-US')}
                            </span>
                          </div>
                        ) : (
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {p.price.toLocaleString('en-US')} {p.currency}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-xs font-medium ${
                            p.stock <= 0
                              ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900'
                              : p.stock <= 5
                              ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900'
                          }`}
                        >
                          {p.stock <= 0 ? 'Out of stock' : `${p.stock} ${p.unit}`}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <Switch
                          checked={p.active}
                          aria-label={`Toggle ${p.name}`}
                          onCheckedChange={(active) => updateProduct.mutate({ id: p.id, active })}
                        />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditProduct(p)}
                            aria-label={`Edit ${p.name}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteProduct.mutateAsync(p.id);
                              pushToast({ title: 'Product deleted' });
                            }}
                            aria-label={`Delete ${p.name}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/60 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                  <span className="tabular-nums">
                    Showing <strong className="font-semibold text-slate-900 dark:text-slate-100">{productPageStart + 1}</strong>–
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {Math.min(productPageStart + PRODUCTS_PER_PAGE, filteredProducts.length)}
                    </strong>{' '}
                    of <strong className="font-semibold text-slate-900 dark:text-slate-100">{filteredProducts.length}</strong> products
                    <span className="ml-1.5 text-slate-400 dark:text-slate-500">({PRODUCTS_PER_PAGE} per page)</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safeProductPage <= 1}
                      onClick={() => setProductPage(safeProductPage - 1)}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Previous
                    </Button>
                    {productPageNumbers.map((item, idx) =>
                      item === 'ellipsis' ? (
                        <span key={`ellipsis-${idx}`} className="px-1.5 text-slate-400 select-none">
                          …
                        </span>
                      ) : (
                        <button
                          key={item}
                          type="button"
                          onClick={() => setProductPage(item)}
                          aria-label={`Page ${item}`}
                          aria-current={item === safeProductPage ? 'page' : undefined}
                          className={`h-8 min-w-8 rounded-lg px-2 text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                            item === safeProductPage
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          {item}
                        </button>
                      )
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safeProductPage >= totalProductPages}
                      onClick={() => setProductPage(safeProductPage + 1)}
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* PAYMENTS HISTORY TAB */}
      {activeTab === 'payments' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={paymentSearch}
                  onChange={(e) => setPaymentSearch(e.target.value)}
                  placeholder="Search by phone number, payment ID, or name..."
                  className="pl-9 h-9"
                />
              </div>
              <Select
                value={paymentMethodFilter}
                onChange={(e) =>
                  setPaymentMethodFilter(e.target.value as 'all' | EcommercePaymentMethod)
                }
                className="w-36 h-9"
              >
                <option value="all">All Methods</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
              <Select
                value={paymentStatusFilter}
                onChange={(e) =>
                  setPaymentStatusFilter(e.target.value as 'all' | EcommercePaymentRecordStatus)
                }
                className="w-36 h-9"
              >
                <option value="all">All Statuses</option>
                {PAYMENT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {config?.paymentApiUrl && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSyncPayments}
                  disabled={syncPayments.isPending}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncPayments.isPending ? 'animate-spin' : ''}`} />
                  Sync Payment API
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handleSeedDemoPayments}
                disabled={seedDemoPayments.isPending}
              >
                <CreditCard className="h-3.5 w-3.5" />
                {seedDemoPayments.isPending ? 'Loading...' : 'Load Demo Payments'}
              </Button>
              <Button size="sm" onClick={() => setPaymentModalOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Add Payment
              </Button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-x-auto">
            {filteredPayments.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <CreditCard className="h-9 w-9 mx-auto text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No matching payment records found
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Search by phone number (e.g. 01711223344), payment ID (e.g. PAY-BK-1001), or customer name, or load demo payments to test.
                </p>
                {payments.length === 0 && (
                  <div className="pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleSeedDemoPayments}
                      disabled={seedDemoPayments.isPending}
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      Load Demo Payments
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-3 px-4">Payment ID</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Phone</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredPayments.map((pay) => (
                    <tr
                      key={pay.id}
                      onClick={() => setSelectedPayment(pay)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <p className="font-semibold font-mono text-xs text-slate-900 dark:text-slate-100">
                          {pay.paymentId}
                        </p>
                        {pay.orderNumber && (
                          <p className="text-[11px] text-slate-500 font-mono">{pay.orderNumber}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {pay.customerName}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                        {pay.customerPhone}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {pay.method}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {pay.amount.toLocaleString('en-US')} {pay.currency}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${PAYMENT_STATUS_BADGE_CLASS[pay.status]}`}
                        >
                          {pay.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 tabular-nums">
                        {formatRelativeTime(pay.paidAt)}
                      </td>
                      <td
                        className="py-3 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={async () => {
                            await deletePayment.mutateAsync(pay.id);
                            pushToast({ title: `Deleted ${pay.paymentId}` });
                          }}
                          aria-label={`Delete ${pay.paymentId}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* STORE CONFIGURATION TAB */}
      {activeTab === 'config' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400">
                <Globe className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Website Connection & Checkout Rules
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Configure your store API for product sync, delivery fees, and automatic AI order handling.
                </p>
              </div>
            </div>
            {config?.lastSyncStatus && (
              <span className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                {config.lastSyncStatus}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Store Name</label>
              <Input
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="e.g. Dhaka Fashion House"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Website URL</label>
              <Input
                value={storeUrl}
                onChange={(e) => setStoreUrl(e.target.value)}
                placeholder="https://yourstore.com"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Platform / Catalog Source</label>
              <Select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as EcommercePlatform)}
              >
                <option value="manual">Manual Catalog / CSV / JSON Import</option>
                <option value="woocommerce">WooCommerce REST API</option>
                <option value="shopify">Shopify Admin API</option>
                <option value="custom">Custom JSON Products Endpoint</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Currency</label>
              <Input
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                placeholder="BDT"
              />
            </div>
          </div>

          {platform !== 'manual' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950 space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {platform === 'custom' ? 'Products JSON API URL' : 'Store API Base URL'}
                </label>
                <Input
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrl(e.target.value)}
                  placeholder={
                    platform === 'woocommerce'
                      ? 'https://yourstore.com'
                      : platform === 'shopify'
                      ? 'https://your-shop.myshopify.com'
                      : 'https://yourstore.com/api/products'
                  }
                />
                {isPrivateLanUrl(apiBaseUrl) && (
                  <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-300">
                    This is a private local-network URL. Cloud sync cannot reach private IPs directly—replace it with a public HTTPS URL (e.g. Cloudflare Tunnel or ngrok) to sync products online.
                  </p>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {platform === 'woocommerce'
                      ? 'Consumer Key'
                      : platform === 'shopify'
                      ? 'Admin API Access Token'
                      : 'Bearer API Key (Optional)'}
                  </label>
                  <Input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      config?.hasApiKey
                        ? `Saved (${config.maskedApiKey}) — leave blank to keep`
                        : 'Enter server-side API key'
                    }
                  />
                </div>
                {platform === 'woocommerce' && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Consumer Secret</label>
                    <Input
                      type="password"
                      value={apiSecretInput}
                      onChange={(e) => setApiSecretInput(e.target.value)}
                      placeholder={
                        config?.hasApiSecret
                          ? 'Saved — leave blank to keep'
                          : 'Enter WooCommerce consumer secret'
                      }
                    />
                  </div>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                API credentials are stored securely on the server only and never exposed back to the browser.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                Delivery Charge Inside Dhaka / City ({currency || 'BDT'})
              </label>
              <Input
                type="number"
                min={0}
                value={deliveryInside}
                onChange={(e) => setDeliveryInside(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Delivery Charge Outside Dhaka ({currency || 'BDT'})
              </label>
              <Input
                type="number"
                min={0}
                value={deliveryOutside}
                onChange={(e) => setDeliveryOutside(e.target.value)}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1">
                Advance Payment Number (bKash / Nagad / Rocket)
              </label>
              <Input
                value={advancePaymentNumber}
                onChange={(e) => setAdvancePaymentNumber(e.target.value)}
                placeholder="01870988047"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Whenever a customer asks about advance payment (অগ্রিম পেমেন্ট), AI automatically shares this phone number.
              </p>
            </div>
          </div>

          {/* Payment API Configuration */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
                  <CreditCard className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Payment API Configuration
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Connect a Payment History JSON endpoint to sync and search payments by phone number, payment ID, or customer name.
                  </p>
                </div>
              </div>
              {config?.lastPaymentSyncStatus && (
                <span className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  {config.lastPaymentSyncStatus}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Payment API URL</label>
                <Input
                  value={paymentApiUrl}
                  onChange={(e) => setPaymentApiUrl(e.target.value)}
                  placeholder="https://yourstore.com/api/payments"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Payment API Key / Bearer Token (Optional)
                </label>
                <Input
                  type="password"
                  value={paymentApiKeyInput}
                  onChange={(e) => setPaymentApiKeyInput(e.target.value)}
                  placeholder={
                    config?.hasPaymentApiKey
                      ? `Saved (${config.maskedPaymentApiKey}) — leave blank to keep`
                      : 'Enter server-side Payment API key'
                  }
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500">
                Payment API credentials stay on the server only and are never exposed to the browser.
              </p>
              {config?.paymentApiUrl && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSyncPayments}
                  disabled={syncPayments.isPending}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncPayments.isPending ? 'animate-spin' : ''}`} />
                  Sync Payment API
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3.5 py-3 dark:border-slate-800">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Cash on Delivery
                </p>
                <p className="text-[11px] text-slate-500">Allow COD orders</p>
              </div>
              <Switch checked={cashOnDelivery} onCheckedChange={setCashOnDelivery} />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3.5 py-3 dark:border-slate-800">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Auto-Confirm AI Orders
                </p>
                <p className="text-[11px] text-slate-500">Confirm instantly via AI</p>
              </div>
              <Switch checked={autoConfirmOrders} onCheckedChange={setAutoConfirmOrders} />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3.5 py-3 dark:border-slate-800">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Auto-Reduce Stock
                </p>
                <p className="text-[11px] text-slate-500">Sync stock on order/cancel</p>
              </div>
              <Switch checked={autoReduceStock} onCheckedChange={setAutoReduceStock} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            {platform !== 'manual' && (
              <Button
                variant="outline"
                onClick={handleSyncWebsite}
                disabled={syncProducts.isPending}
              >
                <RefreshCw className={`h-4 w-4 ${syncProducts.isPending ? 'animate-spin' : ''}`} />
                Sync Products Now
              </Button>
            )}
            <Button onClick={handleSaveConfig} disabled={updateConfig.isPending}>
              {updateConfig.isPending ? 'Saving...' : 'Save Configuration'}
            </Button>
          </div>
        </div>
      )}

      {/* ADD / EDIT PRODUCT DIALOG */}
      <Dialog
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        title={editingProductId ? 'Edit Product' : 'Add Product'}
        description="Add exact price, stock quantity, details, and Bengali/Banglish search keywords for AI replies."
      >
        <div className="space-y-3.5 max-h-[70vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Product Name *</label>
              <Input
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="e.g. Premium Black Hoodie"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">SKU</label>
              <Input value={pSku} onChange={(e) => setPSku(e.target.value)} placeholder="HD-BLK-01" />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Price ({activeCurrency}) *</label>
              <Input
                type="number"
                min={0}
                value={pPrice}
                onChange={(e) => setPPrice(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Sale Price</label>
              <Input
                type="number"
                min={0}
                value={pSalePrice}
                onChange={(e) => setPSalePrice(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Stock Qty *</label>
              <Input
                type="number"
                min={0}
                value={pStock}
                onChange={(e) => setPStock(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Unit</label>
              <Input value={pUnit} onChange={(e) => setPUnit(e.target.value)} placeholder="pcs" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Category</label>
              <Input value={pCategory} onChange={(e) => setPCategory(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Variants (comma separated)</label>
              <Input
                value={pVariants}
                onChange={(e) => setPVariants(e.target.value)}
                placeholder="M, L, XL, Black"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Search Keywords / Aliases (Bengali, Banglish, English)
            </label>
            <Input
              value={pKeywords}
              onChange={(e) => setPKeywords(e.target.value)}
              placeholder="hoodie, হুডি, kalo hoodie, winter jacket"
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              {isSafeImageSrc(pImageUrl) ? (
                <div className="relative h-16 w-16 shrink-0">
                  <img
                    src={pImageUrl}
                    alt={pName || 'Product preview'}
                    className="h-16 w-16 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => setPImageUrl('')}
                    aria-label="Remove product image"
                    className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white shadow hover:bg-rose-700 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-950">
                  <ImagePlus className="h-5 w-5" />
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-1.5">
                <label className="block text-xs font-medium">
                  Product Image (saved to database for AI inbox replies)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800">
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingImage ? 'Processing...' : 'Upload Image'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="hidden"
                      disabled={uploadingImage}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        void handleProductImageUpload(file);
                      }}
                    />
                  </label>
                  <span className="text-[11px] text-slate-500">JPG, PNG, WebP, or GIF</span>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Image URL</label>
                <Input
                  value={pImageUrl.startsWith('data:') ? '' : pImageUrl}
                  onChange={(e) => setPImageUrl(e.target.value)}
                  placeholder={
                    pImageUrl.startsWith('data:')
                      ? 'Uploaded image saved in database'
                      : 'https://...'
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Product Page URL</label>
                <Input
                  value={pProductUrl}
                  onChange={(e) => setPProductUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Product Payment URL</label>
              <Input
                value={pPaymentUrl}
                onChange={(e) => setPPaymentUrl(e.target.value)}
                placeholder="https://pay.yourstore.com/product/..."
              />
              <p className="mt-1 text-[11px] text-slate-500">
                When a customer asks to pay for this product, AI automatically replies with this payment URL.
              </p>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Product Details / Description</label>
            <Textarea
              value={pDescription}
              onChange={(e) => setPDescription(e.target.value)}
              placeholder="Material, warranty, sizing, delivery note..."
            />
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <Switch checked={pActive} onCheckedChange={setPActive} />
              Available for AI search & orders
            </label>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setProductModalOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleSaveProduct}
                disabled={createProduct.isPending || updateProduct.isPending}
              >
                {editingProductId ? 'Update Product' : 'Save Product'}
              </Button>
            </div>
          </div>
        </div>
      </Dialog>

      {/* IMPORT CSV / JSON DIALOG */}
      <Dialog
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Import Products (CSV or JSON)"
        description="Paste CSV (name,price,stock,sku,category,keywords,description) or a JSON product array."
      >
        <div className="space-y-4">
          <Textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={9}
            placeholder={'name,price,stock,sku,category,keywords\nBlack Hoodie,1450,25,HD-01,Apparel,"hoodie,হুডি"\nLeather Wallet,850,40,WL-02,Accessories,"wallet,মানিব্যাগ"'}
            className="font-mono text-xs"
          />
          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setImportModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleImportProducts}
              disabled={importProducts.isPending || !importText.trim()}
            >
              {importProducts.isPending ? 'Importing...' : 'Import Products'}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* ORDER DETAIL DRAWER */}
      <Drawer
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={selectedOrder ? `Order ${selectedOrder.orderNumber}` : 'Order Details'}
        description={
          selectedOrder
            ? `${selectedOrder.source === 'ai' ? 'AI-captured order' : 'Manual order'} · ${selectedOrder.channel}`
            : ''
        }
      >
        {selectedOrder && (
          <div className="p-6 space-y-5 overflow-y-auto flex-1">
            <div className="flex items-center justify-between gap-3">
              <span
                className={`inline-flex rounded border px-2.5 py-1 text-xs font-semibold ${STATUS_BADGE_CLASS[selectedOrder.status]}`}
              >
                {selectedOrder.status}
              </span>
              <Select
                value={selectedOrder.status}
                onChange={async (e) => {
                  const status = e.target.value as EcommerceOrderStatus;
                  const updated = await updateOrderStatus.mutateAsync({
                    id: selectedOrder.id,
                    status,
                  });
                  setSelectedOrder(updated);
                  pushToast({ title: `Order status updated to ${status}` });
                }}
                className="w-40 h-9"
              >
                {ORDER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
            </div>

            {selectedOrder.cancellationRequestedAt && selectedOrder.status !== 'Cancelled' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800/70 dark:bg-amber-950/40 space-y-3">
                <div>
                  <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    Cancellation Confirmation Pending
                  </p>
                  <p className="text-xs text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                    Customer requested to cancel this order. Confirm whether to cancel (Yes) or keep it active (No).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={updateOrderStatus.isPending}
                    onClick={async () => {
                      const updated = await updateOrderStatus.mutateAsync({
                        id: selectedOrder.id,
                        status: 'Cancelled',
                      });
                      setSelectedOrder(updated);
                      pushToast({ title: `Order ${selectedOrder.orderNumber} cancelled` });
                    }}
                  >
                    হ্যাঁ (Yes) — Cancel Order
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={updateCancelRequest.isPending}
                    onClick={async () => {
                      const updated = await updateCancelRequest.mutateAsync({
                        id: selectedOrder.id,
                        requested: false,
                      });
                      setSelectedOrder(updated);
                      pushToast({ title: 'Order kept active' });
                    }}
                  >
                    না (No) — Keep Order
                  </Button>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950 space-y-1.5 text-sm">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {selectedOrder.customerName}
              </p>
              <p className="text-xs font-mono text-slate-600 dark:text-slate-300">
                {selectedOrder.customerPhone}
              </p>
              {selectedOrder.customerEmail && (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {selectedOrder.customerEmail}
                </p>
              )}
              <p className="text-xs text-slate-700 dark:text-slate-300 pt-1">
                {selectedOrder.deliveryAddress}
                {selectedOrder.city ? `, ${selectedOrder.city}` : ''}
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Items</p>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {selectedOrder.items.map((it, idx) => (
                  <div
                    key={`${it.productId}_${idx}`}
                    className="p-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div>
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {it.productName}
                      </p>
                      <p className="text-xs text-slate-500">
                        Qty: {it.quantity}
                        {it.variant ? ` · ${it.variant}` : ''} · {it.unitPrice} {selectedOrder.currency} each
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {it.lineTotal.toLocaleString('en-US')} {selectedOrder.currency}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 text-sm border-t border-slate-200 dark:border-slate-800 pt-4">
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Subtotal</span>
                <span className="tabular-nums">
                  {selectedOrder.subtotal.toLocaleString('en-US')} {selectedOrder.currency}
                </span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Delivery Charge</span>
                <span className="tabular-nums">
                  {selectedOrder.deliveryCharge.toLocaleString('en-US')} {selectedOrder.currency}
                </span>
              </div>
              <div className="flex justify-between font-bold text-slate-900 dark:text-slate-100 text-base pt-1.5 border-t border-slate-100 dark:border-slate-800">
                <span>Total ({selectedOrder.paymentMethod})</span>
                <span className="tabular-nums">
                  {selectedOrder.total.toLocaleString('en-US')} {selectedOrder.currency}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Payment History Status
                  </p>
                  <p className="text-xs font-mono text-slate-700 dark:text-slate-300 mt-0.5">
                    {selectedOrder.paymentId || 'Auto-linked'} · {selectedOrder.paymentMethod}
                  </p>
                </div>
                <span
                  className={`inline-flex rounded border px-2.5 py-0.5 text-xs font-semibold ${ORDER_PAYMENT_BADGE_CLASS[getOrderPaymentStatus(selectedOrder)]}`}
                >
                  {getOrderPaymentStatusLabel(getOrderPaymentStatus(selectedOrder))}
                </span>
              </div>
              {selectedOrder.paymentReference && (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Ref / TrxID: <span className="font-mono font-medium">{selectedOrder.paymentReference}</span>
                </p>
              )}
              <div className="flex items-center gap-2">
                <Select
                  value={getOrderPaymentStatus(selectedOrder)}
                  onChange={async (e) => {
                    const paymentStatus = e.target.value as EcommerceOrderPaymentStatus;
                    const updated = await updateOrderPaymentStatus.mutateAsync({
                      id: selectedOrder.id,
                      paymentStatus,
                    });
                    setSelectedOrder(updated);
                    pushToast({
                      title: `Payment status updated to ${getOrderPaymentStatusLabel(paymentStatus)}`,
                    });
                  }}
                  className="h-8 flex-1 text-xs"
                >
                  {ORDER_PAYMENT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {getOrderPaymentStatusLabel(st)}
                    </option>
                  ))}
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPaymentSearch(selectedOrder.paymentId || selectedOrder.orderNumber);
                    setActiveTab('payments');
                    setSelectedOrder(null);
                  }}
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  Payment History
                </Button>
              </div>
            </div>

            {selectedOrder.note && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:border-amber-900 dark:text-amber-200">
                Note: {selectedOrder.note}
              </div>
            )}

            {selectedOrder.conversationId && (
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  setSelectedConversationId(selectedOrder.conversationId!);
                  setActiveSection('inbox');
                  setSelectedOrder(null);
                }}
              >
                <MessageSquareText className="h-4 w-4" />
                Open Inbox Conversation
                <ExternalLink className="h-3.5 w-3.5 ml-auto" />
              </Button>
            )}
          </div>
        )}
      </Drawer>

      {/* CREATE MANUAL ORDER DIALOG */}
      <Dialog
        open={orderModalOpen}
        onClose={() => setOrderModalOpen(false)}
        title="Confirm New Order"
        description="Creates an Order ID, records Paid or Cash on Delivery payment history, and updates product stock automatically."
      >
        <form onSubmit={handleCreateManualOrder} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Product *
              </label>
              <Select
                value={ordProductId}
                onChange={(e) => setOrdProductId(e.target.value)}
                required
              >
                <option value="">Select a product...</option>
                {products
                  .filter((p) => p.active)
                  .map((p) => (
                    <option key={p.id} value={p.id} disabled={p.stock <= 0}>
                      {p.name} — {(p.salePrice && p.salePrice > 0 ? p.salePrice : p.price).toLocaleString('en-US')}{' '}
                      {p.currency} (Stock: {p.stock} {p.unit})
                    </option>
                  ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Quantity *
              </label>
              <Input
                type="number"
                min="1"
                value={ordQty}
                onChange={(e) => setOrdQty(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Customer Name *
              </label>
              <Input
                value={ordName}
                onChange={(e) => setOrdName(e.target.value)}
                placeholder="Rahim Uddin"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Mobile Number *
              </label>
              <Input
                value={ordPhone}
                onChange={(e) => setOrdPhone(e.target.value)}
                placeholder="01712345678"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Delivery Address *
              </label>
              <Input
                value={ordAddress}
                onChange={(e) => setOrdAddress(e.target.value)}
                placeholder="House 12, Road 5, Dhanmondi"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                City
              </label>
              <Input
                value={ordCity}
                onChange={(e) => setOrdCity(e.target.value)}
                placeholder="Dhaka"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Payment Method
              </label>
              <Select
                value={ordPaymentMethod}
                onChange={(e) => {
                  const m = e.target.value as EcommercePaymentMethod;
                  setOrdPaymentMethod(m);
                  setOrdPaymentStatus(m === 'COD' ? 'COD' : 'Paid');
                }}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m === 'COD' ? 'Cash on Delivery (COD)' : m}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Payment Status
              </label>
              <Select
                value={ordPaymentStatus}
                onChange={(e) => setOrdPaymentStatus(e.target.value as EcommerceOrderPaymentStatus)}
              >
                <option value="COD">Cash on Delivery</option>
                <option value="Paid">Paid</option>
                <option value="Pending">Pending</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Variant (Optional)
              </label>
              <Input
                value={ordVariant}
                onChange={(e) => setOrdVariant(e.target.value)}
                placeholder="e.g. Black / L"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Transaction Ref / TrxID (Optional)
              </label>
              <Input
                value={ordPaymentRef}
                onChange={(e) => setOrdPaymentRef(e.target.value)}
                placeholder="bKash/Nagad TrxID"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Order Note (Optional)
              </label>
              <Input
                value={ordNote}
                onChange={(e) => setOrdNote(e.target.value)}
                placeholder="Call before delivery"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setOrderModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createOrder.isPending}>
              {createOrder.isPending ? 'Confirming...' : 'Confirm Order'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* ADD PAYMENT DIALOG */}
      <Dialog
        open={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        title="Add Payment Record"
        description="Log a customer payment transaction so it can be searched by phone number, payment ID, or name."
      >
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Payment ID / TrxID *</label>
              <Input
                value={payIdInput}
                onChange={(e) => setPayIdInput(e.target.value)}
                placeholder="e.g. PAY-BK-1009"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Order Number</label>
              <Input
                value={payOrderNum}
                onChange={(e) => setPayOrderNum(e.target.value)}
                placeholder="e.g. ORD-DEMO-109"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Customer Name *</label>
              <Input
                value={payName}
                onChange={(e) => setPayName(e.target.value)}
                placeholder="e.g. Karim Mia"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone Number *</label>
              <Input
                value={payPhone}
                onChange={(e) => setPayPhone(e.target.value)}
                placeholder="017XXXXXXXX"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Amount ({activeCurrency}) *</label>
              <Input
                type="number"
                min={0}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="1250"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Payment Method</label>
              <Select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as EcommercePaymentMethod)}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Status</label>
              <Select
                value={payStatus}
                onChange={(e) => setPayStatus(e.target.value as EcommercePaymentRecordStatus)}
              >
                {PAYMENT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Reference / Account</label>
              <Input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="Sent to 01870988047"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Note</label>
            <Input
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              placeholder="Optional payment note"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setPaymentModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleSaveManualPayment} disabled={createPayment.isPending}>
              {createPayment.isPending ? 'Saving...' : 'Save Payment'}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* PAYMENT DETAIL DRAWER */}
      <Drawer
        open={Boolean(selectedPayment)}
        onClose={() => setSelectedPayment(null)}
        title={selectedPayment ? `Payment ${selectedPayment.paymentId}` : 'Payment Details'}
        description={
          selectedPayment ? `${selectedPayment.method} · ${selectedPayment.source}` : ''
        }
      >
        {selectedPayment && (
          <div className="p-6 space-y-5 overflow-y-auto flex-1">
            <div className="flex items-center justify-between gap-3">
              <span
                className={`inline-flex rounded border px-2.5 py-1 text-xs font-semibold ${PAYMENT_STATUS_BADGE_CLASS[selectedPayment.status]}`}
              >
                {selectedPayment.status}
              </span>
              <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {selectedPayment.amount.toLocaleString('en-US')} {selectedPayment.currency}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950 space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-xs text-slate-500">Customer Name</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {selectedPayment.customerName}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-xs text-slate-500">Phone Number</span>
                <span className="font-mono text-xs text-slate-800 dark:text-slate-200">
                  {selectedPayment.customerPhone}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-xs text-slate-500">Payment ID</span>
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {selectedPayment.paymentId}
                </span>
              </div>
              {selectedPayment.orderNumber && (
                <div className="flex justify-between gap-2">
                  <span className="text-xs text-slate-500">Linked Order</span>
                  <span className="font-mono text-xs text-slate-800 dark:text-slate-200">
                    {selectedPayment.orderNumber}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-xs text-slate-500">Method</span>
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  {selectedPayment.method}
                </span>
              </div>
              {selectedPayment.reference && (
                <div className="flex justify-between gap-2">
                  <span className="text-xs text-slate-500">Reference</span>
                  <span className="text-xs text-slate-800 dark:text-slate-200 text-right">
                    {selectedPayment.reference}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-xs text-slate-500">Paid At</span>
                <span className="text-xs text-slate-600 dark:text-slate-300">
                  {new Date(selectedPayment.paidAt).toLocaleString()}
                </span>
              </div>
            </div>
            {selectedPayment.note && (
              <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                {selectedPayment.note}
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
