import dns from 'node:dns/promises';
import net from 'node:net';
import type {
  EcommerceConfig,
  EcommerceOrder,
  EcommercePaymentApiEntry,
  EcommercePaymentMethod,
  EcommercePaymentProvider,
  EcommercePaymentRecord,
  EcommercePaymentRecordStatus,
  EcommerceProduct,
} from '../types';

const BENGALI_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'is',
  'are',
  'what',
  'how',
  'much',
  'price',
  'cost',
  'rate',
  'available',
  'stock',
  'qty',
  'quantity',
  'have',
  'do',
  'you',
  'want',
  'to',
  'buy',
  'order',
  'please',
  'pls',
  'tell',
  'me',
  'about',
  'details',
  'detail',
  'info',
  'give',
  'send',
  'for',
  'of',
  'in',
  'on',
  'with',
  'this',
  'that',
  'it',
  'my',
  'i',
  'am',
  'need',
  'dam',
  'daam',
  'koto',
  'ache',
  'ase',
  'ace',
  'naki',
  'bhai',
  'vai',
  'vaiya',
  'apu',
  'eta',
  'eita',
  'ota',
  'oi',
  'ei',
  'er',
  'ta',
  'ti',
  'kinte',
  'chay',
  'chai',
  'nite',
  'nibo',
  'korbo',
  'korte',
  'diben',
  'den',
  'lagbe',
  'product',
  'products',
  'item',
  'items',
  'ki',
  'kemon',
  'bistarito',
  'দাম',
  'কত',
  'আছে',
  'নাকি',
  'চাই',
  'কিনতে',
  'নিতে',
  'অর্ডার',
  'করব',
  'করতে',
  'ভাই',
  'ভাইয়া',
  'আপু',
  'এটা',
  'এইটা',
  'ওটা',
  'এর',
  'টা',
  'টি',
  'পণ্য',
  'প্রোডাক্ট',
  'স্টক',
  'কোয়ান্টিটি',
  'বিবরণ',
  'দিন',
  'দেন',
  'লাগবে',
  'প্লিজ',
  'হ্যালো',
  'আসসালামু',
  'আলাইকুম',
]);

export function normalizeSearchText(raw: string): string {
  return (raw || '')
    .replace(/[০-৯]/g, (d) => BENGALI_DIGITS[d] || d)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s\-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractSearchTokens(raw: string): string[] {
  const normalized = normalizeSearchText(raw);
  if (!normalized) return [];
  const rawTokens = normalized.split(' ').filter((t) => t.length >= 2);
  const meaningful = rawTokens.filter((t) => !STOP_WORDS.has(t));
  return Array.from(new Set(meaningful.length > 0 ? meaningful : rawTokens));
}

export function sanitizeHttpUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

const SAFE_IMAGE_DATA_URI_RX = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_PRODUCT_IMAGE_DATA_URI_LEN = 2_400_000;

export function sanitizeProductImageUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) {
    if (
      trimmed.length <= MAX_PRODUCT_IMAGE_DATA_URI_LEN &&
      SAFE_IMAGE_DATA_URI_RX.test(trimmed)
    ) {
      return trimmed;
    }
    return '';
  }
  return sanitizeHttpUrl(trimmed);
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '0:0:0:0:0:0:0:1') return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(normalized.slice(7));
  }
  if (net.isIPv6(normalized)) {
    return (
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80:') ||
      normalized === '::'
    );
  }
  const parts = normalized.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export async function assertSafeExternalStoreUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Enter a valid store API URL starting with https:// or http://.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Store API URL must use https:// or http://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Local or internal store URLs are not allowed.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private or reserved IP addresses are not allowed for store sync.');
    }
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (!resolved.length) {
    throw new Error(`Could not resolve store domain "${host}". Check your URL and try again.`);
  }
  for (const addr of resolved) {
    if (isPrivateOrReservedIp(addr.address)) {
      throw new Error('Store URL resolves to a private/internal network address and is blocked.');
    }
  }
  return parsed;
}

export interface ProductSearchResult {
  matches: Array<EcommerceProduct & { score: number }>;
  catalogSample: EcommerceProduct[];
  tokens: string[];
  totalActive: number;
}

