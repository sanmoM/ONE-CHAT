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

const createInvoiceSchema = z.object({
  planId: z.enum(['Starter', 'Growth', 'Scale']).optional(),
  cadence: z.enum(['monthly', 'annual']).optional().default('monthly'),
  description: z.string().trim().min(2, 'Description is required').max(160),
  amount: z.coerce.number().min(1, 'Amount must be greater than 0').max(10_000_000),
  tax: z.coerce.number().min(0).max(5_000_000).optional().default(0),
  status: z.enum(['Paid', 'Pending']).optional().default('Paid'),
  paymentMethod: z.enum(['bkash', 'nagad', 'rocket', 'card', 'bank']).optional().default('bkash'),
  senderNumber: z.string().trim().max(40).optional().default(''),
  transactionId: z.string().trim().max(80).optional().default(''),
  billingEmail: z.string().trim().email().max(180).optional().or(z.literal('')),
});

const markPaidSchema = z.object({
  paymentMethod: z.string().trim().max(80).optional(),
  transactionRef: z.string().trim().max(80).optional(),
});

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInvoiceHtml(inv: BillingInvoice): string {
  const statusBg = inv.status === 'Paid' ? '#dcfce7' : '#fef3c7';
  const statusColor = inv.status === 'Paid' ? '#166534' : '#92400e';
  const rows = inv.lineItems
    .map(
      (li) => `<tr>
        <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;color:#0f172a;">${escapeHtml(li.label)}</td>
        <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;text-align:center;color:#334155;">${escapeHtml(li.qty)}</td>
        <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;text-align:right;color:#334155;font-variant-numeric:tabular-nums;">${escapeHtml(formatBdt(li.unitPrice))}</td>
        <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;color:#0f172a;font-variant-numeric:tabular-nums;">${escapeHtml(formatBdt(li.qty * li.unitPrice))}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Invoice ${escapeHtml(inv.id)} - RelayDesk</title>
</head>
<body style="margin:0;padding:32px 16px;background:#f8fafc;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:720px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:36px;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:1px solid #e2e8f0;padding-bottom:24px;margin-bottom:24px;">
      <div>
        <div style="font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;">RelayDesk</div>
        <div style="font-size:13px;color:#64748b;margin-top:4px;">Subscription Invoice &amp; Payment Receipt</div>
      </div>
      <div style="text-align:right;">
        <span style="display:inline-block;padding:4px 12px;border-radius:6px;background:${statusBg};color:${statusColor};font-size:12px;font-weight:700;text-transform:uppercase;">${escapeHtml(inv.status)}</span>
        <div style="font-size:13px;font-family:ui-monospace,monospace;font-weight:600;color:#0f172a;margin-top:8px;">${escapeHtml(inv.id)}</div>
        <div style="font-size:12px;color:#64748b;margin-top:2px;">Issued: ${escapeHtml(inv.date)}</div>
      </div>
    </div>

    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px;margin-bottom:28px;font-size:13px;">
      <div>
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b;margin-bottom:4px;">Billed To</div>
        <div style="font-weight:600;color:#0f172a;">${escapeHtml(inv.billingEmail || 'Workspace Admin')}</div>
        <div style="color:#475569;margin-top:4px;">${escapeHtml(inv.description)}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b;margin-bottom:4px;">Payment Details</div>
        <div style="font-weight:600;color:#0f172a;">${escapeHtml(inv.paymentMethod || (inv.paymentLast4 ? `Card ending ${inv.paymentLast4}` : 'Pending'))}</div>
        ${inv.transactionRef ? `<div style="font-family:ui-monospace,monospace;font-size:12px;color:#475569;margin-top:4px;">Ref / TrxID: ${escapeHtml(inv.transactionRef)}</div>` : ''}
      </div>
    </div>

    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead>
        <tr style="background:#f8fafc;">
          <th style="padding:10px 14px;text-align:left;border-top:1px solid #cbd5e1;border-bottom:1px solid #cbd5e1;color:#475569;font-size:11px;text-transform:uppercase;">Description</th>
          <th style="padding:10px 14px;text-align:center;border-top:1px solid #cbd5e1;border-bottom:1px solid #cbd5e1;color:#475569;font-size:11px;text-transform:uppercase;">Qty</th>
          <th style="padding:10px 14px;text-align:right;border-top:1px solid #cbd5e1;border-bottom:1px solid #cbd5e1;color:#475569;font-size:11px;text-transform:uppercase;">Unit Price</th>
          <th style="padding:10px 14px;text-align:right;border-top:1px solid #cbd5e1;border-bottom:1px solid #cbd5e1;color:#475569;font-size:11px;text-transform:uppercase;">Total</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div style="margin-top:20px;margin-left:auto;max-width:260px;font-size:13px;">
      <div style="display:flex;justify-content:space-between;padding:6px 0;color:#475569;">
        <span>Subtotal</span>
        <span style="font-family:ui-monospace,monospace;">${escapeHtml(formatBdt(inv.subtotal))}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:6px 0;color:#475569;">
        <span>VAT / Tax</span>
        <span style="font-family:ui-monospace,monospace;">${escapeHtml(formatBdt(inv.tax))}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:12px 0 0;margin-top:6px;border-top:2px solid #0f172a;font-size:16px;font-weight:800;color:#0f172a;">
        <span>Total ${inv.status === 'Paid' ? 'Paid' : 'Due'}</span>
        <span style="font-family:ui-monospace,monospace;">${escapeHtml(formatBdt(inv.amount))}</span>
      </div>
    </div>

    <div style="margin-top:32px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;display:flex;justify-content:space-between;gap:12px;">
      <span>Thank you for subscribing to RelayDesk.</span>
      <span>Currency: BDT</span>
    </div>
  </div>
</body>
</html>`;
}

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

  router.post('/invoices', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = createInvoiceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid invoice details' });
    }
    const workspaceId = getWorkspaceId(req);
    const d = parsed.data;
    const today = new Date().toISOString().slice(0, 10);
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const invoiceId = `INV-${today.replace(/-/g, '')}-${suffix}`;
    const paymentId = `PAY-${today.replace(/-/g, '')}-${suffix}`;

    const methodMap: Record<typeof d.paymentMethod, string> = {
      bkash: d.senderNumber ? `bKash (${d.senderNumber})` : 'bKash',
      nagad: d.senderNumber ? `Nagad (${d.senderNumber})` : 'Nagad',
      rocket: d.senderNumber ? `Rocket (${d.senderNumber})` : 'Rocket',
      card: 'Card',
      bank: 'Bank Transfer',
    };
    const methodLabel = methodMap[d.paymentMethod];
    const subtotal = Math.round(d.amount);
    const tax = Math.round(d.tax || 0);
    const total = subtotal + tax;
    const ref = d.transactionId || (d.status === 'Paid' ? `MAN-${suffix}` : '');

    const invoice: BillingInvoice = {
      id: invoiceId,
      date: today,
      description: d.description,
      amount: total,
      subtotal,
      tax,
      currency: 'BDT',
      ...(d.planId ? { planId: d.planId, cadence: d.cadence } : {}),
      paymentMethod: methodLabel,
      transactionRef: ref,
      status: d.status,
      paymentLast4: (d.senderNumber || ref).slice(-4) || '0000',
      billingEmail: d.billingEmail || req.auth?.email || '',
      lineItems: [{ label: d.description, qty: 1, unitPrice: subtotal }],
    };

    const createdInvoice = await dataStore.createBillingInvoice(workspaceId, invoice);
    let payment: PaymentTransaction | null = null;
    if (d.status === 'Paid') {
      payment = await dataStore.createPaymentTransaction(workspaceId, {
        id: paymentId,
        date: today,
        amount: total,
        currency: 'BDT',
        method: methodLabel,
        reference: ref,
        status: 'Succeeded',
        invoiceId,
      });
    }

    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: `Created invoice ${invoiceId}`,
      target: `${formatBdt(total)} · ${d.status} · ${methodLabel}`,
      ipAddress: req.ip || '127.0.0.1',
    });

    io.to(`workspace:${workspaceId}`).emit('billing:updated', {
      invoiceId,
      kind: 'invoice',
    });

    return res.status(201).json({ invoice: createdInvoice, payment });
  });

  router.patch('/invoices/:id/mark-paid', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = markPaidSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid payment confirmation details' });
    }
    const workspaceId = getWorkspaceId(req);
    const result = await dataStore.markBillingInvoicePaid(workspaceId, String(req.params.id), parsed.data);
    if (!result) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: `Marked invoice ${result.invoice.id} as Paid`,
      target: `${formatBdt(result.invoice.amount)} · ${result.payment.method}`,
      ipAddress: req.ip || '127.0.0.1',
    });
    io.to(`workspace:${workspaceId}`).emit('billing:updated', {
      invoiceId: result.invoice.id,
      kind: 'invoice_paid',
    });
    return res.json(result);
  });

  router.get('/invoices/:id/download', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const invoiceId = String(req.params.id).trim();
    if (!/^[A-Za-z0-9_-]{3,64}$/.test(invoiceId)) {
      return res.status(400).json({ message: 'Invalid invoice ID' });
    }
    const inv = await dataStore.getBillingInvoiceById(workspaceId, invoiceId);
    if (!inv) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    const safeFileName = `invoice-${inv.id.replace(/[^A-Za-z0-9_-]/g, '')}.html`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(renderInvoiceHtml(inv));
  });

  return router;
}
