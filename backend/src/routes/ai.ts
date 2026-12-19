import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import {
  dispatchAiReplyToConversation,
  triggerAutoReplyActivationSweep,
} from '../services/aiReplyRunner';
import { generateConversationSuggestions, runAiSandboxTask } from '../services/geminiAi';
import { dataStore } from '../store/dataStore';
import type { Conversation } from '../types';

const aiSettingsSchema = z.object({
  enabled: z.boolean(),
  tone: z.enum(['Professional', 'Friendly', 'Concise']),
  replySuggestions: z.boolean(),
  autoReplyEnabled: z.boolean(),
  autoSummary: z.boolean(),
  autoTranslate: z.boolean(),
  targetLanguage: z.string().trim().min(2).max(60),
  sentimentAlerts: z.boolean(),
  intentDetection: z.boolean(),
  humanHandoffEnabled: z.boolean(),
  handoffKeywords: z.array(z.string().trim().min(1).max(60)),
  handoffTeam: z.string().trim().min(1).max(80),
  confidenceThreshold: z.number().min(0).max(1),
  collectLeadInfo: z.boolean().optional(),
});

const autoReplyToggleSchema = z.object({
  enabled: z.boolean(),
  activeConversationId: z.string().trim().max(160).optional(),
});

const knowledgeSchema = z.object({
  title: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(80),
  content: z.string().trim().min(5).max(8000),
});

const brainEntryCreateSchema = z.object({
  scope: z.enum(['global', 'user']).default('global'),
  contactId: z.string().trim().max(160).optional(),
  contactName: z.string().trim().max(160).optional(),
  kind: z.enum(['brain_fact', 'human_message', 'instruction']).default('brain_fact'),
  title: z.string().trim().min(2).max(160),
  content: z.string().trim().min(2).max(8000),
  language: z.string().trim().min(2).max(40).default('Auto'),
  active: z.boolean().default(true),
});

const brainEntryPatchSchema = z.object({
  scope: z.enum(['global', 'user']).optional(),
  contactId: z.string().trim().max(160).optional(),
  contactName: z.string().trim().max(160).optional(),
  kind: z.enum(['brain_fact', 'human_message', 'instruction']).optional(),
  title: z.string().trim().min(2).max(160).optional(),
  content: z.string().trim().min(2).max(8000).optional(),
  language: z.string().trim().min(2).max(40).optional(),
  active: z.boolean().optional(),
});

const userProfileUpsertSchema = z.object({
  collectedName: z.string().trim().max(160).optional(),
  collectedPhone: z.string().trim().max(60).optional(),
  collectedEmail: z.string().trim().max(180).optional(),
  summaryNotes: z.string().trim().max(2000).optional(),
  channel: z
    .enum(['whatsapp', 'instagram', 'facebook', 'telegram', 'tiktok', 'linkedin', 'webchat'])
    .optional(),
  conversationId: z.string().trim().max(160).optional(),
});

const aiReplySchema = z.object({
  targetMessageId: z.string().trim().max(160).optional(),
});

const sandboxSchema = z.object({
  conversationId: z.string().trim().min(1).max(160),
  task: z.enum(['summary', 'reply', 'translate', 'sentiment', 'intent']),
});

async function loadConversationAndContact(
  workspaceId: string,
  conversationId: string
): Promise<{ conversation: Conversation | null; contactName: string }> {
  if (conversationId.startsWith('conv_tg_')) {
    const [conv, contacts] = await Promise.all([
      dataStore.getTelegramConversationById(workspaceId, conversationId),
      dataStore.listTelegramContacts(workspaceId),
    ]);
    const contactName = conv
      ? contacts.find((c) => c.id === conv.contactId)?.name || 'Customer'
      : 'Customer';
    return { conversation: conv, contactName };
  }
  if (conversationId.startsWith('conv_fb_')) {
    const [conv, contacts] = await Promise.all([
      dataStore.getMessengerConversationById(workspaceId, conversationId),
      dataStore.listMessengerContacts(workspaceId),
    ]);
    const contactName = conv
      ? contacts.find((c) => c.id === conv.contactId)?.name || 'Customer'
      : 'Customer';
    return { conversation: conv, contactName };
  }
  const [convs, contacts] = await Promise.all([
    dataStore.listConversations(workspaceId),
    dataStore.listContacts(workspaceId),
  ]);
  const conv = convs.find((c) => c.id === conversationId) ?? null;
  const contactName = conv
    ? contacts.find((c) => c.id === conv.contactId)?.name || 'Customer'
    : 'Customer';
  return { conversation: conv, contactName };
}