export function searchProductsByKeyword(
  products: EcommerceProduct[],
  queryText: string,
  limit = 8
): ProductSearchResult {
  const activeProducts = products.filter((p) => p.active);
  const normalizedQuery = normalizeSearchText(queryText);
  const tokens = extractSearchTokens(queryText);

  if (!normalizedQuery || activeProducts.length === 0) {
    return {
      matches: [],
      catalogSample: activeProducts.slice(0, 12),
      tokens,
      totalActive: activeProducts.length,
    };
  }

  const scored: Array<EcommerceProduct & { score: number }> = [];
  for (const prod of activeProducts) {
    const nameNorm = normalizeSearchText(prod.name);
    const skuNorm = normalizeSearchText(prod.sku);
    const catNorm = normalizeSearchText(prod.category);
    const descNorm = normalizeSearchText(prod.description);
    const keywordsNorm = prod.keywords.map(normalizeSearchText).filter(Boolean);
    const variantsNorm = prod.variants.map(normalizeSearchText).filter(Boolean);

    let score = 0;

    if (nameNorm && normalizedQuery.includes(nameNorm)) score += 12;
    if (skuNorm && normalizedQuery.includes(skuNorm)) score += 14;
    for (const kw of keywordsNorm) {
      if (kw.length >= 2 && normalizedQuery.includes(kw)) score += 9;
    }

    for (const tok of tokens) {
      if (skuNorm && skuNorm === tok) score += 12;
      else if (skuNorm && skuNorm.includes(tok)) score += 6;

      if (nameNorm && nameNorm.includes(tok)) score += 6;
      if (keywordsNorm.some((kw) => kw.includes(tok))) score += 5;
      if (variantsNorm.some((v) => v.includes(tok))) score += 4;
      if (catNorm && catNorm.includes(tok)) score += 3;
      if (descNorm && descNorm.includes(tok)) score += 1.5;
    }

    if (score > 0) {
      scored.push({ ...prod, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.stock > 0 ? 1 : 0) - (a.stock > 0 ? 1 : 0);
  });

  return {
    matches: scored.slice(0, limit),
    catalogSample: activeProducts.slice(0, 12),
    tokens,
    totalActive: activeProducts.length,
  };
}

function stripHtml(html: string): string {
  return (html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function toSafeNumber(val: unknown, fallback = 0): number {
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

export async function fetchProductsFromStore(
  config: EcommerceConfig
): Promise<Array<Omit<EcommerceProduct, 'id' | 'updatedAt'>>> {
  const baseUrlRaw = (config.apiBaseUrl || config.storeUrl || '').trim();
  if (!baseUrlRaw) {
    throw new Error('Configure your Website / API Base URL first before syncing products.');
  }
  const safeBase = await assertSafeExternalStoreUrl(baseUrlRaw);
  const baseStr = safeBase.toString().replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    let targetUrl: URL;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'RelayDesk-Ecommerce-Sync/1.0',
    };

    if (config.platform === 'woocommerce') {
      targetUrl = new URL(`${baseStr}/wp-json/wc/v3/products?per_page=100`);
      if (config.apiKey && config.apiSecret) {
        const basic = Buffer.from(`${config.apiKey}:${config.apiSecret}`, 'utf8').toString('base64');
        headers.Authorization = `Basic ${basic}`;
      }
    } else if (config.platform === 'shopify') {
      targetUrl = new URL(`${baseStr}/admin/api/2024-10/products.json?limit=100`);
      if (config.apiKey) {
        headers['X-Shopify-Access-Token'] = config.apiKey;
      }
    } else {
      targetUrl = safeBase;
      if (config.apiKey) {
        headers.Authorization = `Bearer ${config.apiKey}`;
      }
    }

    await assertSafeExternalStoreUrl(targetUrl.toString());

    const resp = await fetch(targetUrl.toString(), {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`Store API returned HTTP ${resp.status}. Verify your URL and API credentials.`);
    }

    const rawText = await resp.text();
    if (rawText.length > 5 * 1024 * 1024) {
      throw new Error('Store API response exceeded the 5 MB safety limit.');
    }
    const payload = JSON.parse(rawText) as unknown;

    const extractArray = (data: unknown): Record<string, any>[] => {
      if (Array.isArray(data)) return data.filter((item) => item && typeof item === 'object');
      if (data && typeof data === 'object') {
        const obj = data as Record<string, any>;
        for (const key of ['products', 'items', 'data', 'results']) {
          if (Array.isArray(obj[key])) {
            return obj[key].filter((item: unknown) => item && typeof item === 'object');
          }
        }
      }
      return [];
    };

    const records = extractArray(payload);
    if (!records.length) {
      throw new Error('No products were found in the store API response.');
    }

    const mapped: Array<Omit<EcommerceProduct, 'id' | 'updatedAt'>> = [];
    for (const r of records.slice(0, 500)) {
      if (config.platform === 'shopify') {
        const firstVariant = Array.isArray(r.variants) ? r.variants[0] : {};
        const variantsList = Array.isArray(r.variants)
          ? r.variants
              .map((v: any) => String(v?.title || '').trim())
              .filter((t: string) => t && t !== 'Default Title')
          : [];
        const totalStock = Array.isArray(r.variants)
          ? r.variants.reduce((sum: number, v: any) => sum + toSafeNumber(v?.inventory_quantity, 0), 0)
          : toSafeNumber(r.stock, 0);
        const name = String(r.title || r.name || '').trim();
        if (!name) continue;
        mapped.push({
          externalId: r.id ? `shopify_${String(r.id)}` : undefined,
          sku: String(firstVariant?.sku || '').trim(),
          name: name.slice(0, 180),
          description: stripHtml(String(r.body_html || r.description || '')).slice(0, 1200),
          category: String(r.product_type || 'General').trim() || 'General',
          price: toSafeNumber(firstVariant?.compare_at_price || firstVariant?.price, 0),
          salePrice:
            firstVariant?.compare_at_price &&
            toSafeNumber(firstVariant?.price, 0) < toSafeNumber(firstVariant?.compare_at_price, 0)
              ? toSafeNumber(firstVariant?.price, 0)
              : null,
          currency: config.currency || 'BDT',
          stock: Math.floor(totalStock),
          unit: 'pcs',
          variants: variantsList.slice(0, 20),
          imageUrl: sanitizeProductImageUrl(r.image?.src || r.images?.[0]?.src),
          productUrl: sanitizeHttpUrl(
            config.storeUrl && r.handle
              ? `${config.storeUrl.replace(/\/+$/, '')}/products/${r.handle}`
              : ''
          ),
          paymentUrl: sanitizeHttpUrl(
            String(
              r.paymentUrl ||
                r.payment_url ||
                r.checkoutUrl ||
                r.checkout_url ||
                r.payUrl ||
                r.pay_url ||
                ''
            )
          ),
          keywords: String(r.tags || '')
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 20),
          active: r.status ? String(r.status).toLowerCase() === 'active' : true,
          source: 'sync',
        });
        continue;
      }

      // WooCommerce or Custom JSON API
      const name = String(r.name || r.title || '').trim();
      if (!name) continue;
      const regularPrice = toSafeNumber(r.regular_price ?? r.price, 0);
      const salePriceRaw = r.sale_price ?? r.salePrice ?? r.discount_price;
      const salePriceNum =
        salePriceRaw !== undefined && salePriceRaw !== null && String(salePriceRaw).trim() !== ''
          ? toSafeNumber(salePriceRaw, 0)
          : null;
      const rawStock =
        r.stock_quantity ?? r.stock ?? r.quantity ?? r.inventory_quantity ?? r.qty;
      const inStockFlag =
        r.stock_status === 'outofstock' || r.inStock === false || r.in_stock === false;
      const stock =
        rawStock !== undefined && rawStock !== null && String(rawStock).trim() !== ''
          ? Math.floor(toSafeNumber(rawStock, 0))
          : inStockFlag
          ? 0
          : 10;
      const categories = Array.isArray(r.categories)
        ? r.categories.map((c: any) => String(c?.name || c || '').trim()).filter(Boolean)
        : [];
      const imageCandidate =
        typeof r.image === 'string'
          ? r.image
          : r.image?.src || r.thumbnail || (Array.isArray(r.images) ? r.images[0]?.src || r.images[0] : '');
      const rawKeywords = Array.isArray(r.keywords)
        ? r.keywords.map((k: any) => String(k).trim()).filter(Boolean)
        : Array.isArray(r.tags)
        ? r.tags.map((t: any) => String(t?.name || t || '').trim()).filter(Boolean)
        : [];
      const rawVariants = Array.isArray(r.variants)
        ? r.variants.map((v: any) => String(v?.name || v?.title || v || '').trim()).filter(Boolean)
        : [];

      mapped.push({
        externalId: r.id ? `${config.platform}_${String(r.id)}` : undefined,
        sku: String(r.sku || '').trim(),
        name: name.slice(0, 180),
        description: stripHtml(String(r.short_description || r.description || '')).slice(0, 1200),
        category: String(r.category || categories[0] || 'General').trim() || 'General',
        price: regularPrice > 0 ? regularPrice : toSafeNumber(r.price, 0),
        salePrice:
          salePriceNum !== null && salePriceNum > 0 && salePriceNum < regularPrice
            ? salePriceNum
            : null,
        currency: String(r.currency || config.currency || 'BDT').trim() || 'BDT',
        stock,
        unit: String(r.unit || 'pcs').trim() || 'pcs',
        variants: rawVariants.slice(0, 20),
        imageUrl: sanitizeProductImageUrl(typeof imageCandidate === 'string' ? imageCandidate : ''),
        productUrl: sanitizeHttpUrl(String(r.permalink || r.url || r.productUrl || '')),
        paymentUrl: sanitizeHttpUrl(
          String(
            r.paymentUrl ||
              r.payment_url ||
              r.checkoutUrl ||
              r.checkout_url ||
              r.payUrl ||
              r.pay_url ||
              ''
          )
        ),
        keywords: rawKeywords.slice(0, 20),
        active: r.status ? String(r.status).toLowerCase() !== 'draft' : r.active !== false,
        source: 'sync',
      });
    }

    return mapped;
  } finally {
    clearTimeout(timer);
  }
}

export function formatProductsForAiPrompt(
  result: ProductSearchResult,
  currency: string
): string {
  const list = result.matches.length > 0 ? result.matches : result.catalogSample;
  if (!list.length) {
    return 'No products configured in the ecommerce catalog yet.';
  }
  const heading =
    result.matches.length > 0
      ? `Matched Products for customer query (${result.matches.length} found out of ${result.totalActive} active products):`
      : `Available Store Catalog Sample (${list.length} of ${result.totalActive} active products):`;

  const lines = list.map((p) => {
    const effectivePrice =
      p.salePrice !== undefined && p.salePrice !== null && p.salePrice > 0 && p.salePrice < p.price
        ? `${p.salePrice} ${p.currency || currency} (Regular price: ${p.price} ${p.currency || currency})`
        : `${p.price} ${p.currency || currency}`;
    const stockLabel =
      p.stock > 0 ? `IN STOCK (${p.stock} ${p.unit || 'pcs'} available)` : 'OUT OF STOCK (0 available)';
    const parts = [
      `ID: ${p.id}`,
      `Name: ${p.name}`,
      p.sku ? `SKU: ${p.sku}` : '',
      `Price: ${effectivePrice}`,
      `Stock: ${stockLabel}`,
      p.category ? `Category: ${p.category}` : '',
      p.variants.length ? `Variants: ${p.variants.join(', ')}` : '',
      p.description ? `Details: ${p.description.slice(0, 320)}` : '',
      p.imageUrl
        ? p.imageUrl.startsWith('data:')
          ? 'Image Available: YES (stored in database — send via image attachment when asked)'
          : `Image URL: ${p.imageUrl}`
        : '',
      p.productUrl ? `Product URL: ${p.productUrl}` : '',
      p.paymentUrl ? `Payment URL: ${p.paymentUrl}` : '',
    ].filter(Boolean);
    return `- ${parts.join(' | ')}`;
  });

  return `${heading}\n${lines.join('\n')}`;
}

export function formatOrderConfirmationText(params: {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  items: Array<{ productName: string; quantity: number; variant?: string; unitPrice: number; lineTotal: number }>;
  subtotal: number;
  deliveryCharge: number;
  total: number;
  currency: string;
  paymentMethod: string;
  paymentStatus?: string;
  paymentId?: string;
  paymentReference?: string;
  status: string;
  isBengali: boolean;
}): string {
  const {
    orderNumber,
    customerName,
    customerPhone,
    deliveryAddress,
    items,
    subtotal,
    deliveryCharge,
    total,
    currency,
    paymentMethod,
    paymentStatus,
    paymentId,
    paymentReference,
    status,
    isBengali,
  } = params;

  const isCod = paymentStatus === 'COD' || (paymentMethod === 'COD' && paymentStatus !== 'Paid');
  const paymentMethodLabel = isBengali
    ? paymentMethod === 'COD'
      ? 'ক্যাশ অন ডেলিভারি (Cash on Delivery)'
      : paymentMethod
    : paymentMethod === 'COD'
    ? 'Cash on Delivery (COD)'
    : paymentMethod;
  const paymentStatusLabel = isBengali
    ? paymentStatus === 'Paid'
      ? 'পরিশোধিত (Paid)'
      : paymentStatus === 'Refunded'
      ? 'রিফান্ড করা হয়েছে (Refunded)'
      : isCod
      ? 'ক্যাশ অন ডেলিভারি (ডেলিভারির সময় পরিশোধ)'
      : 'অপেক্ষমাণ (Pending)'
    : paymentStatus === 'Paid'
    ? 'Paid'
    : paymentStatus === 'Refunded'
    ? 'Refunded'
    : isCod
    ? 'Cash on Delivery (pay upon delivery)'
    : 'Pending';

  const itemLines = items.map(
    (i) =>
      `- ${i.productName}${i.variant ? ` (${i.variant})` : ''} x ${i.quantity} (${i.unitPrice} ${currency} each) = ${i.lineTotal} ${currency}`
  );

  if (isBengali) {
    return [
      `অর্ডার কনফার্মেশন (${status})`,
      `অর্ডার আইডি: ${orderNumber}`,
      ...(paymentId ? [`পেমেন্ট আইডি: ${paymentId}`] : []),
      `নাম: ${customerName}`,
      `মোবাইল: ${customerPhone}`,
      `ডেলিভারি ঠিকানা: ${deliveryAddress}`,
      'অর্ডারের বিবরণ:',
      ...itemLines,
      `পণ্যের মূল্য: ${subtotal} ${currency}`,
      `ডেলিভারি চার্জ: ${deliveryCharge} ${currency}`,
      `সর্বমোট: ${total} ${currency}`,
      `পেমেন্ট মাধ্যম: ${paymentMethodLabel}`,
      `পেমেন্ট স্ট্যাটাস: ${paymentStatusLabel}`,
      ...(paymentReference ? [`ট্রানজেকশন রেফারেন্স: ${paymentReference}`] : []),
      `আপনার অর্ডারটি আমাদের অর্ডার হিস্টোরিতে সংরক্ষণ করা হয়েছে এবং প্রোডাক্টের স্টক আপডেট করা হয়েছে।`,
    ].join('\n');
  }

  return [
    `Order Confirmation (${status})`,
    `Order ID: ${orderNumber}`,
    ...(paymentId ? [`Payment ID: ${paymentId}`] : []),
    `Customer: ${customerName}`,
    `Mobile: ${customerPhone}`,
    `Delivery Address: ${deliveryAddress}`,
    'Order Details:',
    ...itemLines,
    `Subtotal: ${subtotal} ${currency}`,
    `Delivery Charge: ${deliveryCharge} ${currency}`,
    `Total: ${total} ${currency}`,
    `Payment Method: ${paymentMethodLabel}`,
    `Payment Status: ${paymentStatusLabel}`,
    ...(paymentReference ? [`Transaction Ref: ${paymentReference}`] : []),
    `Your order has been saved to our order history and product stock has been updated.`,
  ].join('\n');
}

export function searchPaymentsByQuery(
  payments: EcommercePaymentRecord[],
  rawQuery: string,
  limit = 25
): EcommercePaymentRecord[] {
  const q = normalizeSearchText(rawQuery);
  if (!q) return payments.slice(0, limit);
  const qDigits = q.replace(/\D/g, '');
  const tokens = q.split(' ').filter(Boolean);

  const scored: Array<{ record: EcommercePaymentRecord; score: number }> = [];
  for (const p of payments) {
    const pid = (p.paymentId || '').toLowerCase();
    const orderNum = (p.orderNumber || '').toLowerCase();
    const name = normalizeSearchText(p.customerName);
    const phoneDigits = (p.customerPhone || '').replace(/\D/g, '');
    const method = (p.method || '').toLowerCase();
    const ref = (p.reference || '').toLowerCase();
    const note = normalizeSearchText(p.note || '');
    const status = (p.status || '').toLowerCase();

    let score = 0;
    const rawTrim = rawQuery.trim().toLowerCase();
    if (pid === rawTrim) score += 40;
    else if (pid && (pid.includes(rawTrim) || pid.replace(/[^a-z0-9]/g, '').includes(q.replace(/[^a-z0-9]/g, '')))) {
      score += 24;
    }
    if (orderNum && (orderNum === rawTrim || orderNum.includes(rawTrim))) score += 20;
    if (qDigits.length >= 4 && phoneDigits) {
      if (phoneDigits === qDigits) score += 35;
      else if (phoneDigits.endsWith(qDigits) || phoneDigits.includes(qDigits)) score += 22;
    }
    if (name && name === q) score += 28;
    else if (name && name.includes(q)) score += 16;

    for (const tok of tokens) {
      if (tok.length < 2) continue;
      if (pid.includes(tok)) score += 10;
      if (orderNum.includes(tok)) score += 8;
      if (name.includes(tok)) score += 8;
      if (phoneDigits.includes(tok.replace(/\D/g, '')) && /\d{4,}/.test(tok)) score += 12;
      if (method.includes(tok)) score += 4;
      if (status.includes(tok)) score += 3;
      if (ref.includes(tok)) score += 4;
      if (note.includes(tok)) score += 2;
    }

    if (score > 0) {
      scored.push({ record: p, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return new Date(b.record.paidAt).getTime() - new Date(a.record.paidAt).getTime();
  });

  return scored.slice(0, limit).map((s) => s.record);
}

const VALID_PAYMENT_METHODS: EcommercePaymentMethod[] = [
  'COD',
  'bKash',
  'Nagad',
  'Rocket',
  'Card',
  'Bank',
  'Other',
];

function defaultMethodForProvider(
  provider?: EcommercePaymentProvider
): EcommercePaymentMethod {
  if (provider === 'bkash') return 'bKash';
  if (provider === 'nagad') return 'Nagad';
  if (provider === 'bank') return 'Bank';
  if (provider === 'ssl') return 'Card';
  return 'Other';
}

function providerDisplayLabel(provider?: EcommercePaymentProvider): string {
  if (provider === 'ssl') return 'SSLCommerz';
  if (provider === 'bkash') return 'bKash';
  if (provider === 'nagad') return 'Nagad';
  if (provider === 'bank') return 'Bank';
  return 'Payment API';
}

function normalizePaymentMethod(
  raw: unknown,
  fallbackMethod: EcommercePaymentMethod = 'Other'
): EcommercePaymentMethod {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return fallbackMethod;
  if (s.includes('bkash') || s.includes('b-kash')) return 'bKash';
  if (s.includes('nagad') || s.includes('nagod')) return 'Nagad';
  if (s.includes('rocket') || s.includes('dbbl')) return 'Rocket';
  if (
    s.includes('ssl') ||
    s.includes('card') ||
    s.includes('visa') ||
    s.includes('master') ||
    s.includes('amex')
  ) {
    return 'Card';
  }
  if (s.includes('bank') || s.includes('transfer') || s.includes('eft') || s.includes('npsb')) {
    return 'Bank';
  }
  if (s.includes('cod') || s.includes('cash')) return 'COD';
  const exact = VALID_PAYMENT_METHODS.find((m) => m.toLowerCase() === s);
  return exact || fallbackMethod;
}

function normalizePaymentStatus(raw: unknown): EcommercePaymentRecordStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('refund')) return 'Refunded';
  if (
    s.includes('fail') ||
    s.includes('cancel') ||
    s.includes('reject') ||
    s.includes('invalid') ||
    s.includes('expired') ||
    s.includes('unattempted')
  ) {
    return 'Failed';
  }
  if (s.includes('pend') || s.includes('hold') || s.includes('process')) return 'Pending';
  return 'Paid';
}

function redactSecretsFromText(text: string, secrets: string[]): string {
  let clean = text;
  for (const s of secrets) {
    const trimmed = s.trim();
    if (trimmed.length >= 4) {
      clean = clean.split(trimmed).join('[redacted]');
    }
  }
  return clean;
}

function isSslCommerzHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'sslcommerz.com' || host.endsWith('.sslcommerz.com');
}

