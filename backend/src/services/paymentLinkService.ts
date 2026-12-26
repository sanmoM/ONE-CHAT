import crypto from 'node:crypto';
import type { Request } from 'express';
import type { Server as SocketIOServer } from 'socket.io';
import { isAllowedOrigin } from '../middleware/auth';
import { dataStore } from '../store/dataStore';
import { sha256Hex } from '../utils/crypto';
import { getNgrokStatus } from './ngrokTunnel';
import type {
  ChannelType,
  EcommerceOrder,
  EcommercePaymentApiEntry,
  EcommercePaymentLink,
  EcommercePaymentLinkItem,
  EcommercePaymentMethod,
  EcommercePaymentRecord,
} from '../types';

const PAYMENT_LINK_TTL_HOURS = 48;

function parseValidHttpOrigin(raw?: string | null): string | null {
  const val = raw?.trim();
  if (!val || val === 'MY_APP_URL') return null;
  try {
    const u = new URL(val);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin;
  } catch {
    // ignore invalid URL
  }
  return null;
}

function isLocalOrigin(origin: string): boolean {
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  } catch {
    return true;
  }
}

export function resolvePublicBaseUrl(req?: Request, configuredAppUrl?: string): string {
  // 1. Explicit URL configured from Settings panel
  const fromPanel = parseValidHttpOrigin(configuredAppUrl);
  if (fromPanel) return fromPanel;

  // 2. Explicit APP_PUBLIC_URL env var override
  const envPublic = parseValidHttpOrigin(process.env.APP_PUBLIC_URL);
  if (envPublic) return envPublic;

  // 3. Active ngrok tunnel URL (for local testing with external webhooks/customers)
  const ngrokUrl = parseValidHttpOrigin(getNgrokStatus().url);
  if (ngrokUrl) return ngrokUrl;

  // 4. Validated non-localhost request origin or forwarded host
  let reqLocalFallback: string | null = null;
  if (req) {
    const origin = req.header('origin');
    const host = req.header('x-forwarded-host') || req.header('host');
    if (origin && isAllowedOrigin(origin, host)) {
      const parsedOrigin = parseValidHttpOrigin(origin);
      if (parsedOrigin) {
        if (!isLocalOrigin(parsedOrigin)) return parsedOrigin;
        reqLocalFallback = parsedOrigin;
      }
    }
    if (host && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(host)) {
      const proto =
        req.header('x-forwarded-proto')?.split(',')[0].trim() === 'https' ? 'https' : 'http';
      const candidate = `${proto}://${host}`;
      if (!isLocalOrigin(candidate)) return candidate;
      if (!reqLocalFallback) reqLocalFallback = candidate;
    }
  }

  // 5. Runtime APP_URL (set automatically in hosted preview/production environments)
  const envAppUrl = parseValidHttpOrigin(process.env.APP_URL);
  if (envAppUrl) return envAppUrl;

  // 6. Local fallback
  return reqLocalFallback || 'http://localhost:3000';
}