export function createAiRouter(io: SocketIOServer): Router {
  const router = Router();

  router.get('/overview', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const bundle = await dataStore.getAiBundle(workspaceId);
    return res.json(bundle);
  });

  router.put('/settings', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = aiSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid AI settings' });
    }
    const workspaceId = getWorkspaceId(req);
    const prev = await dataStore.getAiBundle(workspaceId);
    const updated = await dataStore.updateAiSettings(workspaceId, parsed.data);
    io.to(`workspace:${workspaceId}`).emit('ai:updated', {
      enabled: updated.enabled,
      autoReplyEnabled: updated.autoReplyEnabled,
    });
    if (updated.enabled && updated.autoReplyEnabled && !(prev.settings.enabled && prev.settings.autoReplyEnabled)) {
      void triggerAutoReplyActivationSweep({ workspaceId, io });
    }
    return res.json(updated);
  });

  router.post('/auto-reply', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = autoReplyToggleSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid auto-reply toggle request' });
    }
    const workspaceId = getWorkspaceId(req);
    const current = await dataStore.getAiBundle(workspaceId);
    const updated = await dataStore.updateAiSettings(workspaceId, {
      ...current.settings,
      enabled: parsed.data.enabled ? true : current.settings.enabled,
      autoReplyEnabled: parsed.data.enabled,
    });

    io.to(`workspace:${workspaceId}`).emit('ai:updated', {
      enabled: updated.enabled,
      autoReplyEnabled: updated.autoReplyEnabled,
    });

    if (!parsed.data.enabled) {
      return res.json({
        settings: updated,
        replied: false,
      });
    }

    const activeResult = await triggerAutoReplyActivationSweep({
      workspaceId,
      io,
      activeConversationId: parsed.data.activeConversationId,
    });

    return res.json({
      settings: updated,
      replied: Boolean(activeResult?.ok),
      conversation: activeResult?.conversation,
      message: activeResult?.message,
      delivered: activeResult?.delivered,
      warning: activeResult?.warning || (activeResult && !activeResult.ok ? activeResult.error : undefined),
    });
  });

  router.post('/knowledge', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = knowledgeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid knowledge item' });
    }
    const workspaceId = getWorkspaceId(req);
    const created = await dataStore.addAiKnowledge(workspaceId, parsed.data);
    io.to(`workspace:${workspaceId}`).emit('ai:updated', { kind: 'knowledge' });
    return res.status(201).json(created);
  });

  router.delete('/knowledge/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    await dataStore.deleteAiKnowledge(workspaceId, String(req.params.id));
    io.to(`workspace:${workspaceId}`).emit('ai:updated', { kind: 'knowledge' });
    return res.json({ ok: true });
  });

  // ---------------- AI BRAIN & USER LEAD DATABASE ----------------
  router.get('/brain', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const contactId =
      typeof req.query.contactId === 'string' ? req.query.contactId.trim() : undefined;
    const [entries, userProfiles] = await Promise.all([
      dataStore.listAiBrainEntries(workspaceId, contactId ? { contactId } : undefined),
      dataStore.listAiUserProfiles(workspaceId),
    ]);
    return res.json({ entries, userProfiles });
  });

  router.post('/brain/entries', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = brainEntryCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid brain entry' });
    }
    if (parsed.data.scope === 'user' && !parsed.data.contactId?.trim()) {
      return res
        .status(400)
        .json({ message: 'Select a user/contact for user-specific brain entries.' });
    }
    const workspaceId = getWorkspaceId(req);
    const created = await dataStore.createAiBrainEntry(workspaceId, parsed.data);
    io.to(`workspace:${workspaceId}`).emit('ai:updated', { kind: 'brain' });
    return res.status(201).json(created);
  });

  router.patch('/brain/entries/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = brainEntryPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid brain entry update' });
    }
    const workspaceId = getWorkspaceId(req);
    const updated = await dataStore.updateAiBrainEntry(
      workspaceId,
      String(req.params.id),
      parsed.data
    );
    if (!updated) {
      return res.status(404).json({ message: 'Brain entry not found.' });
    }
    io.to(`workspace:${workspaceId}`).emit('ai:updated', { kind: 'brain' });
    return res.json(updated);
  });

  router.delete('/brain/entries/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    await dataStore.deleteAiBrainEntry(workspaceId, String(req.params.id));
    io.to(`workspace:${workspaceId}`).emit('ai:updated', { kind: 'brain' });
    return res.json({ ok: true });
  });

  router.put('/brain/users/:contactId', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = userProfileUpsertSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: parsed.error.issues[0]?.message || 'Invalid user profile data' });
    }
    const workspaceId = getWorkspaceId(req);
    const contactId = String(req.params.contactId || '').trim();
    if (!contactId) {
      return res.status(400).json({ message: 'Contact ID is required.' });
    }
    const saved = await dataStore.upsertAiUserProfile(workspaceId, contactId, {
      ...parsed.data,
      overwrite: true,
    });
    io.to(`workspace:${workspaceId}`).emit('ai:updated', { kind: 'brain' });
    io.to(`workspace:${workspaceId}`).emit('conversation:updated', { conversationId: saved.conversationId || '' });
    return res.json(saved);
  });

  router.delete('/brain/users/:contactId', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    await dataStore.deleteAiUserProfile(workspaceId, String(req.params.contactId));
    io.to(`workspace:${workspaceId}`).emit('ai:updated', { kind: 'brain' });
    return res.json({ ok: true });
  });

  router.post(
    '/conversations/:conversationId/reply',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const parsed = aiReplySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid AI reply request' });
      }
      const workspaceId = getWorkspaceId(req);
      const conversationId = String(req.params.conversationId || '').trim();
      const result = await dispatchAiReplyToConversation({
        workspaceId,
        conversationId,
        io,
        targetMessageId: parsed.data.targetMessageId,
        isAutoReply: false,
      });

      if (!result.ok) {
        return res
          .status(result.statusCode || 400)
          .json({ message: result.error || 'Failed to send AI reply.' });
      }

      io.to(`workspace:${workspaceId}`).emit('ai:updated', { kind: 'reply' });
      return res.json({
        conversation: result.conversation,
        message: result.message,
        delivered: result.delivered,
        warning: result.warning,
      });
    }
  );

  router.post(
    '/conversations/:conversationId/suggestions',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const workspaceId = getWorkspaceId(req);
      const conversationId = String(req.params.conversationId || '').trim();
      const aiBundle = await dataStore.getAiBundle(workspaceId);
      if (!aiBundle.settings.enabled) {
        return res.status(400).json({
          message: 'AI Copilot is disabled in the AI module. Enable it in AI Assistant first.',
        });
      }

      const { conversation, contactName } = await loadConversationAndContact(
        workspaceId,
        conversationId
      );
      if (!conversation) {
        return res.status(404).json({ message: 'Conversation not found.' });
      }

      try {
        const suggestions = await generateConversationSuggestions({
          workspaceId,
          conversation,
          contactName,
          settings: aiBundle.settings,
          knowledge: aiBundle.knowledge,
        });
        await dataStore.recordAiUsage(workspaceId, { kind: 'suggestion' });
        return res.json({ suggestions });
      } catch (err) {
        return res.status(502).json({
          message: err instanceof Error ? err.message : 'Failed to generate AI suggestions.',
        });
      }
    }
  );

  router.post('/sandbox', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = sandboxSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid sandbox request' });
    }
    const workspaceId = getWorkspaceId(req);
    const aiBundle = await dataStore.getAiBundle(workspaceId);
    if (!aiBundle.settings.enabled) {
      return res.status(400).json({
        message: 'AI Copilot is disabled in the AI module. Toggle "Copilot Active" on first.',
      });
    }

    const { conversation, contactName } = await loadConversationAndContact(
      workspaceId,
      parsed.data.conversationId
    );
    if (!conversation) {
      return res.status(404).json({ message: 'Conversation not found.' });
    }

    try {
      const output = await runAiSandboxTask({
        workspaceId,
        task: parsed.data.task,
        conversation,
        contactName,
        settings: aiBundle.settings,
        knowledge: aiBundle.knowledge,
      });
      await dataStore.recordAiUsage(workspaceId, {
        kind: parsed.data.task === 'summary' ? 'summary' : 'suggestion',
      });
      return res.json({ output });
    } catch (err) {
      return res.status(502).json({
        message: err instanceof Error ? err.message : 'AI preview failed.',
      });
    }
  });

  return router;
}
