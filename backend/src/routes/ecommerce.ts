import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import {
  assertSafeExternalStoreUrl,
  fetchPaymentsFromApi,
  fetchProductsFromStore,
  sanitizeHttpUrl,
  sanitizeProductImageUrl,
  searchPaymentsByQuery,
  searchProductsByKeyword,
} from '../services/ecommerceService';
import { dataStore, toPublicEcommerceConfig } from '../store/dataStore';
import type { EcommerceProduct } from '../types';

const optionalHttpUrl = z
  .string()
  .trim()
  .max(500)
  .optional()
  .default('')
  .refine((val) => !val || Boolean(sanitizeHttpUrl(val)), {
    message: 'URL must start with https:// or http://',
  });

const optionalImageSource = z
  .string()
  .trim()
  .max(2_400_000)
  .optional()
  .default('')
  .refine((val) => !val || Boolean(sanitizeProductImageUrl(val)), {
    message: 'Product image must be a valid https:// / http:// URL or JPEG/PNG/WebP/GIF image upload (max 1.5 MB).',
  });

const configUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  storeName: z.string().trim().max(120).optional(),
  storeUrl: optionalHttpUrl,
  platform: z.enum(['manual', 'woocommerce', 'shopify', 'custom']).optional(),
  apiBaseUrl: optionalHttpUrl,
  apiKey: z.string().trim().max(400).optional(),
  apiSecret: z.string().trim().max(400).optional(),
  clearApiKey: z.boolean().optional(),
  clearApiSecret: z.boolean().optional(),
  currency: z.string().trim().min(2).max(10).optional(),
  deliveryChargeInside: z.coerce.number().min(0).max(50000).optional(),
  deliveryChargeOutside: z.coerce.number().min(0).max(50000).optional(),
  cashOnDelivery: z.boolean().optional(),
  autoConfirmOrders: z.boolean().optional(),
  autoReduceStock: z.boolean().optional(),
  advancePaymentNumber: z.string().trim().max(40).optional(),
  paymentApiUrl: optionalHttpUrl,
  paymentApiKey: z.string().trim().max(400).optional(),
  clearPaymentApiKey: z.boolean().optional(),
});

const productCreateSchema = z.object({
  sku: z.string().trim().max(80).optional().default(''),
  name: z.string().trim().min(1, 'Product name is required').max(180),
  description: z.string().trim().max(1500).optional().default(''),
  category: z.string().trim().max(80).optional().default('General'),
  price: z.coerce.number().min(0, 'Price must be 0 or greater').max(10_000_000),
  salePrice: z.coerce.number().min(0).max(10_000_000).nullable().optional(),
  currency: z.string().trim().min(2).max(10).optional().default('BDT'),
  stock: z.coerce.number().int().min(0, 'Stock must be 0 or greater').max(1_000_000),
  unit: z.string().trim().max(24).optional().default('pcs'),
  variants: z.array(z.string().trim().max(60)).max(30).optional().default([]),
  imageUrl: optionalImageSource,
  productUrl: optionalHttpUrl,
  paymentUrl: optionalHttpUrl,
  keywords: z.array(z.string().trim().max(60)).max(40).optional().default([]),
  active: z.boolean().optional().default(true),
});

const productUpdateSchema = productCreateSchema.partial();

const importProductsSchema = z.object({
  products: z.array(productCreateSchema).min(1).max(500),
});

const orderCreateSchema = z.object({
  conversationId: z.string().trim().max(120).optional(),
  contactId: z.string().trim().max(120).optional(),
  channel: z
    .enum(['whatsapp', 'instagram', 'facebook', 'telegram', 'tiktok', 'linkedin', 'webchat'])
    .optional()
    .default('webchat'),
  customerName: z.string().trim().min(1).max(120),
  customerPhone: z.string().trim().min(6).max(40),
  customerEmail: z.string().trim().max(180).optional().default(''),
  deliveryAddress: z.string().trim().min(3).max(400),
  city: z.string().trim().max(80).optional().default(''),
  paymentMethod: z
    .enum(['COD', 'bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Other'])
    .optional()
    .default('COD'),
  paymentStatus: z.enum(['Paid', 'Pending', 'COD', 'Refunded']).optional(),
  paymentReference: z.string().trim().max(160).optional().default(''),
  note: z.string().trim().max(400).optional().default(''),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1),
        quantity: z.coerce.number().int().min(1).max(1000),
        variant: z.string().trim().max(60).optional().default(''),
      })
    )
    .min(1),
});

const orderStatusSchema = z.object({
  status: z.enum(['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled']),
});