export function isInsideDhakaLocation(city?: string, deliveryAddress?: string): boolean {
  const hint = `${city || ''} ${deliveryAddress || ''}`.toLowerCase();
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

export function computeDeliveryCharge(
  cfg: { deliveryChargeInside?: number; deliveryChargeOutside?: number },
  city?: string,
  deliveryAddress?: string
): number {
  const hasLocation = Boolean((city || '').trim() || (deliveryAddress || '').trim());
  const inside = Math.max(0, Number(cfg.deliveryChargeInside ?? 60));
  const outside = Math.max(0, Number(cfg.deliveryChargeOutside ?? 120));
  if (!hasLocation) return inside;
  return isInsideDhakaLocation(city, deliveryAddress) ? inside : outside;
}

export function findActiveSslCommerzApi(
  paymentApis: EcommercePaymentApiEntry[] | undefined
): { entry: EcommercePaymentApiEntry; origin: string; envLabel: 'Sandbox' | 'Live' } | null {
  const list = paymentApis || [];
  const candidate = list.find(
    (a) =>
      a.enabled !== false &&
      a.provider === 'ssl' &&
      Boolean(a.apiKey?.trim()) &&
      Boolean(a.apiSecret?.trim())
  );
  if (!candidate) return null;
  let origin = 'https://sandbox.sslcommerz.com';
  let envLabel: 'Sandbox' | 'Live' = 'Sandbox';
  try {
    const u = new URL(candidate.apiUrl);
    if (u.hostname.toLowerCase().includes('sslcommerz.com')) {
      const host = u.hostname.toLowerCase();
      if (host === 'sslcommerz.com' || host === 'www.sslcommerz.com') {
        origin = 'https://securepay.sslcommerz.com';
        envLabel = 'Live';
      } else {
        origin = u.origin;
        envLabel = host.includes('sandbox') ? 'Sandbox' : 'Live';
      }
    }
  } catch {
    // keep sandbox default
  }
  return { entry: candidate, origin, envLabel };
}

export function formatPaymentLinkMessage(params: {
  link: EcommercePaymentLink;
  paymentUrl: string;
  isBengali?: boolean;
}): string {
  const { link, paymentUrl, isBengali = false } = params;
  const itemLines = link.items.map(
    (it) =>
      `- ${it.productName}${it.variant ? ` (${it.variant})` : ''} × ${it.quantity} = ${it.lineTotal} ${link.currency} (${it.unitPrice} ${link.currency} each)`
  );
  if (isBengali) {
    return [
      `অনলাইন পেমেন্টের জন্য আপনার অর্ডার সামারি প্রস্তুত করা হয়েছে:`,
      ...itemLines,
      `সাবটোটাল: ${link.subtotal} ${link.currency}`,
      `ডেলিভারি চার্জ: ${link.deliveryCharge} ${link.currency}`,
      `মোট পরিশোধযোগ্য: ${link.total} ${link.currency}`,
      `ট্রানজেকশন রেফারেন্স: ${link.tranId}`,
      ``,
      `পেমেন্ট সম্পন্ন করতে নিচের লিংকে ক্লিক করুন:`,
      `${paymentUrl}`,
      ``,
      `পেমেন্ট সম্পন্ন হলেই আপনার অর্ডারটি অটোমেটিক নিশ্চিত হয়ে ড্যাশবোর্ড অর্ডার লিস্ট ও পেমেন্ট হিস্টোরিতে যুক্ত হয়ে যাবে।`,
    ].join('\n');
  }
  return [
    `Your online payment summary is ready:`,
    ...itemLines,
    `Subtotal: ${link.subtotal} ${link.currency}`,
    `Delivery Charge: ${link.deliveryCharge} ${link.currency}`,
    `Total Payable: ${link.total} ${link.currency}`,
    `Reference: ${link.tranId}`,
    ``,
    `Complete your payment here:`,
    `${paymentUrl}`,
    ``,
    `Once paid, your order is automatically confirmed and saved to our Order List and Payment History.`,
  ].join('\n');
}

export async function createDynamicPaymentLink(params: {
  workspaceId: string;
  items: Array<{ productId: string; quantity: number; variant?: string }>;
  conversationId?: string;
  contactId?: string;
  channel?: ChannelType;
  source: 'ai' | 'manual';
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  deliveryAddress?: string;
  city?: string;
  paymentMethod?: EcommercePaymentMethod;
  note?: string;
  baseUrl?: string;
}): Promise<
  | { ok: true; link: EcommercePaymentLink; paymentUrl: string; rawToken: string }
  | { ok: false; error: string }
> {
  if (!params.items.length) {
    return { ok: false, error: 'Select at least one product to generate a payment link.' };
  }
  const cfg = await dataStore.getEcommerceConfig(params.workspaceId);
  const resolvedItems: EcommercePaymentLinkItem[] = [];
  const stockCheck = new Map<string, number>();

  for (const reqItem of params.items) {
    const qty = Math.floor(Number(reqItem.quantity));
    if (!Number.isFinite(qty) || qty <= 0) {
      return { ok: false, error: 'Quantity must be at least 1.' };
    }
    const product = await dataStore.getEcommerceProductById(params.workspaceId, reqItem.productId);
    if (!product || !product.active) {
      return { ok: false, error: 'Selected product is not available.' };
    }
    const avail = stockCheck.has(product.id) ? stockCheck.get(product.id)! : product.stock;
    if (avail < qty) {
      return {
        ok: false,
        error:
          avail <= 0
            ? `"${product.name}" is currently out of stock.`
            : `Only ${avail} ${product.unit || 'pcs'} of "${product.name}" available in stock.`,
      };
    }
    const unitPrice =
      product.salePrice !== undefined &&
      product.salePrice !== null &&
      product.salePrice > 0 &&
      product.salePrice < product.price
        ? product.salePrice
        : product.price;
    resolvedItems.push({
      productId: product.id,
      productName: product.name,
      sku: product.sku || '',
      imageUrl: product.imageUrl || '',
      quantity: qty,
      unitPrice: Number(Number(unitPrice).toFixed(2)),
      variant: (reqItem.variant || '').trim(),
      lineTotal: Number((unitPrice * qty).toFixed(2)),
    });
    stockCheck.set(product.id, avail - qty);
  }

  const subtotal = Number(resolvedItems.reduce((sum, i) => sum + i.lineTotal, 0).toFixed(2));
  const deliveryCharge = Number(computeDeliveryCharge(cfg, params.city, params.deliveryAddress).toFixed(2));
  const total = Number((subtotal + deliveryCharge).toFixed(2));

  const now = new Date();
  const nowIso = now.toISOString();
  const dateStamp = nowIso.slice(0, 10).replace(/-/g, '');
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256Hex(rawToken);
  const tranId = `RDK-${dateStamp}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const ssl = findActiveSslCommerzApi(cfg.paymentApis);

  const link: EcommercePaymentLink = {
    id: `plk_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    workspaceId: params.workspaceId,
    tokenHash,
    tranId,
    conversationId: params.conversationId || '',
    contactId: params.contactId || '',
    channel: params.channel || 'webchat',
    source: params.source,
    items: resolvedItems,
    subtotal,
    deliveryCharge,
    total,
    currency: cfg.currency || 'BDT',
    customerName: (params.customerName || '').trim().slice(0, 120),
    customerPhone: (params.customerPhone || '').trim().slice(0, 40),
    customerEmail: (params.customerEmail || '').trim().slice(0, 180),
    deliveryAddress: (params.deliveryAddress || '').trim().slice(0, 400),
    city: (params.city || '').trim().slice(0, 80),
    note: (params.note || '').trim().slice(0, 300),
    paymentMethod: params.paymentMethod && params.paymentMethod !== 'COD' ? params.paymentMethod : 'bKash',
    gatewayProvider: ssl ? 'sslcommerz' : 'relaydesk',
    status: 'pending',
    expiresAt: new Date(now.getTime() + PAYMENT_LINK_TTL_HOURS * 60 * 60 * 1000).toISOString(),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const saved = await dataStore.createEcommercePaymentLink(link);
  let resolvedBase = params.baseUrl?.trim();
  if (!resolvedBase) {
    let configuredAppUrl = '';
    try {
      const smtpCfg = await dataStore.getSmtpConfig(params.workspaceId);
      configuredAppUrl = smtpCfg?.appPublicUrl || '';
    } catch {
      // ignore
    }
    resolvedBase = resolvePublicBaseUrl(undefined, configuredAppUrl);
  }
  const baseUrl = resolvedBase.replace(/\/+$/, '');
  const paymentUrl = `${baseUrl}/?pay_token=${encodeURIComponent(rawToken)}`;

  return { ok: true, link: saved, paymentUrl, rawToken };
}

export async function deliverTextToConversation(params: {
  workspaceId: string;
  conversationId: string;
  text: string;
  senderType: 'agent' | 'ai' | 'system';
  senderName: string;
  io: ServerLike;
}): Promise<boolean> {
  const { workspaceId, conversationId, text, senderType, senderName, io } = params;
  if (!conversationId) return false;
  const updatedConv = await dataStore.addConversationMessage(workspaceId, conversationId, {
    senderType,
    senderName,
    content: text,
  });
  if (!updatedConv) return false;

  const latestMsg = updatedConv.messages[updatedConv.messages.length - 1];
  io.to(`workspace:${workspaceId}`).emit('message:created', {
    conversationId,
    message: latestMsg,
    conversation: updatedConv,
  });

  // Deliver to Telegram / Messenger if connected
  try {
    if (conversationId.startsWith('conv_tg_')) {
      const cfg = await dataStore.getTelegramConfig(workspaceId);
      const botToken = cfg.botToken?.trim() || process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
      const chatId = (updatedConv as { psid?: string }).psid || conversationId.replace(/^conv_tg_/, '');
      if (botToken && /^-?\d{3,24}$/.test(chatId)) {
        const tgResp = await fetch(
          `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text }),
          }
        );
        const tgJson = (await tgResp.json()) as { ok?: boolean; result?: { message_id?: number } };
        if (tgResp.ok && tgJson.ok && tgJson.result?.message_id) {
          await dataStore.markTelegramMessageSeen(
            workspaceId,
            `tg_${chatId}_${tgJson.result.message_id}`
          );
        }
      }
    } else if (conversationId.startsWith('conv_fb_')) {
      const cfg = await dataStore.getMessengerConfig(workspaceId);
      const token = cfg.pageAccessToken?.trim() || '';
      const psid = (updatedConv as { psid?: string }).psid || conversationId.replace(/^conv_fb_/, '');
      if (token && psid) {
        await fetch(
          `https://graph.facebook.com/v19.0/me/messages?access_token=${encodeURIComponent(token)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              recipient: { id: psid },
              message: { text },
            }),
          }
        );
      }
    }
  } catch (err) {
    console.warn('[PaymentLink] External channel delivery failed:', err instanceof Error ? err.message : err);
  }
  return true;
}