function getSslCommerzEnvLabel(hostname: string): 'Sandbox' | 'Live' {
  return hostname.toLowerCase().includes('sandbox') ? 'Sandbox' : 'Live';
}

function getSslCommerzApiOrigin(safeUrl: URL): string {
  const host = safeUrl.hostname.toLowerCase();
  if (host === 'sslcommerz.com' || host === 'www.sslcommerz.com') {
    return 'https://securepay.sslcommerz.com';
  }
  return safeUrl.origin;
}

export interface EndpointSyncOutcome {
  records: Array<Omit<EcommercePaymentRecord, 'id' | 'createdAt' | 'updatedAt'>>;
  verifiedConnection?: boolean;
  statusMessage?: string;
}

function mapRawPaymentRecords(
  records: Record<string, any>[],
  endpoint: Pick<EcommercePaymentApiEntry, 'provider' | 'label'>,
  defaultCurrency: string
): Array<Omit<EcommercePaymentRecord, 'id' | 'createdAt' | 'updatedAt'>> {
  const displayName = endpoint.label?.trim() || providerDisplayLabel(endpoint.provider);
  const fallbackMethod = defaultMethodForProvider(endpoint.provider);
  const nowIso = new Date().toISOString();
  const mapped: Array<Omit<EcommercePaymentRecord, 'id' | 'createdAt' | 'updatedAt'>> = [];
  for (const r of records.slice(0, 500)) {
    const paymentId = String(
      r.paymentId ||
        r.payment_id ||
        r.transactionId ||
        r.transaction_id ||
        r.tran_id ||
        r.val_id ||
        r.trxId ||
        r.trx_id ||
        r.id ||
        ''
    ).trim();
    const customerPhone = String(
      r.customerPhone ||
        r.phone ||
        r.mobile ||
        r.senderNumber ||
        r.sender_number ||
        r.cus_phone ||
        ''
    ).trim();
    const customerName = String(
      r.customerName ||
        r.customer_name ||
        r.name ||
        r.payer ||
        r.cus_name ||
        'Customer'
    ).trim();
    if (!paymentId && !customerPhone) continue;
    const rawNote = String(r.note || r.description || '').trim();
    const taggedNote = rawNote || (endpoint.provider ? `Synced via ${displayName}` : '');
    mapped.push({
      paymentId: (paymentId || `PAY-${Date.now()}`).slice(0, 80),
      orderNumber: String(r.orderNumber || r.order_number || r.orderId || r.invoice || '')
        .trim()
        .slice(0, 80),
      customerName: customerName.slice(0, 120),
      customerPhone: customerPhone.slice(0, 40),
      amount: toSafeNumber(r.amount ?? r.total ?? r.store_amount, 0),
      currency: String(r.currency || defaultCurrency || 'BDT').trim().slice(0, 10) || 'BDT',
      method: normalizePaymentMethod(
        r.method || r.paymentMethod || r.gateway || r.card_type,
        fallbackMethod
      ),
      status: normalizePaymentStatus(r.status || r.paymentStatus || r.tran_status),
      reference: String(
        r.reference || r.receiver || r.account || r.bank_tran_id || r.card_issuer || ''
      )
        .trim()
        .slice(0, 160),
      note: taggedNote.slice(0, 300),
      source: 'sync',
      paidAt: String(r.paidAt || r.paid_at || r.tran_date || r.date || r.createdAt || nowIso),
    });
  }
  return mapped;
}

