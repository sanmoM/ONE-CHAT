import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';

const sendMessageSchema = z.object({
  content: z.string().trim().max(4000),
  senderName: z.string().trim().min(1).max(120),
  senderAvatar: z.string().trim().max(400).optional(),
  isInternalNote: z.boolean().optional(),
  attachment: z
    .object({
      name: z.string().trim().min(1).max(200),
      size: z.string().trim().min(1).max(40),
      type: z.enum(['image', 'pdf', 'order']),
    })
    .optional(),
});

const patchConversationSchema = z.object({
  status: z.enum(['open', 'pending', 'resolved', 'snoozed']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  important: z.boolean().optional(),
  isSpam: z.boolean().optional(),
  assignedAgentId: z.string().trim().max(64).nullable().optional(),
  assignedTeam: z.string().trim().max(80).optional(),
  tags: z.array(z.string().trim().max(60)).optional(),
});

export function createInboxRouter(io: SocketIOServer): Router {
  const router = Router();

  router.get('/conversations', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const list = await dataStore.listConversations(workspaceId);
    return res.json(list);
  });

  router.post('/conversations/:id/messages', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid message payload' });
    }
    if (!parsed.data.content && !parsed.data.attachment) {
      return res.status(400).json({ message: 'Message content or attachment is required.' });
    }

    const workspaceId = getWorkspaceId(req);
    const convId = String(req.params.id);
    const updated = await dataStore.addConversationMessage(workspaceId, convId, {
      senderType: 'agent',
      senderName: parsed.data.senderName,
      senderAvatar: parsed.data.senderAvatar,
      content: parsed.data.content,
      isInternalNote: parsed.data.isInternalNote,
      attachment: parsed.data.attachment,
    });
    if (!updated) {
      return res.status(404).json({ message: 'Conversation not found' });
    }

    const latestMsg = updated.messages[updated.messages.length - 1];
    io.to(`workspace:${workspaceId}`).emit('message:created', {
      conversationId: updated.id,
      messageId: latestMsg?.id ?? '',
    });
    io.to(`workspace:${workspaceId}`).emit('conversation:updated', {
      conversationId: updated.id,
    });

    return res.json(updated);
  });

  router.post('/conversations/:id/simulate', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const convId = String(req.params.id);
    const updated = await dataStore.simulateIncomingReply(workspaceId, convId);
    if (!updated) {
      return res.status(404).json({ message: 'Conversation not found or simulation unsupported for channel' });
    }

    const latestMsg = updated.messages[updated.messages.length - 1];
    io.to(`workspace:${workspaceId}`).emit('message:created', {
      conversationId: updated.id,
      messageId: latestMsg?.id ?? '',
    });
    io.to(`workspace:${workspaceId}`).emit('notification:new', {
      id: `notif_${latestMsg?.id ?? Date.now()}`,
      title: `New ${updated.channel} reply`,
      detail: updated.lastMessagePreview.slice(0, 90),
      time: 'Just now',
      conversationId: updated.id,
    });

    return res.json(updated);
  });

  router.patch('/conversations/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
    const parsed = patchConversationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid conversation update' });
    }
    const workspaceId = getWorkspaceId(req);
    const updated = await dataStore.updateConversationMeta(
      workspaceId,
      String(req.params.id),
      parsed.data
    );
    if (!updated) {
      return res.status(404).json({ message: 'Conversation not found' });
    }
    io.to(`workspace:${workspaceId}`).emit('conversation:updated', {
      conversationId: updated.id,
    });
    return res.json(updated);
  });

  return router;
}
