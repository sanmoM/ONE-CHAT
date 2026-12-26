import express, { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';
import { sha256Hex } from '../utils/crypto';
import {
  computeDeliveryCharge,
  createDynamicPaymentLink,
  deliverTextToConversation,
  finalizePaidPaymentLink,
  findActiveSslCommerzApi,
  formatPaymentLinkMessage,
  initiateSslCommerzSession,
  resolvePublicBaseUrl,
  verifySslCommerzValId,
} from '../services/paymentLinkService';
import type { EcommercePaymentLink } from '../types';

const createLinkSchema = z.object({
  conversationId: z.string().trim().max(120).optional(),
  contactId: z.string().trim().max(120).optional(),
  channel: z
    .enum(['whatsapp', 'instagram', 'facebook', 'telegram', 'tiktok', 'linkedin', 'webchat'])
    .optional(),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1),
        quantity: z.coerce.number().int().min(1).max(999),
        variant: z.string().trim().max(80).optional(),
      })
    )
    .min(1, 'Select at least one product'),
  customerName: z.string().trim().max(120).optional(),
  customerPhone: z.string().trim().max(40).optional(),
  customerEmail: z.string().trim().max(180).optional(),
  deliveryAddress: z.string().trim().max(400).optional(),
  city: z.string().trim().max(80).optional(),
  paymentMethod: z
    .enum(['bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Other'])
    .optional()
    .default('bKash'),
  note: z.string().trim().max(300).optional(),
  sendToInbox: z.boolean().optional().default(true),
  isBengali: z.boolean().optional().default(false),
});

const completeCheckoutSchema = z.object({
  customerName: z.string().trim().min(2, 'Enter your full name').max(120),
  customerPhone: z.string().trim().min(6, 'Enter a valid mobile number').max(40),
  customerEmail: z.string().trim().email('Enter a valid email').max(180).optional().or(z.literal('')),
  deliveryAddress: z.string().trim().min(4, 'Enter your delivery address').max(400),
  city: z.string().trim().max(80).optional().default(''),
  paymentMethod: z.enum(['bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Other']),
  paymentReference: z.string().trim().max(160).optional().default(''),
  senderNumber: z.string().trim().max(40).optional().default(''),
});

const sslInitSchema = z.object({
  customerName: z.string().trim().min(2, 'Enter your full name').max(120),
  customerPhone: z.string().trim().min(6, 'Enter a valid mobile number').max(40),
  customerEmail: z.string().trim().email('Enter a valid email').max(180).optional().or(z.literal('')),
  deliveryAddress: z.string().trim().min(4, 'Enter your delivery address').max(400),
  city: z.string().trim().max(80).optional().default(''),
});

function toPublicLinkSummary(link: EcommercePaymentLink) {
  const { tokenHash: _th, ...safe } = link;
  void _th;
  return safe;
}