async function fetchJsonSafe(
  targetUrl: URL,
  headers: Record<string, string>,
  displayName: string,
  provider: EcommercePaymentProvider | undefined,
  secretsToRedact: string[],
  timeoutMs = 12000
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let resp: Response;
    try {
      resp = await fetch(targetUrl.toString(), {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: controller.signal,
      });
    } catch (fetchErr) {
      const errMsg = fetchErr instanceof Error ? fetchErr.message : '';
      if (fetchErr instanceof Error && fetchErr.name === 'AbortError') {
        throw new Error(`${displayName} timed out after ${Math.round(timeoutMs / 1000)} seconds. Verify the endpoint is reachable.`);
      }
      if (/redirect/i.test(errMsg)) {
        throw new Error(
          `${displayName} redirected instead of returning JSON. Use the final direct JSON API URL (not a login or web page URL).`
        );
      }
      throw new Error(
        `Could not connect to ${displayName}. Check that the URL is correct and publicly accessible.`
      );
    }

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    const rawText = await resp.text();
    if (rawText.length > 5 * 1024 * 1024) {
      throw new Error(`${displayName} response exceeded the 5 MB safety limit.`);
    }

    const trimmed = rawText.trimStart();
    const looksLikeHtmlOrXml =
      /^<!doctype\s+html/i.test(trimmed) ||
      /^<html[\s>]/i.test(trimmed) ||
      /^<\?xml/i.test(trimmed) ||
      trimmed.startsWith('<') ||
      contentType.includes('text/html');

    if (!resp.ok) {
      if (looksLikeHtmlOrXml) {
        throw new Error(
          `${displayName} returned HTTP ${resp.status} with an HTML page. Verify the API URL and credentials.`
        );
      }
      throw new Error(`${displayName} returned HTTP ${resp.status}. Verify the URL and credentials.`);
    }

    if (looksLikeHtmlOrXml) {
      if (provider === 'ssl' || isSslCommerzHost(targetUrl.hostname)) {
        throw new Error(
          'SSLCommerz returned an HTML page instead of JSON. Verify your Store ID, Store Password, and that you are using sandbox.sslcommerz.com or securepay.sslcommerz.com.'
        );
      }
      throw new Error(
        `${displayName} returned an HTML page instead of JSON. Make sure the URL points to a JSON payment history API endpoint (not a website or login page).`
      );
    }

    if (!trimmed) {
      throw new Error(`${displayName} returned an empty response.`);
    }

    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      throw new Error(
        redactSecretsFromText(
          `${displayName} returned invalid JSON. Make sure the endpoint responds with Content-Type: application/json.`,
          secretsToRedact
        )
      );
    }
  } finally {
    clearTimeout(timer);
  }
}

