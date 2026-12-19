import crypto from 'node:crypto';
import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import {
  computePlanCharge,
  computeRenewalDate,
  formatBdt,
  getPlanDefinition,
  PLAN_CATALOG,
} from '../lib/plans';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';
import type { BillingInvoice, PaymentTransaction } from '../types';

const subscriptionPatchSchema = z.object({
  planId: z.enum(['Starter', 'Growth', 'Scale']).optional(),
  cadence: z.enum(['monthly', 'annual']).optional(),
  status: z.enum(['Active', 'Canceling', 'Inactive']).optional(),
  renewsAt: z.string().trim().max(40).optional(),
  autoRenew: z.boolean().optional(),
});

const checkoutSchema = z.object({
  planId: z.enum(['Starter', 'Growth', 'Scale']),
  cadence: z.enum(['monthly', 'annual']),
  paymentMethod: z.enum(['bkash', 'nagad', 'rocket', 'card', 'bank']),
  senderNumber: z.string().trim().max(40).optional(),
  transactionId: z.string().trim().max(80).optional(),
  cardBrand: z.string().trim().max(40).optional(),
  cardLast4: z.string().trim().max(4).optional(),
  cardExpiry: z.string().trim().max(12).optional(),
  billingEmail: z.string().trim().email().max(180).optional(),
});

const paymentMethodSchema = z.object({
  cardBrand: z.string().trim().min(2).max(40),
  cardLast4: z.string().trim().regex(/^\d{4}$/, 'Last 4 digits required'),
  cardExpiry: z.string().trim().min(4).max(12),
});