export function createPaymentLinksRouter(io: SocketIOServer) {
  const router = Router();

  // Authenticated: list workspace payment links
  router.get('/links', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const links = await dataStore.listEcommercePaymentLinks(workspaceId);
    return res.json(links.map(toPublicLinkSummary));
  });

  // Authenticated: generate authoritative dynamic payment URL and optionally send to Inbox
  router.post('/links', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = createLinkSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid payment link request' });
    }
    const workspaceId = getWorkspaceId(req);
    const smtpCfg = await dataStore.getSmtpConfig(workspaceId).catch(() => null);
    const baseUrl = resolvePublicBaseUrl(req, smtpCfg?.appPublicUrl);
    const created = await createDynamicPaymentLink({
      workspaceId,
      items: parsed.data.items,
      conversationId: parsed.data.conversationId,
      contactId: parsed.data.contactId,
      channel: parsed.data.channel || 'webchat',
      source: 'manual',
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      customerEmail: parsed.data.customerEmail,
      deliveryAddress: parsed.data.deliveryAddress,
      city: parsed.data.city,
      paymentMethod: parsed.data.paymentMethod,
      note: parsed.data.note,
      baseUrl,
    });

    if (!created.ok) {
      return res.status(400).json({ message: created.error });
    }

    let messageSent = false;
    if (parsed.data.sendToInbox && parsed.data.conversationId) {
      const msgText = formatPaymentLinkMessage({
        link: created.link,
        paymentUrl: created.paymentUrl,
        isBengali: parsed.data.isBengali,
      });
      messageSent = await deliverTextToConversation({
        workspaceId,
        conversationId: parsed.data.conversationId,
        text: msgText,
        senderType: 'agent',
        senderName: req.auth!.name || 'Agent',
        io,
      });
    }

    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Created online payment link',
      target: `${created.link.tranId} · ${created.link.total} ${created.link.currency}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.status(201).json({
      paymentLink: toPublicLinkSummary(created.link),
      paymentUrl: created.paymentUrl,
      messageSent,
    });
  });

  // Public: load checkout details for a tokenized payment URL
  router.get('/checkout/:token', async (req, res) => {
    const rawToken = String(req.params.token || '').trim();
    if (!rawToken || rawToken.length < 20 || rawToken.length > 200) {
      return res.status(400).json({ message: 'Invalid payment link.' });
    }
    const link = await dataStore.findEcommercePaymentLinkByTokenHash(sha256Hex(rawToken));
    if (!link) {
      return res.status(404).json({ message: 'Payment link not found or invalid.' });
    }
    if (link.status === 'pending' && new Date(link.expiresAt).getTime() < Date.now()) {
      await dataStore.updateEcommercePaymentLink(link.id, { status: 'expired' });
      link.status = 'expired';
    }
    const cfg = await dataStore.getEcommerceConfig(link.workspaceId);
    const ssl = findActiveSslCommerzApi(cfg.paymentApis);
    return res.json({
      link: toPublicLinkSummary(link),
      storeName: cfg.storeName || 'RelayDesk Store',
      advancePaymentNumber: cfg.advancePaymentNumber || '',
      deliveryChargeInside: Number(cfg.deliveryChargeInside ?? 60),
      deliveryChargeOutside: Number(cfg.deliveryChargeOutside ?? 120),
      sslConfigured: Boolean(ssl),
      sslEnvLabel: ssl?.envLabel || null,
    });
  });

  // Public: complete payment on hosted checkout page (bKash / Nagad / Rocket / Bank / Card)
  router.post('/checkout/:token/complete', async (req, res) => {
    const rawToken = String(req.params.token || '').trim();
    if (!rawToken || rawToken.length < 20 || rawToken.length > 200) {
      return res.status(400).json({ message: 'Invalid payment link.' });
    }
    const parsed = completeCheckoutSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Please complete all required fields.' });
    }

    const link = await dataStore.findEcommercePaymentLinkByTokenHash(sha256Hex(rawToken));
    if (!link) {
      return res.status(404).json({ message: 'Payment link not found.' });
    }

    const refParts = [
      parsed.data.paymentReference.trim(),
      parsed.data.senderNumber.trim() ? `From: ${parsed.data.senderNumber.trim()}` : '',
    ].filter(Boolean);

    const finalized = await finalizePaidPaymentLink({
      link,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      customerEmail: parsed.data.customerEmail || undefined,
      deliveryAddress: parsed.data.deliveryAddress,
      city: parsed.data.city,
      paymentMethod: parsed.data.paymentMethod,
      paymentReference: refParts.join(' · ') || link.tranId,
      io,
    });

    if (!finalized.ok) {
      return res.status(finalized.statusCode).json({ message: finalized.error });
    }

    return res.json({
      ok: true,
      order: {
        id: finalized.order.id,
        orderNumber: finalized.order.orderNumber,
        status: finalized.order.status,
        paymentStatus: finalized.order.paymentStatus,
        paymentMethod: finalized.order.paymentMethod,
        paymentId: finalized.paymentRecord.paymentId,
        paymentReference: finalized.order.paymentReference,
        subtotal: finalized.order.subtotal,
        deliveryCharge: finalized.order.deliveryCharge,
        total: finalized.order.total,
        currency: finalized.order.currency,
        items: finalized.order.items,
        deliveryAddress: finalized.order.deliveryAddress,
      },
      link: toPublicLinkSummary(finalized.link),
    });
  });

  // Public: start real SSLCommerz checkout redirect from server-computed total
  router.post('/checkout/:token/ssl-init', async (req, res) => {
    const rawToken = String(req.params.token || '').trim();
    if (!rawToken || rawToken.length < 20 || rawToken.length > 200) {
      return res.status(400).json({ message: 'Invalid payment link.' });
    }
    const parsed = sslInitSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Complete required delivery fields.' });
    }
    const link = await dataStore.findEcommercePaymentLinkByTokenHash(sha256Hex(rawToken));
    if (!link) {
      return res.status(404).json({ message: 'Payment link not found.' });
    }
    if (link.status !== 'pending') {
      return res.status(409).json({ message: 'This payment link is no longer pending.' });
    }
    if (new Date(link.expiresAt).getTime() < Date.now()) {
      await dataStore.updateEcommercePaymentLink(link.id, { status: 'expired' });
      return res.status(410).json({ message: 'This payment link has expired.' });
    }

    const smtpCfg = await dataStore.getSmtpConfig(link.workspaceId).catch(() => null);
    const baseUrl = resolvePublicBaseUrl(req, smtpCfg?.appPublicUrl);
    const session = await initiateSslCommerzSession({
      link,
      rawToken,
      baseUrl,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      customerEmail: parsed.data.customerEmail || undefined,
      deliveryAddress: parsed.data.deliveryAddress,
      city: parsed.data.city,
    });
    if (!session.ok) {
      return res.status(400).json({ message: session.error });
    }
    return res.json({ gatewayUrl: session.gatewayUrl });
  });

  // Public: SSLCommerz success / fail / cancel / IPN callback (re-verifies val_id server-side!)
  router.post(
    '/checkout/ssl/callback',
    express.urlencoded({ extended: false }),
    async (req, res) => {
      const outcome = String(req.query.outcome || '').toLowerCase();
      const rawToken = typeof req.query.t === 'string' ? req.query.t.trim() : '';
      let baseUrl = resolvePublicBaseUrl(req);
      const body = (req.body || {}) as Record<string, any>;
      const tranId = String(body.tran_id || '').trim();
      const valId = String(body.val_id || '').trim();

      const redirectWithStatus = (status: string) => {
        if (outcome === 'ipn') {
          return res.status(200).json({ ok: status === 'success', status });
        }
        const target = rawToken
          ? `${baseUrl}/?pay_token=${encodeURIComponent(rawToken)}&ssl_status=${encodeURIComponent(status)}`
          : `${baseUrl}/`;
        return res.redirect(303, target);
      };

      const link = rawToken
        ? await dataStore.findEcommercePaymentLinkByTokenHash(sha256Hex(rawToken))
        : tranId
        ? await dataStore.findEcommercePaymentLinkByTranId(tranId)
        : null;

      if (link) {
        const smtpCfg = await dataStore.getSmtpConfig(link.workspaceId).catch(() => null);
        baseUrl = resolvePublicBaseUrl(req, smtpCfg?.appPublicUrl);
      }

      if (outcome === 'fail') return redirectWithStatus('failed');
      if (outcome === 'cancel') return redirectWithStatus('cancelled');

      if (!tranId || !valId || !link || link.tranId !== tranId) {
        return redirectWithStatus('failed');
      }
      if (link.status === 'paid') {
        return redirectWithStatus('success');
      }

      const verified = await verifySslCommerzValId({
        workspaceId: link.workspaceId,
        valId,
      });
      if (!verified.ok || verified.tranId !== link.tranId) {
        return redirectWithStatus('failed');
      }

      const cfg = await dataStore.getEcommerceConfig(link.workspaceId);
      const expectedTotal = Number(
        (link.subtotal + computeDeliveryCharge(cfg, link.city, link.deliveryAddress)).toFixed(2)
      );
      if (Math.abs(verified.amount - expectedTotal) > 0.5) {
        return redirectWithStatus('amount_mismatch');
      }

      const finalized = await finalizePaidPaymentLink({
        link,
        customerName: link.customerName || 'SSLCommerz Customer',
        customerPhone: link.customerPhone || 'N/A',
        customerEmail: link.customerEmail || undefined,
        deliveryAddress: link.deliveryAddress || 'Confirmed via SSLCommerz',
        city: link.city,
        paymentMethod: 'Card',
        paymentReference: verified.bankTranId || valId,
        valId,
        io,
      });

      return redirectWithStatus(finalized.ok ? 'success' : 'failed');
    }
  );

  return router;
}