function parseSslCommerzValidatorPayload(
  payload: unknown,
  displayName: string,
  secretsToRedact: string[]
): { records: Record<string, any>[]; apiConnected: boolean } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { records: [], apiConnected: false };
  }
  const obj = payload as Record<string, any>;
  const apiConnect = String(obj.APIConnect || '').trim().toUpperCase();
  const statusUpper = String(obj.status || '').trim().toUpperCase();

  if (
    apiConnect === 'INVALID_REQUEST' ||
    apiConnect === 'FAILED' ||
    apiConnect === 'INACTIVE' ||
    apiConnect === 'AUTH_FAILED'
  ) {
    const rawReason = String(
      obj.errorReason || obj.failedreason || obj.error || obj.message || apiConnect
    ).trim();
    throw new Error(
      `${displayName} rejected your Store ID or Store Password: ${redactSecretsFromText(rawReason, secretsToRedact).slice(0, 200)}`
    );
  }

  if (
    (statusUpper === 'FAILED' || statusUpper === 'ERROR') &&
    !Array.isArray(obj.element) &&
    apiConnect !== 'DONE'
  ) {
    const rawReason = String(
      obj.failedreason || obj.errorReason || obj.error || obj.message || statusUpper
    ).trim();
    throw new Error(
      `${displayName} rejected the request: ${redactSecretsFromText(rawReason, secretsToRedact).slice(0, 200)}`
    );
  }

  if (Array.isArray(obj.element)) {
    const validElements = obj.element.filter((r: unknown) => r && typeof r === 'object');
    return { records: validElements, apiConnected: apiConnect === 'DONE' || validElements.length > 0 };
  }

  if (obj.tran_id || obj.val_id) {
    if (statusUpper === 'INVALID_TRANSACTION' && !obj.amount) {
      return { records: [], apiConnected: true };
    }
    return { records: [obj], apiConnected: true };
  }

  return { records: [], apiConnected: apiConnect === 'DONE' };
}