type ServerLike = Pick<SocketIOServer, 'to'>;

export async function finalizePaidPaymentLink(params: {
  link: EcommercePaymentLink;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  deliveryAddress: string;
  city?: string;
  paymentMethod: EcommercePaymentMethod;
  paymentReference?: string;
  valId?: string;
  io: ServerLike;
}): Promise<
  | { ok: true; order: EcommerceOrder; paymentRecord: EcommercePaymentRecord; link: EcommercePaymentLink }
  | { ok: false; statusCode: number; error: string }
> {
  const { link, io } = params;
  if (link.status === 'paid') {
    return { ok: false, statusCode: 409, error: 'This payment link has already been paid.' };
  }
  if (link.status === 'cancelled') {
    return { ok: false, statusCode: 410, error: 'This payment link has been cancelled.' };
  }
  if (new Date(link.expiresAt).getTime() < Date.now()) {
    await dataStore.updateEcommercePaymentLink(link.id, { status: 'expired' });
    return { ok: false, statusCode: 410, error: 'This payment link has expired. Please request a new link.' };
  }

  const claimed = await dataStore.claimPendingPaymentLinkForPayment(link.id, {
    customerName: params.customerName.trim().slice(0, 120),
    customerPhone: params.customerPhone.trim().slice(0, 40),
    customerEmail: (params.customerEmail || '').trim().slice(0, 180),
    deliveryAddress: params.deliveryAddress.trim().slice(0, 400),
    city: (params.city || '').trim().slice(0, 80),
    paymentMethod: params.paymentMethod,
    paymentReference: (params.paymentReference || link.tranId).trim().slice(0, 160),
    valId: (params.valId || '').trim().slice(0, 160),
  });
  if (!claimed) {
    return { ok: false, statusCode: 409, error: 'This payment link is already being processed or paid.' };
  }

  const cfg = await dataStore.getEcommerceConfig(link.workspaceId);
  const deliveryCharge = computeDeliveryCharge(cfg, params.city || link.city, params.deliveryAddress || link.deliveryAddress);

  const orderRes = await dataStore.createEcommerceOrder(link.workspaceId, {
    conversationId: link.conversationId || undefined,
    contactId: link.contactId || undefined,
    channel: link.channel,
    source: link.source,
    customerName: params.customerName.trim().slice(0, 120),
    customerPhone: params.customerPhone.trim().slice(0, 40),
    customerEmail: (params.customerEmail || link.customerEmail || '').trim().slice(0, 180),
    deliveryAddress: params.deliveryAddress.trim().slice(0, 400),
    city: (params.city || link.city || '').trim().slice(0, 80),
    paymentMethod: params.paymentMethod,
    paymentStatusOverride: 'Paid',
    paymentReference: (params.paymentReference || link.tranId).trim().slice(0, 160),
    deliveryChargeOverride: deliveryCharge,
    statusOverride: 'Confirmed',
    note: link.note ? `${link.note} · Online Ref: ${link.tranId}` : `Online payment Ref: ${link.tranId}`,
    items: link.items.map((it) => ({
      productId: it.productId,
      quantity: it.quantity,
      variant: it.variant,
    })),
  });

  if (!orderRes.ok) {
    await dataStore.revertPaymentLinkToPending(link.id);
    return { ok: false, statusCode: 400, error: orderRes.error };
  }

  const updatedLink =
    (await dataStore.updateEcommercePaymentLink(link.id, {
      orderId: orderRes.order.id,
      orderNumber: orderRes.order.orderNumber,
      paymentId: orderRes.paymentRecord.paymentId,
      subtotal: orderRes.order.subtotal,
      deliveryCharge: orderRes.order.deliveryCharge,
      total: orderRes.order.total,
    })) || claimed;

  await dataStore.addAuditLog(link.workspaceId, {
    actor: params.customerName.trim() || 'Online Customer',
    action: `Online payment completed (${params.paymentMethod})`,
    target: `${orderRes.order.orderNumber} · ${orderRes.order.total} ${orderRes.order.currency} (${orderRes.paymentRecord.paymentId})`,
    ipAddress: 'checkout',
  });

  // Notify dashboard Order List, Products (stock), and Payment History in real time
  io.to(`workspace:${link.workspaceId}`).emit('ecommerce:updated', {
    kind: 'orders',
    orderId: orderRes.order.id,
    orderNumber: orderRes.order.orderNumber,
  });
  io.to(`workspace:${link.workspaceId}`).emit('ecommerce:updated', { kind: 'products' });
  io.to(`workspace:${link.workspaceId}`).emit('ecommerce:updated', { kind: 'payments' });

  // Send official paid confirmation message back into customer's Inbox conversation
  if (link.conversationId) {
    const receiptText = [
      `Payment Received & Order Confirmed`,
      `Order ID: ${orderRes.order.orderNumber}`,
      `Payment ID: ${orderRes.paymentRecord.paymentId}`,
      `Method: ${orderRes.order.paymentMethod} (Paid)`,
      `Ref: ${orderRes.order.paymentReference || link.tranId}`,
      `Amount Paid: ${orderRes.order.total} ${orderRes.order.currency}`,
      `Items:`,
      ...orderRes.order.items.map(
        (it) => `- ${it.productName} × ${it.quantity} = ${it.lineTotal} ${orderRes.order.currency}`
      ),
      `Delivery: ${orderRes.order.deliveryAddress}`,
      `Status: ${orderRes.order.status}`,
    ].join('\n');
    await deliverTextToConversation({
      workspaceId: link.workspaceId,
      conversationId: link.conversationId,
      text: receiptText,
      senderType: 'system',
      senderName: 'Payment System',
      io,
    });
  }

  return { ok: true, order: orderRes.order, paymentRecord: orderRes.paymentRecord, link: updatedLink };
}

