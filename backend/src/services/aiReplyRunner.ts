import { Server as SocketIOServer } from 'socket.io';
import { dataStore } from '../store/dataStore';
import type { Conversation, Message } from '../types';
import { generateConversationAiReply } from './geminiAi';

const inFlightAutoReplyConversations = new Set<string>();
const autoRepliedMessageIds = new Set<string>();

function extractTelegramReplyToId(chatId: string, targetMessageId?: string): number | undefined {
  if (!targetMessageId) return undefined;
  const prefix = `tg_${chatId}_`;
  if (!targetMessageId.startsWith(prefix)) return undefined;
  const num = Number(targetMessageId.slice(prefix.length));
  return Number.isSafeInteger(num) && num > 0 ? num : undefined;
}

export interface DispatchAiReplyResult {
  ok: boolean;
  conversation?: Conversation | null;
  message?: Message;
  delivered?: boolean;
  warning?: string;
  error?: string;
  statusCode?: number;
}

export async function dispatchAiReplyToConversation(params: {
  workspaceId: string;
  conversationId: string;
  io: SocketIOServer;
  targetMessageId?: string;
  isAutoReply?: boolean;
}): Promise<DispatchAiReplyResult> {
  const { workspaceId, conversationId, io, targetMessageId, isAutoReply = false } = params;

  const aiBundle = await dataStore.getAiBundle(workspaceId);
  if (!aiBundle.settings.enabled) {
    return {
      ok: false,
      statusCode: 400,
      error: 'AI Copilot is disabled in the AI module. Enable it in AI Assistant first.',
    };
  }

  if (isAutoReply && !aiBundle.settings.autoReplyEnabled) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Autonomous Auto-Reply is disabled in the AI module.',
    };
  }

  let conv: (Conversation & { psid?: string }) | null = null;
  let contactName = 'Customer';

  if (conversationId.startsWith('conv_tg_')) {
    conv = await dataStore.getTelegramConversationById(workspaceId, conversationId);
    if (conv) {
      const tgContacts = await dataStore.listTelegramContacts(workspaceId);
      contactName = tgContacts.find((c) => c.id === conv!.contactId)?.name || contactName;
    }
  } else if (conversationId.startsWith('conv_fb_')) {
    conv = await dataStore.getMessengerConversationById(workspaceId, conversationId);
    if (conv) {
      const fbContacts = await dataStore.listMessengerContacts(workspaceId);
      contactName = fbContacts.find((c) => c.id === conv!.contactId)?.name || contactName;
    }
  } else {
    const [convs, contacts] = await Promise.all([
      dataStore.listConversations(workspaceId),
      dataStore.listContacts(workspaceId),
    ]);
    conv = convs.find((c) => c.id === conversationId) ?? null;
    if (conv) {
      contactName = contacts.find((c) => c.id === conv!.contactId)?.name || contactName;
    }
  }

  if (!conv) {
    return {
      ok: false,
      statusCode: 404,
      error: 'Conversation not found.',
    };
  }

  const publicMessages = [...conv.messages]
    .filter((m) => !m.isInternalNote)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const targetMsg = targetMessageId
    ? publicMessages.find((m) => m.id === targetMessageId)
    : [...publicMessages].reverse().find((m) => m.senderType === 'customer') ||
      publicMessages[publicMessages.length - 1];

  if (isAutoReply) {
    if (!targetMsg || targetMsg.senderType !== 'customer') {
      return { ok: false, statusCode: 200, error: 'No customer message awaiting reply.' };
    }
    if (autoRepliedMessageIds.has(targetMsg.id)) {
      return { ok: false, statusCode: 200, error: 'Already auto-replied to this message.' };
    }
    if (
      aiBundle.settings.humanHandoffEnabled &&
      aiBundle.settings.handoffKeywords.length > 0
    ) {
      const lowerText = (targetMsg.content || '').toLowerCase();
      const matchedKeyword = aiBundle.settings.handoffKeywords.find((kw) =>
        lowerText.includes(kw.toLowerCase())
      );
      if (matchedKeyword) {
        return {
          ok: false,
          statusCode: 200,
          error: `Skipped auto-reply due to human handoff keyword "${matchedKeyword}".`,
        };
      }
    }
  }

  let replyText: string;
  try {
    replyText = await generateConversationAiReply({
      workspaceId,
      conversation: conv,
      contactName,
      settings: aiBundle.settings,
      knowledge: aiBundle.knowledge,
      targetMessageId: targetMsg?.id,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate AI reply.';
    return { ok: false, statusCode: 502, error: message };
  }

  const nowIso = new Date().toISOString();
  let delivered = false;
  let warning: string | undefined;
  let externalMsgId: string | undefined;

  if (conv.id.startsWith('conv_tg_')) {
    const cfg = await dataStore.getTelegramConfig(workspaceId);
    const botToken = cfg.botToken?.trim() || process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
    const chatId = conv.psid || conv.id.replace(/^conv_tg_/, '');
    if (!botToken) {
      warning = 'AI reply saved in inbox, but Telegram Bot Token is not configured on the server.';
    } else if (!/^-?\d{3,24}$/.test(chatId)) {
      warning = 'Invalid Telegram chat ID.';
    } else {
      try {
        const replyToMsgId = extractTelegramReplyToId(chatId, targetMessageId);
        const tgResp = await fetch(
          `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text: replyText,
              ...(replyToMsgId ? { reply_to_message_id: replyToMsgId } : {}),
            }),
          }
        );
        const tgJson = (await tgResp.json()) as {
          ok?: boolean;
          description?: string;
          result?: { message_id?: number };
        };
        if (tgResp.ok && tgJson.ok && tgJson.result?.message_id) {
          delivered = true;
          externalMsgId = `tg_${chatId}_${tgJson.result.message_id}`;
          await dataStore.markTelegramMessageSeen(workspaceId, externalMsgId);
        } else {
          warning = tgJson.description || `Telegram Bot API returned HTTP ${tgResp.status}`;
        }
      } catch (err) {
        warning = err instanceof Error ? err.message : 'Failed to reach Telegram Bot API';
      }
    }

    const aiMsg: Message = {
      id: externalMsgId || `m_ai_${Date.now()}`,
      conversationId: conv.id,
      senderType: 'ai',
      senderName: 'RelayDesk AI',
      content: replyText,
      deliveryStatus: delivered ? 'delivered' : 'sent',
      channel: 'telegram',
      createdAt: nowIso,
    };

    const updated = await dataStore.appendTelegramMessage(workspaceId, conv.id, aiMsg, {});
    await dataStore.recordAiUsage(workspaceId, { isAutoReply, kind: 'reply' });
    if (isAutoReply && targetMsg) {
      autoRepliedMessageIds.add(targetMsg.id);
    }

    io.emit('message:created', { conversationId: conv.id, messageId: aiMsg.id });
    io.emit('conversation:updated', { conversationId: conv.id });
    io.emit('telegram:webhook', { kind: 'ai_reply', ok: true, timestamp: nowIso });

    return {
      ok: true,
      conversation: updated,
      message: aiMsg,
      delivered,
      warning,
    };
  }

  if (conv.id.startsWith('conv_fb_')) {
    const cfg = await dataStore.getMessengerConfig(workspaceId);
    const pageToken = cfg.pageAccessToken?.trim() || process.env.MESSENGER_PAGE_ACCESS_TOKEN?.trim() || '';
    const psid = conv.psid || conv.id.replace(/^conv_fb_/, '');
    if (!pageToken) {
      warning = 'AI reply saved in inbox, but Messenger Page Access Token is missing on the server.';
    } else if (!/^[0-9]{5,32}$/.test(psid)) {
      warning = 'Invalid Messenger recipient PSID format.';
    } else {
      try {
        const url = new URL('https://graph.facebook.com/v21.0/me/messages');
        url.searchParams.set('access_token', pageToken);
        const fbResp = await fetch(url.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: { id: psid },
            messaging_type: 'RESPONSE',
            message: { text: replyText },
          }),
        });
        const fbJson = (await fbResp.json()) as {
          message_id?: string;
          error?: { message?: string };
        };
        if (fbResp.ok && fbJson.message_id) {
          delivered = true;
          externalMsgId = fbJson.message_id;
          await dataStore.markMessengerMessageSeen(workspaceId, externalMsgId);
        } else {
          warning = fbJson.error?.message || `Meta Graph API returned HTTP ${fbResp.status}`;
        }
      } catch (err) {
        warning = err instanceof Error ? err.message : 'Failed to reach Meta Graph API';
      }
    }

    const aiMsg: Message = {
      id: externalMsgId || `m_ai_${Date.now()}`,
      conversationId: conv.id,
      senderType: 'ai',
      senderName: 'RelayDesk AI',
      content: replyText,
      deliveryStatus: delivered ? 'delivered' : 'sent',
      channel: 'facebook',
      createdAt: nowIso,
    };

    const updated = await dataStore.appendMessengerMessage(workspaceId, conv.id, aiMsg, {});
    await dataStore.recordAiUsage(workspaceId, { isAutoReply, kind: 'reply' });
    if (isAutoReply && targetMsg) {
      autoRepliedMessageIds.add(targetMsg.id);
    }

    io.emit('message:created', { conversationId: conv.id, messageId: aiMsg.id });
    io.emit('conversation:updated', { conversationId: conv.id });

    return {
      ok: true,
      conversation: updated,
      message: aiMsg,
      delivered,
      warning,
    };
  }

  // Standard / Webchat / Other Inbox conversations
  const updated = await dataStore.addConversationMessage(workspaceId, conv.id, {
    senderType: 'ai',
    senderName: 'RelayDesk AI',
    content: replyText,
  });
  await dataStore.recordAiUsage(workspaceId, { isAutoReply, kind: 'reply' });
  if (isAutoReply && targetMsg) {
    autoRepliedMessageIds.add(targetMsg.id);
  }

  const latestMsg = updated?.messages[updated.messages.length - 1];
  io.to(`workspace:${workspaceId}`).emit('message:created', {
    conversationId: conv.id,
    messageId: latestMsg?.id ?? '',
  });
  io.to(`workspace:${workspaceId}`).emit('conversation:updated', {
    conversationId: conv.id,
  });

  return {
    ok: true,
    conversation: updated,
    message: latestMsg,
    delivered: true,
  };
}

export async function maybeTriggerAutoAiReply(params: {
  workspaceId: string;
  conversationId: string;
  messageId: string;
  createdAtIso: string;
  io: SocketIOServer;
}): Promise<void> {
  const { workspaceId, conversationId, messageId, createdAtIso, io } = params;
  const lockKey = `${workspaceId}:${conversationId}`;
  if (inFlightAutoReplyConversations.has(lockKey) || autoRepliedMessageIds.has(messageId)) {
    return;
  }

  // Avoid auto-replying to old backlog messages imported during initial sync
  const ageMs = Date.now() - new Date(createdAtIso).getTime();
  if (Number.isFinite(ageMs) && ageMs > 5 * 60 * 1000) {
    return;
  }

  const aiBundle = await dataStore.getAiBundle(workspaceId).catch(() => null);
  if (!aiBundle?.settings.enabled || !aiBundle.settings.autoReplyEnabled) {
    return;
  }

  inFlightAutoReplyConversations.add(lockKey);
  try {
    await dispatchAiReplyToConversation({
      workspaceId,
      conversationId,
      io,
      targetMessageId: messageId,
      isAutoReply: true,
    });
  } catch {
    // Non-fatal background auto-reply failure
  } finally {
    inFlightAutoReplyConversations.delete(lockKey);
  }
}
