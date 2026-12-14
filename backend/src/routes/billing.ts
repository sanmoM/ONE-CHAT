import { Router } from 'express';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';

const router = Router();

const subscriptionPatchSchema = z.object({
  planId: z.enum(['Starter', 'Growth', 'Scale']).optional(),
  cadence: z.enum(['monthly', 'annual']).optional(),
  status: z.enum(['Active', 'Canceling']).optional(),
  renewsAt: z.string().trim().max(40).optional(),
  autoRenew: z.boolean().optional(),
});

const paymentMethodSchema = z.object({
  cardBrand: z.string().trim().min(2).max(40),
  cardLast4: z.string().trim().regex(/^\d{4}$/, 'Last 4 digits required'),
  cardExpiry: z.string().trim().min(4).max(12),
});

router.get('/overview', requireAuth, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const bundle = await dataStore.getBillingBundle(workspaceId);
  return res.json(bundle);
});

router.patch('/subscription', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = subscriptionPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid subscription update' });
  }
  const workspaceId = getWorkspaceId(req);
  const updated = await dataStore.updateSubscription(workspaceId, parsed.data);
  await dataStore.addAuditLog(workspaceId, {
    actor: req.auth!.name,
    action: 'Updated subscription plan',
    target: `${updated.planId} (${updated.cadence})`,
    ipAddress: req.ip || '127.0.0.1',
  });
  return res.json(updated);
});

router.put('/payment-method', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = paymentMethodSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid card details' });
  }
  const workspaceId = getWorkspaceId(req);
  const updated = await dataStore.updateSubscription(workspaceId, parsed.data);
  await dataStore.addAuditLog(workspaceId, {
    actor: req.auth!.name,
    action: 'Updated billing payment method',
    target: `${updated.cardBrand} •••• ${updated.cardLast4}`,
    ipAddress: req.ip || '127.0.0.1',
  });
  return res.json(updated);
});

export default router;