const orderPaymentStatusSchema = z.object({
  paymentStatus: z.enum(['Paid', 'Pending', 'COD', 'Refunded']),
  reference: z.string().trim().max(160).optional(),
});

export function createEcommerceRouter(io: SocketIOServer): Router {
  const router = Router();

  router.get('/overview', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const [config, products, orders, payments] = await Promise.all([
      dataStore.getEcommerceConfig(workspaceId),
      dataStore.listEcommerceProducts(workspaceId),
      dataStore.listEcommerceOrders(workspaceId),
      dataStore.listEcommercePayments(workspaceId),
    ]);
    return res.json({
      config: toPublicEcommerceConfig(config),
      products,
      orders,
      payments,
    });
  });

  router.get('/search', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const products = await dataStore.listEcommerceProducts(workspaceId, { onlyActive: true });
    const result = searchProductsByKeyword(products, q, 12);
    return res.json(result);
  });

  router.put('/config', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = configUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid ecommerce configuration' });
    }
    const workspaceId = getWorkspaceId(req);
    const d = parsed.data;

    const existingCfg = await dataStore.getEcommerceConfig(workspaceId);
    if (d.apiBaseUrl && d.platform !== 'manual' && d.apiBaseUrl !== existingCfg.apiBaseUrl) {
      try {
        await assertSafeExternalStoreUrl(d.apiBaseUrl);
      } catch (err) {
        return res
          .status(400)
          .json({ message: err instanceof Error ? err.message : 'Invalid store API URL' });
      }
    }

    if (d.paymentApiUrl) {
      try {
        await assertSafeExternalStoreUrl(d.paymentApiUrl);
      } catch (err) {
        return res
          .status(400)
          .json({ message: err instanceof Error ? err.message : 'Invalid Payment API URL' });
      }
    }

    const updated = await dataStore.updateEcommerceConfig(workspaceId, {
      ...d,
      storeUrl: d.storeUrl ? sanitizeHttpUrl(d.storeUrl) : d.storeUrl,
      apiBaseUrl: d.apiBaseUrl ? sanitizeHttpUrl(d.apiBaseUrl) : d.apiBaseUrl,
      paymentApiUrl: d.paymentApiUrl ? sanitizeHttpUrl(d.paymentApiUrl) : d.paymentApiUrl,
    });
    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Updated ecommerce store config',
      target: updated.storeName || updated.platform,
      ipAddress: req.ip || '127.0.0.1',
    });
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'config' });
    return res.json(toPublicEcommerceConfig(updated));
  });

  router.post('/sync', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const cfg = await dataStore.getEcommerceConfig(workspaceId);
    if (cfg.platform === 'manual') {
      return res.status(400).json({
        message: 'Switch platform to WooCommerce, Shopify, or Custom JSON API to sync from a website.',
      });
    }
    try {
      const fetched = await fetchProductsFromStore(cfg);
      const summary = await dataStore.bulkUpsertEcommerceProducts(workspaceId, fetched);
      const updatedCfg = await dataStore.updateEcommerceConfig(workspaceId, {
        lastSyncedAt: new Date().toISOString(),
        lastSyncStatus: `Synced ${fetched.length} products (${summary.created} new, ${summary.updated} updated)`,
      });
      await dataStore.addAuditLog(workspaceId, {
        actor: req.auth!.name,
        action: 'Synced ecommerce products',
        target: `${summary.created} new, ${summary.updated} updated`,
        ipAddress: req.ip || '127.0.0.1',
      });
      io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'products' });
      return res.json({
        ok: true,
        fetched: fetched.length,
        ...summary,
        config: toPublicEcommerceConfig(updatedCfg),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Product sync failed.';
      await dataStore.updateEcommerceConfig(workspaceId, {
        lastSyncedAt: new Date().toISOString(),
        lastSyncStatus: `Failed: ${message}`,
      });
      return res.status(400).json({ message });
    }
  });

  router.get('/products', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const products = await dataStore.listEcommerceProducts(workspaceId);
    return res.json(products);
  });

  router.post('/products', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = productCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid product data' });
    }
    const workspaceId = getWorkspaceId(req);
    const created = await dataStore.createEcommerceProduct(workspaceId, {
      ...parsed.data,
      imageUrl: sanitizeProductImageUrl(parsed.data.imageUrl),
      productUrl: sanitizeHttpUrl(parsed.data.productUrl),
      paymentUrl: sanitizeHttpUrl(parsed.data.paymentUrl),
      source: 'manual',
    });
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'products' });
    return res.status(201).json(created);
  });

  router.post('/products/import', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = importProductsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid product import payload' });
    }
    const workspaceId = getWorkspaceId(req);
    const mapped: Array<Omit<EcommerceProduct, 'id' | 'updatedAt'>> = parsed.data.products.map(
      (p) => ({
        ...p,
        imageUrl: sanitizeProductImageUrl(p.imageUrl),
        productUrl: sanitizeHttpUrl(p.productUrl),
        paymentUrl: sanitizeHttpUrl(p.paymentUrl),
        source: 'import',
      })
    );
    const summary = await dataStore.bulkUpsertEcommerceProducts(workspaceId, mapped);
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'products' });
    return res.status(201).json({ ok: true, total: mapped.length, ...summary });
  });

  router.post('/seed-demo', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const result = await dataStore.seedDemoEcommerceProducts(workspaceId);
    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Loaded demo ecommerce products',
      target: `${result.created} added, ${result.updated} updated`,
      ipAddress: req.ip || '127.0.0.1',
    });
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'products' });
    return res.status(201).json({
      ok: true,
      created: result.created,
      updated: result.updated,
      total: result.total,
      config: toPublicEcommerceConfig(result.config),
    });
  });

  router.patch('/products/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = productUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid product update' });
    }
    const workspaceId = getWorkspaceId(req);
    const id = String(req.params.id);
    const patch = {
      ...parsed.data,
      ...(parsed.data.imageUrl !== undefined
        ? { imageUrl: sanitizeProductImageUrl(parsed.data.imageUrl) }
        : {}),
      ...(parsed.data.productUrl !== undefined
        ? { productUrl: sanitizeHttpUrl(parsed.data.productUrl) }
        : {}),
      ...(parsed.data.paymentUrl !== undefined
        ? { paymentUrl: sanitizeHttpUrl(parsed.data.paymentUrl) }
        : {}),
    };
    const updated = await dataStore.updateEcommerceProduct(workspaceId, id, patch);
    if (!updated) {
      return res.status(404).json({ message: 'Product not found' });
    }
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'products' });
    return res.json(updated);
  });

  router.delete('/products/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    await dataStore.deleteEcommerceProduct(workspaceId, String(req.params.id));
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'products' });
    return res.json({ ok: true });
  });

  router.get('/orders', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const orders = await dataStore.listEcommerceOrders(workspaceId);
    return res.json(orders);
  });

  router.post('/orders', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = orderCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid order request' });
    }
    const workspaceId = getWorkspaceId(req);
    const result = await dataStore.createEcommerceOrder(workspaceId, {
      ...parsed.data,
      paymentStatusOverride: parsed.data.paymentStatus,
      paymentReference: parsed.data.paymentReference,
      source: 'manual',
    });
    if (!result.ok) {
      return res.status(400).json({ message: result.error });
    }
    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: `Created order ${result.order.orderNumber}`,
      target: `${result.order.customerName} · ${result.order.total} ${result.order.currency} (${result.order.paymentStatus})`,
      ipAddress: req.ip || '127.0.0.1',
    });
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', {
      kind: 'orders',
      orderId: result.order.id,
      orderNumber: result.order.orderNumber,
    });
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'products' });
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'payments' });
    return res.status(201).json(result.order);
  });

  router.patch('/orders/:id/status', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = orderStatusSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid order status' });
    }
    const workspaceId = getWorkspaceId(req);
    const updated = await dataStore.updateEcommerceOrderStatus(
      workspaceId,
      String(req.params.id),
      parsed.data.status
    );
    if (!updated) {
      return res.status(404).json({ message: 'Order not found' });
    }
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', {
      kind: 'orders',
      orderId: updated.id,
    });
    if (parsed.data.status === 'Cancelled') {
      io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'products' });
      io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'payments' });
    }
    return res.json(updated);
  });

  router.patch(
    '/orders/:id/payment-status',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const parsed = orderPaymentStatusSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid payment status' });
      }
      const workspaceId = getWorkspaceId(req);
      const updated = await dataStore.updateEcommerceOrderPaymentStatus(
        workspaceId,
        String(req.params.id),
        parsed.data.paymentStatus,
        parsed.data.reference
      );
      if (!updated) {
        return res.status(404).json({ message: 'Order not found' });
      }
      await dataStore.addAuditLog(workspaceId, {
        actor: req.auth!.name,
        action: `Updated payment status for ${updated.order.orderNumber}`,
        target: `${parsed.data.paymentStatus} (${updated.order.paymentId || 'linked'})`,
        ipAddress: req.ip || '127.0.0.1',
      });
      io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', {
        kind: 'orders',
        orderId: updated.order.id,
      });
      io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'payments' });
      return res.json(updated.order);
    }
  );

  router.patch(
    '/orders/:id/cancel-request',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const parsed = z.object({ requested: z.boolean() }).safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid cancel request payload' });
      }
      const workspaceId = getWorkspaceId(req);
      const updated = await dataStore.setEcommerceOrderCancellationRequested(
        workspaceId,
        String(req.params.id),
        parsed.data.requested
      );
      if (!updated) {
        return res.status(404).json({ message: 'Active order not found' });
      }
      io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', {
        kind: 'orders',
        orderId: updated.id,
      });
      return res.json(updated);
    }
  );

  router.delete('/orders/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    await dataStore.deleteEcommerceOrder(workspaceId, String(req.params.id));
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'orders' });
    return res.json({ ok: true });
  });

  // ---------------- PAYMENT HISTORY & PAYMENT API ----------------
  const paymentCreateSchema = z.object({
    paymentId: z.string().trim().min(1, 'Payment ID is required').max(80),
    orderNumber: z.string().trim().max(80).optional().default(''),
    customerName: z.string().trim().min(1, 'Customer name is required').max(120),
    customerPhone: z.string().trim().min(6, 'Phone number is required').max(40),
    amount: z.coerce.number().min(0, 'Amount must be 0 or greater').max(10_000_000),
    currency: z.string().trim().min(2).max(10).optional().default('BDT'),
    method: z.enum(['COD', 'bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Other']).optional().default('bKash'),
    status: z.enum(['Paid', 'Pending', 'Failed', 'Refunded']).optional().default('Paid'),
    reference: z.string().trim().max(160).optional().default(''),
    note: z.string().trim().max(300).optional().default(''),
    paidAt: z.string().trim().max(80).optional(),
  });

  router.get('/payments', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const payments = await dataStore.listEcommercePayments(workspaceId);
    return res.json(payments);
  });

  router.get('/payments/search', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const payments = await dataStore.listEcommercePayments(workspaceId);
    const matches = searchPaymentsByQuery(payments, q, 50);
    return res.json({ query: q, total: payments.length, matches });
  });

  router.post('/payments', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = paymentCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid payment record' });
    }
    const workspaceId = getWorkspaceId(req);
    const created = await dataStore.createEcommercePayment(workspaceId, {
      ...parsed.data,
      source: 'manual',
      paidAt: parsed.data.paidAt || new Date().toISOString(),
    });
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'payments' });
    return res.status(201).json(created);
  });

  router.post('/payments/seed-demo', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const result = await dataStore.seedDemoEcommercePayments(workspaceId);
    await dataStore.addAuditLog(workspaceId, {
      actor: req.auth!.name,
      action: 'Loaded demo payment history',
      target: `${result.created} added, ${result.updated} updated`,
      ipAddress: req.ip || '127.0.0.1',
    });
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'payments' });
    return res.status(201).json({ ok: true, ...result });
  });

  router.post('/payments/sync', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const cfg = await dataStore.getEcommerceConfig(workspaceId);
    if (!cfg.paymentApiUrl) {
      return res.status(400).json({
        message: 'Configure a Payment API URL in Store Configuration before syncing.',
      });
    }
    try {
      const fetched = await fetchPaymentsFromApi(cfg);
      const summary = await dataStore.bulkUpsertEcommercePayments(workspaceId, fetched);
      const updatedCfg = await dataStore.updateEcommerceConfig(workspaceId, {
        lastPaymentSyncAt: new Date().toISOString(),
        lastPaymentSyncStatus: `Synced ${fetched.length} payments (${summary.created} new, ${summary.updated} updated)`,
      });
      await dataStore.addAuditLog(workspaceId, {
        actor: req.auth!.name,
        action: 'Synced payment history API',
        target: `${summary.created} new, ${summary.updated} updated`,
        ipAddress: req.ip || '127.0.0.1',
      });
      io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'payments' });
      return res.json({
        ok: true,
        fetched: fetched.length,
        ...summary,
        config: toPublicEcommerceConfig(updatedCfg),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Payment API sync failed.';
      await dataStore.updateEcommerceConfig(workspaceId, {
        lastPaymentSyncAt: new Date().toISOString(),
        lastPaymentSyncStatus: `Failed: ${message}`,
      });
      return res.status(400).json({ message });
    }
  });

  router.delete('/payments/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    await dataStore.deleteEcommercePayment(workspaceId, String(req.params.id));
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'payments' });
    return res.json({ ok: true });
  });

  return router;
}