export async function initiateSslCommerzSession(params: {
  link: EcommercePaymentLink;
  rawToken: string;
  baseUrl: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  deliveryAddress: string;
  city?: string;
}): Promise<{ ok: true; gatewayUrl: string } | { ok: false; error: string }> {
  const cfg = await dataStore.getEcommerceConfig(params.link.workspaceId);
  const ssl = findActiveSslCommerzApi(cfg.paymentApis);
  if (!ssl) {
    return {
      ok: false,
      error: 'SSLCommerz is not configured or enabled in Ecommerce Store Configuration.',
    };
  }

  const deliveryCharge = computeDeliveryCharge(cfg, params.city, params.deliveryAddress);
  const authoritativeTotal = Number((params.link.subtotal + deliveryCharge).toFixed(2));
  const callbackBase = `${params.baseUrl.replace(/\/+$/, '')}/api/v1/payments/checkout/ssl/callback`;
  const postcodeMatch = `${params.deliveryAddress || ''} ${params.city || ''}`.match(/\b(\d{4,6})\b/);
  const postcode = postcodeMatch ? postcodeMatch[1] : '1000';
  const safeCity = (params.city || 'Dhaka').trim().slice(0, 50) || 'Dhaka';
  const totalItems = Math.max(
    1,
    params.link.items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0)
  );

  const body = new URLSearchParams({
    store_id: ssl.entry.apiKey.trim(),
    store_passwd: ssl.entry.apiSecret.trim(),
    total_amount: authoritativeTotal.toFixed(2),
    currency: params.link.currency || 'BDT',
    tran_id: params.link.tranId,
    success_url: `${callbackBase}?outcome=success&t=${encodeURIComponent(params.rawToken)}`,
    fail_url: `${callbackBase}?outcome=fail&t=${encodeURIComponent(params.rawToken)}`,
    cancel_url: `${callbackBase}?outcome=cancel&t=${encodeURIComponent(params.rawToken)}`,
    ipn_url: `${callbackBase}?outcome=ipn`,
    shipping_method: 'Courier',
    num_of_item: String(totalItems),
    product_name: params.link.items.map((i) => i.productName).join(', ').slice(0, 200) || 'Order',
    product_category: 'Ecommerce',
    product_profile: 'general',
    cus_name: params.customerName.trim().slice(0, 50),
    cus_email: (params.customerEmail || 'customer@example.com').trim().slice(0, 50),
    cus_add1: params.deliveryAddress.trim().slice(0, 50),
    cus_city: safeCity,
    cus_state: safeCity,
    cus_postcode: postcode,
    cus_country: 'Bangladesh',
    cus_phone: params.customerPhone.trim().slice(0, 30),
    ship_name: params.customerName.trim().slice(0, 50),
    ship_add1: params.deliveryAddress.trim().slice(0, 50),
    ship_city: safeCity,
    ship_state: safeCity,
    ship_postcode: postcode,
    ship_country: 'Bangladesh',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch(`${ssl.origin}/gwprocess/v4/api.php`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      signal: controller.signal,
    });
    const text = await resp.text();
    let json: Record<string, any> | null = null;
    try {
      json = JSON.parse(text) as Record<string, any>;
    } catch {
      return { ok: false, error: 'SSLCommerz returned an invalid response while starting checkout.' };
    }
    if (json?.status === 'SUCCESS' && typeof json.GatewayPageURL === 'string' && /^https:\/\//i.test(json.GatewayPageURL)) {
      await dataStore.updateEcommercePaymentLink(params.link.id, {
        customerName: params.customerName.trim().slice(0, 120),
        customerPhone: params.customerPhone.trim().slice(0, 40),
        customerEmail: (params.customerEmail || '').trim().slice(0, 180),
        deliveryAddress: params.deliveryAddress.trim().slice(0, 400),
        city: (params.city || '').trim().slice(0, 80),
        deliveryCharge,
        total: authoritativeTotal,
        paymentMethod: 'Card',
        gatewayProvider: 'sslcommerz',
      });
      return { ok: true, gatewayUrl: json.GatewayPageURL };
    }
    const reason = String(json?.failedreason || json?.status || 'Unable to create SSLCommerz session');
    return {
      ok: false,
      error: reason.replace(ssl.entry.apiSecret.trim(), '[redacted]').slice(0, 200),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error && err.name === 'AbortError'
        ? 'SSLCommerz checkout request timed out.'
        : 'Could not reach SSLCommerz gateway right now.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function verifySslCommerzValId(params: {
  workspaceId: string;
  valId: string;
}): Promise<
  | { ok: true; status: string; tranId: string; amount: number; currency: string; cardType: string; bankTranId: string }
  | { ok: false; error: string }