function formatMethodLabel(data: z.infer<typeof checkoutSchema>, existingCardBrand?: string, existingLast4?: string): {
  label: string;
  last4: string;
  reference: string;
} {
  if (data.paymentMethod === 'bkash') {
    const cleanPhone = (data.senderNumber || '').trim();
    const last4 = cleanPhone.slice(-4) || '0000';
    return {
      label: `bKash (${cleanPhone || 'Mobile Banking'})`,
      last4,
      reference: (data.transactionId || '').trim(),
    };
  }
  if (data.paymentMethod === 'nagad') {
    const cleanPhone = (data.senderNumber || '').trim();
    const last4 = cleanPhone.slice(-4) || '0000';
    return {
      label: `Nagad (${cleanPhone || 'Mobile Banking'})`,
      last4,
      reference: (data.transactionId || '').trim(),
    };
  }
  if (data.paymentMethod === 'rocket') {
    const cleanPhone = (data.senderNumber || '').trim();
    const last4 = cleanPhone.slice(-4) || '0000';
    return {
      label: `Rocket (${cleanPhone || 'Mobile Banking'})`,
      last4,
      reference: (data.transactionId || '').trim(),
    };
  }
  if (data.paymentMethod === 'bank') {
    const ref = (data.transactionId || '').trim();
    return {
      label: 'Bank Transfer',
      last4: ref.slice(-4) || 'BANK',
      reference: ref,
    };
  }
  const brand = (data.cardBrand || existingCardBrand || 'Card').trim();
  const last4 = (data.cardLast4 || existingLast4 || '').trim();
  return {
    label: `${brand} •••• ${last4}`,
    last4,
    reference: (data.transactionId || '').trim() || `CARD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
  };
}

export function createBillingRouter(io: SocketIOServer): Router {
  const router = Router();

  router.get('/overview', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const bundle = await dataStore.getBillingBundle(workspaceId);
    return res.json({
      ...bundle,
      plans: Object.values(PLAN_CATALOG),
    });
  });

  router.post('/checkout', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid checkout payload' });
    }
    const data = parsed.data;
    const workspaceId = getWorkspaceId(req);
    const existing = (await dataStore.getBillingBundle(workspaceId)).subscription;

    // Validate required payment details server-side
    if (data.paymentMethod === 'bkash' || data.paymentMethod === 'nagad' || data.paymentMethod === 'rocket') {
      const cleanPhone = (data.senderNumber || '').replace(/\s+/g, '');
      if (!/^(?:\+?880|0)1[3-9]\d{8}$/.test(cleanPhone)) {
        return res.status(400).json({
          message: `Enter a valid ${data.paymentMethod.toUpperCase()} mobile number (e.g. 01712345678).`,
        });
      }
      if (!data.transactionId || data.transactionId.trim().length < 4) {
        return res.status(400).json({
          message: `Enter a valid ${data.paymentMethod.toUpperCase()} Transaction ID (TrxID).`,
        });
      }
    } else if (data.paymentMethod === 'bank') {
      if (!data.transactionId || data.transactionId.trim().length < 4) {
        return res.status(400).json({
          message: 'Enter a valid Bank Transfer reference number.',
        });
      }
    } else if (data.paymentMethod === 'card') {
      const effectiveLast4 = (data.cardLast4 || existing.cardLast4 || '').trim();
      const effectiveExpiry = (data.cardExpiry || existing.cardExpiry || '').trim();
      if (!/^\d{4}$/.test(effectiveLast4)) {
        return res.status(400).json({
          message: 'Enter the last 4 digits of your payment card.',
        });
      }
      if (effectiveExpiry.length < 4) {
        return res.status(400).json({
          message: 'Enter a valid card expiry date (MM/YYYY).',
        });
      }
    }

    // Server-side authoritative pricing calculation (never trust client price)
    const charge = computePlanCharge(data.planId, data.cadence);
    const planDef = getPlanDefinition(data.planId);
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    const renewsAt = computeRenewalDate(data.cadence);
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const invoiceId = `INV-${today.replace(/-/g, '')}-${suffix}`;
    const paymentId = `PAY-${today.replace(/-/g, '')}-${suffix}`;
    const methodInfo = formatMethodLabel(data, existing.cardBrand, existing.cardLast4);

    const billingEmail = data.billingEmail || req.auth?.email || '';

    const invoice: BillingInvoice = {
      id: invoiceId,
      date: today,
      description: `${planDef.name} Plan (${data.cadence})`,
      amount: charge.total,
      subtotal: charge.subtotal,
      tax: charge.tax,
      currency: 'BDT',
      planId: data.planId,
      cadence: data.cadence,
      paymentMethod: methodInfo.label,
      transactionRef: methodInfo.reference,
      status: 'Paid',
      paymentLast4: methodInfo.last4,
      billingEmail,
      lineItems: [
        {
          label: charge.label,
          qty: 1,
          unitPrice: charge.unitPrice,
        },
      ],
    };

    const payment: PaymentTransaction = {
      id: paymentId,
      date: today,
      amount: charge.total,
      currency: 'BDT',
      method: methodInfo.label,
      reference: methodInfo.reference,
      status: 'Succeeded',
      invoiceId,
    };

    const subscriptionPatch: Parameters<typeof dataStore.updateSubscription>[1] = {
      planId: data.planId,
      cadence: data.cadence,
      status: 'Active',
      currency: 'BDT',
      autoRenew: true,
      renewsAt,
      lastPaidAt: nowIso,
    };

    if (data.paymentMethod === 'card') {
      subscriptionPatch.cardBrand = (data.cardBrand || existing.cardBrand || 'Visa').trim();
      subscriptionPatch.cardLast4 = (data.cardLast4 || existing.cardLast4).trim();
      subscriptionPatch.cardExpiry = (data.cardExpiry || existing.cardExpiry).trim();
    }

    const [subscription] = await Promise.all([
      dataStore.updateSubscription(workspaceId, subscriptionPatch),
      dataStore.createBillingInvoice(workspaceId, invoice),
      dataStore.createPaymentTransaction(workspaceId, payment),
    ]);

    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: `Subscribed to ${planDef.name} Plan`,
      target: `${formatBdt(charge.total)} · ${data.cadence} · ${methodInfo.label}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    io.to(`workspace:${workspaceId}`).emit('billing:updated', {
      planId: subscription.planId,
      cadence: subscription.cadence,
      invoiceId,
    });

    return res.status(201).json({
      subscription,
      invoice,
      payment,
    });
  });

  router.patch('/subscription', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = subscriptionPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid subscription update' });
    }
    const workspaceId = getWorkspaceId(req);
    const current = (await dataStore.getBillingBundle(workspaceId)).subscription;
    const patch = { ...parsed.data };

    // When changing plan directly via PATCH (e.g. downgrade), refresh renewal date cleanly if missing
    if (patch.cadence && !patch.renewsAt) {
      patch.renewsAt = computeRenewalDate(patch.cadence);
    } else if (patch.planId && patch.planId !== current.planId && !patch.renewsAt) {
      patch.renewsAt = computeRenewalDate(patch.cadence || current.cadence);
    }

    const updated = await dataStore.updateSubscription(workspaceId, patch);
    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Updated subscription settings',
      target: `${getPlanDefinition(updated.planId).name} (${updated.cadence}, ${updated.status})`,
      ipAddress: req.ip || '127.0.0.1',
    });
    io.to(`workspace:${workspaceId}`).emit('billing:updated', {
      planId: updated.planId,
      cadence: updated.cadence,
    });
    return res.json(updated);
  });

  router.put('/payment-method', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = paymentMethodSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid card details' });
    }
    const workspaceId = getWorkspaceId(req);
    const updated = await dataStore.updateSubscription(workspaceId, parsed.data);
    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Updated billing payment method',
      target: `${updated.cardBrand} •••• ${updated.cardLast4}`,
      ipAddress: req.ip || '127.0.0.1',
    });
    io.to(`workspace:${workspaceId}`).emit('billing:updated', {
      planId: updated.planId,
      cadence: updated.cadence,
    });
    return res.json(updated);
  });

  return router;
}