export async function syncPaymentsFromEndpoint(
  endpoint: Pick<EcommercePaymentApiEntry, 'apiUrl' | 'apiKey' | 'apiSecret' | 'provider' | 'label'>,
  defaultCurrency = 'BDT',
  options?: { tranId?: string; knownTranIds?: string[] }
): Promise<EndpointSyncOutcome> {
  const rawUrl = (endpoint.apiUrl || '').trim();
  const displayName = endpoint.label?.trim() || providerDisplayLabel(endpoint.provider);
  const secretsToRedact = [endpoint.apiKey || '', endpoint.apiSecret || ''];

  if (!rawUrl) {
    throw new Error(`Configure an API URL for ${displayName} before syncing.`);
  }
  const safeUrl = await assertSafeExternalStoreUrl(rawUrl);

  // Official SSLCommerz integration (base URL, gwprocess/v4/api.php, or validator API URL)
  if (isSslCommerzHost(safeUrl.hostname)) {
    const envLabel = getSslCommerzEnvLabel(safeUrl.hostname);
    const storeId =
      endpoint.apiKey?.trim() || safeUrl.searchParams.get('store_id')?.trim() || '';
    const storePasswd =
      endpoint.apiSecret?.trim() || safeUrl.searchParams.get('store_passwd')?.trim() || '';

    if (!storeId || !storePasswd) {
      throw new Error(
        `SSLCommerz (${envLabel}) requires Store ID (in the Key field) and Store Password (in the Secret field).`
      );
    }

    const origin = getSslCommerzApiOrigin(safeUrl);
    const pathLower = safeUrl.pathname.toLowerCase();
    const isValidationServer = pathLower.includes('validationserverapi');
    const explicitTranId =
      options?.tranId?.trim() ||
      safeUrl.searchParams.get('tran_id')?.trim() ||
      '';
    const explicitValId = safeUrl.searchParams.get('val_id')?.trim() || '';
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'RelayDesk-Payment-Sync/1.0',
    };

    // Single transaction lookup (explicit tran_id or val_id)
    if (explicitTranId || explicitValId) {
      const validatorUrl = new URL(
        isValidationServer && explicitValId
          ? `${origin}/validator/api/validationserverAPI.php`
          : `${origin}/validator/api/merchantTransIDvalidationAPI.php`
      );
      validatorUrl.searchParams.set('store_id', storeId);
      validatorUrl.searchParams.set('store_passwd', storePasswd);
      validatorUrl.searchParams.set('format', 'json');
      if (isValidationServer && explicitValId) {
        validatorUrl.searchParams.set('val_id', explicitValId);
      } else {
        validatorUrl.searchParams.set('tran_id', explicitTranId);
      }

      const payload = await fetchJsonSafe(
        validatorUrl,
        headers,
        displayName,
        'ssl',
        secretsToRedact
      );
      const parsed = parseSslCommerzValidatorPayload(payload, displayName, secretsToRedact);
      if (parsed.records.length > 0) {
        const mapped = mapRawPaymentRecords(parsed.records, endpoint, defaultCurrency);
        return {
          records: mapped,
          verifiedConnection: true,
        };
      }
      if (parsed.apiConnected) {
        return {
          records: [],
          verifiedConnection: true,
          statusMessage: `Connected to SSLCommerz ${envLabel} — no transaction found for "${explicitTranId || explicitValId}"`,
        };
      }
      throw new Error(
        `SSLCommerz ${envLabel} did not return transaction data. Verify your Store ID, Store Password, and Transaction ID.`
      );
    }

    // No explicit tran_id: verify connection and check recent workspace order/payment IDs
    const candidateIds = Array.from(
      new Set(
        (options?.knownTranIds ?? [])
          .map((id) => id.trim())
          .filter((id) => id.length >= 3 && id.length <= 64)
      )
    ).slice(0, 10);

    const probeIds = candidateIds.length > 0 ? candidateIds : ['RELAYDESK_CONN_CHECK'];
    const foundRaw: Record<string, any>[] = [];
    let apiConnected = false;

    for (const candidateTranId of probeIds) {
      const validatorUrl = new URL(`${origin}/validator/api/merchantTransIDvalidationAPI.php`);
      validatorUrl.searchParams.set('store_id', storeId);
      validatorUrl.searchParams.set('store_passwd', storePasswd);
      validatorUrl.searchParams.set('format', 'json');
      validatorUrl.searchParams.set('tran_id', candidateTranId);

      const payload = await fetchJsonSafe(
        validatorUrl,
        headers,
        displayName,
        'ssl',
        secretsToRedact
      );
      const parsed = parseSslCommerzValidatorPayload(payload, displayName, secretsToRedact);
      if (parsed.apiConnected) apiConnected = true;
      if (parsed.records.length > 0) {
        foundRaw.push(...parsed.records);
      }
    }

    const mapped = mapRawPaymentRecords(foundRaw, endpoint, defaultCurrency);
    if (mapped.length > 0) {
      return {
        records: mapped,
        verifiedConnection: true,
      };
    }

    if (apiConnected) {
      const checkedNote =
        candidateIds.length > 0
          ? `checked ${candidateIds.length} order/payment IDs, 0 matched on SSLCommerz`
          : 'credentials verified; use "Verify Tran ID" to import a transaction';
      return {
        records: [],
        verifiedConnection: true,
        statusMessage: `Connected to SSLCommerz ${envLabel} (${checkedNote})`,
      };
    }

    throw new Error(
      `Could not verify SSLCommerz ${envLabel} credentials. Please check your Store ID and Store Password.`
    );
  }

  // Standard JSON payment history endpoint (store backend / custom gateway proxy)
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'RelayDesk-Payment-Sync/1.0',
  };
  if (endpoint.apiKey?.trim()) {
    headers.Authorization = `Bearer ${endpoint.apiKey.trim()}`;
  }
  if (endpoint.apiSecret?.trim()) {
    headers['X-API-Secret'] = endpoint.apiSecret.trim();
  }

  const payload = await fetchJsonSafe(
    safeUrl,
    headers,
    displayName,
    endpoint.provider,
    secretsToRedact
  );

  let records: Record<string, any>[] = [];
  if (Array.isArray(payload)) {
    records = payload.filter((r) => r && typeof r === 'object');
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, any>;
    const statusUpper = String(obj.status || '').trim().toUpperCase();
    if (
      (statusUpper === 'FAILED' ||
        statusUpper === 'ERROR' ||
        statusUpper === 'INVALID_TRANSACTION') &&
      !Array.isArray(obj.element) &&
      !Array.isArray(obj.payments) &&
      !Array.isArray(obj.transactions) &&
      !Array.isArray(obj.data)
    ) {
      const rawReason = String(
        obj.failedreason || obj.errorReason || obj.error || obj.message || statusUpper
      ).trim();
      const safeReason = redactSecretsFromText(rawReason, secretsToRedact).slice(0, 200);
      throw new Error(`${displayName} rejected the request: ${safeReason}`);
    }

    for (const key of ['payments', 'transactions', 'data', 'items', 'results', 'element']) {
      if (Array.isArray(obj[key])) {
        records = obj[key].filter((r: unknown) => r && typeof r === 'object');
        break;
      }
    }

    if (!records.length) {
      const hasSingleTxnField = Boolean(
        obj.tran_id ||
          obj.val_id ||
          obj.paymentId ||
          obj.payment_id ||
          obj.transactionId ||
          obj.transaction_id ||
          obj.trxId ||
          obj.trx_id
      );
      if (hasSingleTxnField) {
        records = [obj];
      }
    }
  }

  if (!records.length) {
    throw new Error(`No payment records were found in the ${displayName} response.`);
  }

  return {
    records: mapRawPaymentRecords(records, endpoint, defaultCurrency),
  };
}

export async function fetchPaymentsFromEndpoint(
  endpoint: Pick<EcommercePaymentApiEntry, 'apiUrl' | 'apiKey' | 'apiSecret' | 'provider' | 'label'>,
  defaultCurrency = 'BDT'
): Promise<Array<Omit<EcommercePaymentRecord, 'id' | 'createdAt' | 'updatedAt'>>> {
  const outcome = await syncPaymentsFromEndpoint(endpoint, defaultCurrency);
  return outcome.records;
}