> {
  const cfg = await dataStore.getEcommerceConfig(params.workspaceId);
  const ssl = findActiveSslCommerzApi(cfg.paymentApis);
  if (!ssl) return { ok: false, error: 'SSLCommerz configuration missing.' };
  const url = new URL(`${ssl.origin}/validator/api/validationserverAPI.php`);
  url.searchParams.set('val_id', params.valId);
  url.searchParams.set('store_id', ssl.entry.apiKey.trim());
  url.searchParams.set('store_passwd', ssl.entry.apiSecret.trim());
  url.searchParams.set('format', 'json');
  const resp = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
  const text = await resp.text();
  let obj: Record<string, any> | null = null;
  try {
    obj = JSON.parse(text) as Record<string, any>;
  } catch {
    return { ok: false, error: 'SSLCommerz validation returned non-JSON response.' };
  }
  const status = String(obj?.status || '').toUpperCase();
  if (status !== 'VALID' && status !== 'VALIDATED') {
    return { ok: false, error: `SSLCommerz status is ${status || 'INVALID'}.` };
  }
  return {
    ok: true,
    status,
    tranId: String(obj?.tran_id || '').trim(),
    amount: Number(obj?.amount || obj?.currency_amount || 0),
    currency: String(obj?.currency || 'BDT').trim(),
    cardType: String(obj?.card_type || 'Card').trim(),
    bankTranId: String(obj?.bank_tran_id || params.valId).trim(),
  };
}