export async function fetchPaymentsFromApi(
  config: EcommerceConfig
): Promise<Array<Omit<EcommercePaymentRecord, 'id' | 'createdAt' | 'updatedAt'>>> {
  return fetchPaymentsFromEndpoint(
    {
      provider: 'bkash',
      label: 'Payment API',
      apiUrl: config.paymentApiUrl || '',
      apiKey: config.paymentApiKey || '',
      apiSecret: '',
    },
    config.currency || 'BDT'
  );
}

export function formatPaymentsForAiPrompt(
  records: EcommercePaymentRecord[],
  currency: string
): string {
  if (!records.length) return '';
  return records
    .map(
      (p) =>
        `- Payment ID: ${p.paymentId} | Name: ${p.customerName} | Phone: ${p.customerPhone} | Amount: ${p.amount} ${p.currency || currency} | Method: ${p.method} | Status: ${p.status}${p.orderNumber ? ` | Order: ${p.orderNumber}` : ''} | Date: ${p.paidAt.slice(0, 10)}`
    )
    .join('\n');
}

const PLACEHOLDER_NAMES = new Set([
  'customer',
  'user',
  'guest',
  'unknown',
  'client',
  'buyer',
  'visitor',
  'n/a',
  'na',
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toAsciiDigits(raw: string): string {
  return (raw || '').replace(/[০-৯]/g, (d) => BENGALI_DIGITS[d] || d);
}

function canonicalPhoneTail(raw?: string): string {
  const digits = toAsciiDigits(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length >= 10) return digits.slice(-10);
  if (digits.length >= 7) return digits;
  return '';
}

function extractPhoneTailsFromText(raw: string): string[] {
  const ascii = toAsciiDigits(raw || '');
  const matches = ascii.match(/(?:\+?880|0)?1[3-9][\d\s-]{8,11}|\b\d{8,15}\b/g) || [];
  const tails = new Set<string>();
  for (const m of matches) {
    const tail = canonicalPhoneTail(m);
    if (tail && tail.length >= 8) {
      tails.add(tail);
    }
  }
  return Array.from(tails);
}

function textContainsId(normalizedText: string, compactText: string, candidate?: string): boolean {
  const clean = toAsciiDigits(candidate || '').trim().toLowerCase();
  if (!clean || clean.length < 4) return false;
  const rx = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(clean)}(?:$|[^a-z0-9])`, 'i');
  if (rx.test(normalizedText)) return true;
  const compactCand = clean.replace(/[^a-z0-9]/g, '');
  if (compactCand.length >= 6 && compactText.includes(compactCand)) {
    return true;
  }
  return false;
}

function textContainsName(normalizedText: string, rawName?: string): boolean {
  const nameNorm = normalizeSearchText(rawName || '');
  if (!nameNorm || PLACEHOLDER_NAMES.has(nameNorm)) return false;
  const paddedText = ` ${normalizedText} `;
  if (paddedText.includes(` ${nameNorm} `)) return true;

  const tokens = nameNorm
    .split(' ')
    .filter((t) => t.length >= 2 && !PLACEHOLDER_NAMES.has(t));
  if (tokens.length === 0) return false;

  if (tokens.length === 1) {
    return tokens[0].length >= 3 && paddedText.includes(` ${tokens[0]} `);
  }

  let hitCount = 0;
  for (const tok of tokens) {
    if (paddedText.includes(` ${tok} `)) hitCount += 1;
  }
  const requiredHits = tokens.length === 2 ? 2 : Math.min(2, tokens.length);
  return hitCount >= requiredHits;
}

export interface VerifiedPaymentMatch {
  payment: EcommercePaymentRecord;
  linkedOrder?: EcommerceOrder;
  isOwnRecord: boolean;
  matchedFields: Array<'id' | 'phone' | 'name'>;
}

export interface VerifiedOrderMatch {
  order: EcommerceOrder;
  linkedPayment?: EcommercePaymentRecord;
  isOwnRecord: boolean;
  matchedFields: Array<'id' | 'phone' | 'name'>;
}

export interface VerifiedLookupResult {
  verifiedPayments: VerifiedPaymentMatch[];
  verifiedOrders: VerifiedOrderMatch[];
  needsVerification: boolean;
  hasMismatch: boolean;
  matchedFieldCountBest: number;
}

export function verifyAndFindPaymentOrOrderLookup(params: {
  payments: EcommercePaymentRecord[];
  orders: EcommerceOrder[];
  customerText: string;
  latestMessageText?: string;
  ownConversationId?: string;
  ownContactId?: string;
  ownPhone?: string;
}): VerifiedLookupResult {
  const normalizedText = normalizeSearchText(params.customerText || '');
  const compactText = normalizedText.replace(/[^a-z0-9]/g, '');
  const suppliedPhones = extractPhoneTailsFromText(params.customerText || '');
  const latestPhones = extractPhoneTailsFromText(params.latestMessageText || '');
  const ownPhoneTail = canonicalPhoneTail(params.ownPhone);

  const ownOrderIds = new Set<string>();
  const ownOrderNumbers = new Set<string>();
  for (const o of params.orders) {
    const owned =
      (params.ownConversationId && o.conversationId === params.ownConversationId) ||
      (params.ownContactId && o.contactId === params.ownContactId);
    if (owned) {
      ownOrderIds.add(o.id);
      if (o.orderNumber) ownOrderNumbers.add(o.orderNumber.trim().toLowerCase());
    }
  }

  const orderByNumber = new Map<string, EcommerceOrder>();
  for (const o of params.orders) {
    if (o.orderNumber?.trim()) {
      orderByNumber.set(o.orderNumber.trim().toLowerCase(), o);
    }
  }

  const paymentByOrderNumber = new Map<string, EcommercePaymentRecord>();
  for (const p of params.payments) {
    if (p.orderNumber?.trim()) {
      const key = p.orderNumber.trim().toLowerCase();
      if (!paymentByOrderNumber.has(key)) {
        paymentByOrderNumber.set(key, p);
      }
    }
  }

  const verifiedPayments: VerifiedPaymentMatch[] = [];
  const attachedOrderIds = new Set<string>();
  const verifiedOrders: VerifiedOrderMatch[] = [];
  let hasPartialMatch = false;
  let hasMismatch = false;
  let matchedFieldCountBest = 0;

  const nonOwnSuppliedPhones = ownPhoneTail
    ? suppliedPhones.filter((p) => p !== ownPhoneTail)
    : suppliedPhones;

  // Evaluate payment records
  for (const p of params.payments) {
    const pPhoneTail = canonicalPhoneTail(p.customerPhone);
    const matchedFields: Array<'id' | 'phone' | 'name'> = [];

    const hasIdMatch =
      textContainsId(normalizedText, compactText, p.paymentId) ||
      textContainsId(normalizedText, compactText, p.orderNumber);
    const hasPhoneMatch = Boolean(pPhoneTail && suppliedPhones.includes(pPhoneTail));
    const hasNameMatch = textContainsName(normalizedText, p.customerName);

    if (hasIdMatch) matchedFields.push('id');
    if (hasPhoneMatch) matchedFields.push('phone');
    if (hasNameMatch) matchedFields.push('name');

    if (matchedFields.length > matchedFieldCountBest) {
      matchedFieldCountBest = matchedFields.length;
    }

    const isOwnOrderLinked = Boolean(
      p.orderNumber && ownOrderNumbers.has(p.orderNumber.trim().toLowerCase())
    );
    const isOwnRecord = isOwnOrderLinked;

    const latestContradictsPhone =
      Boolean(pPhoneTail) && latestPhones.length > 0 && !latestPhones.includes(pPhoneTail);
    const nonOwnContradictsPhone =
      Boolean(pPhoneTail) && nonOwnSuppliedPhones.length > 0 && !hasPhoneMatch;
    const phoneMismatch = latestContradictsPhone || nonOwnContradictsPhone;

    if (matchedFields.length >= 1 && phoneMismatch && !isOwnRecord) {
      hasMismatch = true;
      continue;
    }

    if (isOwnRecord || (matchedFields.length >= 2 && !phoneMismatch)) {
      let linkedOrder: EcommerceOrder | undefined;
      if (p.orderNumber?.trim()) {
        linkedOrder = orderByNumber.get(p.orderNumber.trim().toLowerCase());
      }
      if (!linkedOrder && pPhoneTail) {
        linkedOrder = params.orders.find((o) => canonicalPhoneTail(o.customerPhone) === pPhoneTail);
      }
      if (linkedOrder) {
        attachedOrderIds.add(linkedOrder.id);
      }
      verifiedPayments.push({
        payment: p,
        linkedOrder,
        isOwnRecord,
        matchedFields,
      });
    } else if (matchedFields.length === 1) {
      hasPartialMatch = true;
    }
  }

  // Evaluate order records not already attached to a verified payment
  for (const o of params.orders) {
    if (attachedOrderIds.has(o.id)) continue;
    const oPhoneTail = canonicalPhoneTail(o.customerPhone);
    const matchedFields: Array<'id' | 'phone' | 'name'> = [];

    const hasIdMatch =
      textContainsId(normalizedText, compactText, o.orderNumber) ||
      textContainsId(normalizedText, compactText, o.id);
    const hasPhoneMatch = Boolean(oPhoneTail && suppliedPhones.includes(oPhoneTail));
    const hasNameMatch = textContainsName(normalizedText, o.customerName);

    if (hasIdMatch) matchedFields.push('id');
    if (hasPhoneMatch) matchedFields.push('phone');
    if (hasNameMatch) matchedFields.push('name');

    if (matchedFields.length > matchedFieldCountBest) {
      matchedFieldCountBest = matchedFields.length;
    }

    const isOwnRecord = ownOrderIds.has(o.id);

    const latestContradictsPhone =
      Boolean(oPhoneTail) && latestPhones.length > 0 && !latestPhones.includes(oPhoneTail);
    const nonOwnContradictsPhone =
      Boolean(oPhoneTail) && nonOwnSuppliedPhones.length > 0 && !hasPhoneMatch;
    const phoneMismatch = latestContradictsPhone || nonOwnContradictsPhone;

    if (matchedFields.length >= 1 && phoneMismatch && !isOwnRecord) {
      hasMismatch = true;
      continue;
    }

    if (isOwnRecord || (matchedFields.length >= 2 && !phoneMismatch)) {
      const linkedPayment = o.orderNumber?.trim()
        ? paymentByOrderNumber.get(o.orderNumber.trim().toLowerCase())
        : undefined;
      verifiedOrders.push({
        order: o,
        linkedPayment,
        isOwnRecord,
        matchedFields,
      });
    } else if (matchedFields.length === 1) {
      hasPartialMatch = true;
    }
  }

  const hasExplicitLookupSignal =
    /(pay-[a-z0-9-]+|ord-[a-z0-9-]+|txn[a-z0-9-]+|trxid|status|track|verify|receipt|payment|order|স্ট্যাটাস|পেমেন্ট|অর্ডার|ট্র্যাক|যাচাই|ভেরিফাই|অবস্থা)/i.test(
      toAsciiDigits(params.latestMessageText || params.customerText || '')
    ) || suppliedPhones.length > 0;

  const onlyOwnMatches =
    verifiedPayments.every((m) => m.isOwnRecord) && verifiedOrders.every((m) => m.isOwnRecord);

  // Also flag needsVerification if someone asked about a non-own record with incomplete/wrong details
  const needsVerification =
    hasMismatch ||
    (verifiedPayments.length === 0 && verifiedOrders.length === 0 && (hasPartialMatch || hasExplicitLookupSignal)) ||
    (hasPartialMatch && onlyOwnMatches && latestPhones.some((p) => p !== ownPhoneTail));

  return {
    verifiedPayments: verifiedPayments.slice(0, 4),
    verifiedOrders: verifiedOrders.slice(0, 4),
    needsVerification,
    hasMismatch,
    matchedFieldCountBest,
  };
}

export function formatVerifiedLookupForAiPrompt(
  result: VerifiedLookupResult,
  currency: string
): string {
  const lines: string[] = [];

  for (const m of result.verifiedPayments) {
    const p = m.payment;
    const orderPart = m.linkedOrder
      ? ` | Linked Order Number: ${m.linkedOrder.orderNumber} | Order Status: ${m.linkedOrder.status} | Items: ${m.linkedOrder.items
          .map((i) => `${i.productName} x${i.quantity}`)
          .join(', ')} | Delivery Address: ${m.linkedOrder.deliveryAddress || 'N/A'}`
      : p.orderNumber
        ? ` | Order Number: ${p.orderNumber}`
        : '';
    lines.push(
      `- [VERIFIED${m.isOwnRecord ? ' OWN RECORD' : ' THIRD-PARTY MATCH'}] Payment ID: ${p.paymentId} | Name: ${p.customerName} | Phone: ${p.customerPhone} | Amount: ${p.amount} ${p.currency || currency} | Method: ${p.method} | Payment Status: ${p.status}${orderPart} | Date: ${p.paidAt.slice(0, 10)}`
    );
  }

  for (const m of result.verifiedOrders) {
    const o = m.order;
    const paymentPart = m.linkedPayment
      ? ` | Payment ID: ${m.linkedPayment.paymentId} | Payment Status: ${m.linkedPayment.status} | Payment Method: ${m.linkedPayment.method} | Paid Amount: ${m.linkedPayment.amount} ${m.linkedPayment.currency || currency}`
      : '';
    lines.push(
      `- [VERIFIED${m.isOwnRecord ? ' OWN RECORD' : ' THIRD-PARTY MATCH'}] Order Number: ${o.orderNumber} | Customer Name: ${o.customerName} | Phone: ${o.customerPhone} | Order Status: ${o.status} | Total: ${o.total} ${o.currency || currency} | Items: ${o.items
        .map((i) => `${i.productName} x${i.quantity}`)
        .join(', ')} | Delivery Address: ${o.deliveryAddress || 'N/A'}${paymentPart} | Date: ${o.createdAt.slice(0, 10)}`
    );
  }

  return lines.join('\n');
}
