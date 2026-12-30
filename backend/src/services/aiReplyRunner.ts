import { Server as SocketIOServer } from 'socket.io';
import { dataStore } from '../store/dataStore';
import type { Conversation, EcommerceOrder, Message } from '../types';
import {
  generateConversationAiReplyWithLeadCapture,
  stripAsterisks,
} from './geminiAi';

const inFlightAutoReplyConversations = new Set<string>();
const pendingRecheckConversations = new Set<string>();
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
  orderCreated?: EcommerceOrder;
  orderUpdated?: EcommerceOrder;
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
        const targetTeam = aiBundle.settings.handoffTeam?.trim() || 'Customer Operations';
        const nextTags = Array.from(new Set([...(conv.tags || []), 'human-handoff']));
        await dataStore.updateConversationAiMeta(workspaceId, conv.id, {
          assignedTeam: targetTeam,
          priority: 'urgent',
          status: 'open',
          tags: nextTags,
        });
        await dataStore.addConversationMessage(workspaceId, conv.id, {
          senderType: 'system',
          senderName: 'RelayDesk AI',
          content: `[AI Handoff] Auto-reply paused and routed to ${targetTeam} because customer mentioned "${matchedKeyword}".`,
          isInternalNote: true,
        });
        autoRepliedMessageIds.add(targetMsg.id);
        io.to(`workspace:${workspaceId}`).emit('conversation:updated', { conversationId: conv.id });
        io.to(`workspace:${workspaceId}`).emit('notification:new', {
          title: `Human handoff → ${targetTeam}`,
          body: `Keyword "${matchedKeyword}" detected from ${contactName}.`,
        });
        return {
          ok: false,
          statusCode: 200,
          error: `Routed to ${targetTeam} due to human handoff keyword "${matchedKeyword}".`,
        };
      }
    }
  }

  let replyText: string;
  let leadUpdated = false;
  let orderCreated: EcommerceOrder | undefined;
  let orderUpdated: EcommerceOrder | undefined;
  let cancelPrompt: { orderId: string; orderNumber: string; isBengali: boolean } | undefined;
  let mediaAttachment: Message['attachment'] | undefined;
  let aiConfidence: number | undefined;
  let aiSentiment: 'Positive' | 'Neutral' | 'Negative' | undefined;
  let aiIntent: string | undefined;
  let aiTranslatedText: string | undefined;
  let aiSummaryText: string | undefined;
  try {
    const gen = await generateConversationAiReplyWithLeadCapture({
      workspaceId,
      conversation: conv,
      contactName,
      settings: aiBundle.settings,
      knowledge: aiBundle.knowledge,
      targetMessageId: targetMsg?.id,
    });
    replyText = stripAsterisks(gen.replyText);
    leadUpdated = gen.leadUpdated;
    orderCreated = gen.orderCreated;
    orderUpdated = gen.orderUpdated;
    cancelPrompt = gen.cancelPrompt;
    mediaAttachment = gen.mediaAttachment;
    aiConfidence = gen.confidence;
    aiSentiment = gen.sentiment;
    aiIntent = gen.intent;
    aiTranslatedText = gen.translatedCustomerText;
    aiSummaryText = gen.conversationSummary;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate AI reply.';
    return { ok: false, statusCode: 502, error: message };
  }

  // Apply AI Intelligence settings: Auto-Translate, Sentiment Alerts, Intent Tagging, Auto-Summary
  const metaPatch: Partial<Pick<Conversation, 'assignedTeam' | 'priority' | 'status' | 'sentiment' | 'tags'>> = {};
  const tagSet = new Set<string>(conv.tags || []);
  let aiMetaChanged = false;

  if (
    aiBundle.settings.autoTranslate &&
    aiTranslatedText &&
    targetMsg &&
    targetMsg.senderType === 'customer' &&
    aiTranslatedText.trim().toLowerCase() !== (targetMsg.content || '').trim().toLowerCase()
  ) {
    const savedTrans = await dataStore.setMessageTranslation(
      workspaceId,
      conv.id,
      targetMsg.id,
      aiTranslatedText
    );
    if (savedTrans) aiMetaChanged = true;
  }

  if (aiBundle.settings.sentimentAlerts && aiSentiment) {
    if (conv.sentiment !== aiSentiment) {
      metaPatch.sentiment = aiSentiment;
      aiMetaChanged = true;
    }
    if (aiSentiment === 'Negative') {
      if (!tagSet.has('sentiment-alert')) {
        tagSet.add('sentiment-alert');
        metaPatch.tags = Array.from(tagSet);
        aiMetaChanged = true;
      }
      if (conv.priority === 'low' || conv.priority === 'normal') {
        metaPatch.priority = 'high';
        aiMetaChanged = true;
      }
      io.to(`workspace:${workspaceId}`).emit('notification:new', {
        title: 'Negative sentiment alert',
        body: `${contactName} sounds frustrated or urgent in ${conv.channel}.`,
      });
    }
  }

  if (aiBundle.settings.intentDetection && aiIntent) {
    await dataStore.recordAiIntent(workspaceId, aiIntent);
    const intentTag = `intent:${aiIntent.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    if (intentTag.length > 7 && !tagSet.has(intentTag)) {
      tagSet.add(intentTag);
      metaPatch.tags = Array.from(tagSet);
      aiMetaChanged = true;
    }
  }

  if (Object.keys(metaPatch).length > 0) {
    await dataStore.updateConversationAiMeta(workspaceId, conv.id, metaPatch);
  }

  if (aiBundle.settings.autoSummary && publicMessages.length > 6 && aiSummaryText) {
    const recentInternalNotes = conv.messages.slice(-6).filter((m) => m.isInternalNote);
    const alreadySummarizedRecently = recentInternalNotes.some((m) =>
      m.content.startsWith('[AI Summary]')
    );
    if (!alreadySummarizedRecently) {
      await dataStore.addConversationMessage(workspaceId, conv.id, {
        senderType: 'system',
        senderName: 'RelayDesk AI',
        content: `[AI Summary] ${aiSummaryText}`,
        isInternalNote: true,
      });
      await dataStore.recordAiUsage(workspaceId, { kind: 'summary' });
      aiMetaChanged = true;
    }
  }

  // Enforce Auto-Reply Confidence Threshold before dispatching autonomous replies
  if (
    isAutoReply &&
    aiBundle.settings.humanHandoffEnabled &&
    typeof aiConfidence === 'number' &&
    aiConfidence < aiBundle.settings.confidenceThreshold
  ) {
    const targetTeam = aiBundle.settings.handoffTeam?.trim() || 'Customer Operations';
    tagSet.add('low-confidence');
    tagSet.add('human-handoff');
    await dataStore.updateConversationAiMeta(workspaceId, conv.id, {
      assignedTeam: targetTeam,
      priority: conv.priority === 'low' || conv.priority === 'normal' ? 'high' : conv.priority,
      tags: Array.from(tagSet),
    });
    await dataStore.addConversationMessage(workspaceId, conv.id, {
      senderType: 'system',
      senderName: 'RelayDesk AI',
      content: `[AI Handoff] Auto-reply paused (confidence ${Math.round(aiConfidence * 100)}% < ${Math.round(aiBundle.settings.confidenceThreshold * 100)}% threshold) and routed to ${targetTeam}.`,
      isInternalNote: true,
    });
    if (targetMsg) {
      autoRepliedMessageIds.add(targetMsg.id);
    }
    io.to(`workspace:${workspaceId}`).emit('conversation:updated', { conversationId: conv.id });
    io.to(`workspace:${workspaceId}`).emit('notification:new', {
      title: `Low-confidence handoff → ${targetTeam}`,
      body: `${contactName} needs human review (${Math.round(aiConfidence * 100)}% confidence).`,
    });
    return {
      ok: false,
      statusCode: 200,
      error: `Paused auto-reply (${Math.round(aiConfidence * 100)}% < ${Math.round(aiBundle.settings.confidenceThreshold * 100)}% threshold) and routed to ${targetTeam}.`,
    };
  }

  if (leadUpdated) {
    io.to(`workspace:${workspaceId}`).emit('ai:updated', { kind: 'brain' });
  }
  const changedOrder = orderCreated || orderUpdated;
  if (changedOrder) {
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', {
      kind: 'orders',
      orderId: changedOrder.id,
      orderNumber: changedOrder.orderNumber,
    });
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'products' });
    io.to(`workspace:${workspaceId}`).emit('ecommerce:updated', { kind: 'payments' });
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
        let photoSent = false;
        if (mediaAttachment && mediaAttachment.type === 'image' && mediaAttachment.url) {
          const imgUrl = mediaAttachment.url.trim();
          const dataMatch = imgUrl.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/i);
          if (dataMatch) {
            const mime = dataMatch[1].toLowerCase();
            const buf = Buffer.from(dataMatch[2], 'base64');
            const fd = new FormData();
            fd.append('chat_id', chatId);
            fd.append('photo', new Blob([buf], { type: mime }), mediaAttachment.name || 'product.jpg');
            if (replyText.length <= 1000 && !cancelPrompt) {
              fd.append('caption', replyText);
            }
            if (replyToMsgId) {
              fd.append('reply_to_message_id', String(replyToMsgId));
            }
            const photoResp = await fetch(
              `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendPhoto`,
              { method: 'POST', body: fd }
            );
            const photoJson = (await photoResp.json()) as {
              ok?: boolean;
              result?: { message_id?: number };
            };
            if (photoResp.ok && photoJson.ok && photoJson.result?.message_id) {
              photoSent = true;
              delivered = true;
              externalMsgId = `tg_${chatId}_${photoJson.result.message_id}`;
              await dataStore.markTelegramMessageSeen(workspaceId, externalMsgId);
            }
          } else if (/^https?:\/\//i.test(imgUrl)) {
            const photoResp = await fetch(
              `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendPhoto`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  chat_id: chatId,
                  photo: imgUrl,
                  ...(replyText.length <= 1000 && !cancelPrompt ? { caption: replyText } : {}),
                  ...(replyToMsgId ? { reply_to_message_id: replyToMsgId } : {}),
                }),
              }
            );
            const photoJson = (await photoResp.json()) as {
              ok?: boolean;
              result?: { message_id?: number };
            };
            if (photoResp.ok && photoJson.ok && photoJson.result?.message_id) {
              photoSent = true;
              delivered = true;
              externalMsgId = `tg_${chatId}_${photoJson.result.message_id}`;
              await dataStore.markTelegramMessageSeen(workspaceId, externalMsgId);
            }
          }
        }

        const shouldSendText = !photoSent || replyText.length > 1000 || Boolean(cancelPrompt);
        if (shouldSendText) {
          const tgResp = await fetch(
            `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: chatId,
                text: replyText,
                ...(replyToMsgId ? { reply_to_message_id: replyToMsgId } : {}),
                ...(cancelPrompt
                  ? {
                      reply_markup: {
                        inline_keyboard: [
                          [
                            { text: 'হ্যাঁ (Yes)', callback_data: `cancel_yes:${cancelPrompt.orderId}` },
                            { text: 'না (No)', callback_data: `cancel_no:${cancelPrompt.orderId}` },
                          ],
                        ],
                      },
                    }
                  : {}),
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
      attachment: mediaAttachment,
      deliveryStatus: delivered ? 'delivered' : 'sent',
      channel: 'telegram',
      createdAt: nowIso,
    };

    const updated = await dataStore.appendTelegramMessage(workspaceId, conv.id, aiMsg, {});
    await dataStore.recordAiUsage(workspaceId, { isAutoReply, kind: 'reply' });
    if (targetMsg) {
      autoRepliedMessageIds.add(targetMsg.id);
    }

    io.to(`workspace:${workspaceId}`).emit('message:created', {
      conversationId: conv.id,
      messageId: aiMsg.id,
    });
    io.to(`workspace:${workspaceId}`).emit('conversation:updated', { conversationId: conv.id });
    io.to(`workspace:${workspaceId}`).emit('telegram:webhook', {
      kind: 'ai_reply',
      ok: true,
      timestamp: nowIso,
    });

    return {
      ok: true,
      conversation: updated,
      message: aiMsg,
      delivered,
      warning,
      orderCreated,
      orderUpdated,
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
        if (
          mediaAttachment &&
          mediaAttachment.type === 'image' &&
          mediaAttachment.url &&
          /^https?:\/\//i.test(mediaAttachment.url)
        ) {
          await fetch(url.toString(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              recipient: { id: psid },
              messaging_type: 'RESPONSE',
              message: {
                attachment: {
                  type: 'image',
                  payload: { url: mediaAttachment.url, is_reusable: true },
                },
              },
            }),
          }).catch(() => {});
        }
        const fbResp = await fetch(url.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: { id: psid },
            messaging_type: 'RESPONSE',
            message: {
              text: replyText,
              ...(cancelPrompt
                ? {
                    quick_replies: [
                      {
                        content_type: 'text',
                        title: 'হ্যাঁ (Yes)',
                        payload: `cancel_yes:${cancelPrompt.orderId}`,
                      },
                      {
                        content_type: 'text',
                        title: 'না (No)',
                        payload: `cancel_no:${cancelPrompt.orderId}`,
                      },
                    ],
                  }
                : {}),
            },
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
      attachment: mediaAttachment,
      deliveryStatus: delivered ? 'delivered' : 'sent',
      channel: 'facebook',
      createdAt: nowIso,
    };

    const updated = await dataStore.appendMessengerMessage(workspaceId, conv.id, aiMsg, {});
    await dataStore.recordAiUsage(workspaceId, { isAutoReply, kind: 'reply' });
    if (targetMsg) {
      autoRepliedMessageIds.add(targetMsg.id);
    }

    io.to(`workspace:${workspaceId}`).emit('message:created', {
      conversationId: conv.id,
      messageId: aiMsg.id,
    });
    io.to(`workspace:${workspaceId}`).emit('conversation:updated', { conversationId: conv.id });

    return {
      ok: true,
      conversation: updated,
      message: aiMsg,
      delivered,
      warning,
      orderCreated,
      orderUpdated,
    };
  }

  // Standard / Webchat / Other Inbox conversations
  const updated = await dataStore.addConversationMessage(workspaceId, conv.id, {
    senderType: 'ai',
    senderName: 'RelayDesk AI',
    content: replyText,
    attachment: mediaAttachment,
  });
  await dataStore.recordAiUsage(workspaceId, { isAutoReply, kind: 'reply' });
  if (targetMsg) {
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
    orderCreated,
    orderUpdated,
  };
}

async function getLatestPublicMessageForConversation(
  workspaceId: string,
  conversationId: string
): Promise<Message | undefined> {
  let conv: Conversation | null = null;
  if (conversationId.startsWith('conv_tg_')) {
    conv = await dataStore.getTelegramConversationById(workspaceId, conversationId);
  } else if (conversationId.startsWith('conv_fb_')) {
    conv = await dataStore.getMessengerConversationById(workspaceId, conversationId);
  } else {
    const convs = await dataStore.listConversations(workspaceId);
    conv = convs.find((c) => c.id === conversationId) ?? null;
  }
  if (!conv) return undefined;
  const publicMessages = [...conv.messages]
    .filter((m) => !m.isInternalNote)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return publicMessages[publicMessages.length - 1];
}

export async function maybeTriggerAutoAiReply(params: {
  workspaceId: string;
  conversationId: string;
  messageId: string;
  createdAtIso: string;
  io: SocketIOServer;
  skipAgeCheck?: boolean;
}): Promise<void> {
  const { workspaceId, conversationId, messageId, createdAtIso, io, skipAgeCheck = false } = params;
  const lockKey = `${workspaceId}:${conversationId}`;
  if (autoRepliedMessageIds.has(messageId)) {
    return;
  }
  if (inFlightAutoReplyConversations.has(lockKey)) {
    // Do not drop rapid follow-up messages while an earlier AI reply is in-flight
    pendingRecheckConversations.add(lockKey);
    return;
  }

  // Avoid auto-replying to old backlog messages imported during initial cold-start sync
  if (!skipAgeCheck) {
    const ageMs = Date.now() - new Date(createdAtIso).getTime();
    if (Number.isFinite(ageMs) && ageMs > 5 * 60 * 1000) {
      return;
    }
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
    if (pendingRecheckConversations.delete(lockKey)) {
      const latest = await getLatestPublicMessageForConversation(workspaceId, conversationId).catch(
        () => undefined
      );
      if (latest && latest.senderType === 'customer' && !autoRepliedMessageIds.has(latest.id)) {
        void maybeTriggerAutoAiReply({
          workspaceId,
          conversationId,
          messageId: latest.id,
          createdAtIso: latest.createdAt,
          io,
          skipAgeCheck: true,
        });
      }
    }
  }
}

export async function triggerAutoReplyActivationSweep(params: {
  workspaceId: string;
  io: SocketIOServer;
  activeConversationId?: string;
}): Promise<DispatchAiReplyResult | null> {
  const { workspaceId, io, activeConversationId } = params;
  const aiBundle = await dataStore.getAiBundle(workspaceId).catch(() => null);
  if (!aiBundle?.settings.enabled || !aiBundle.settings.autoReplyEnabled) {
    return null;
  }

  let activeResult: DispatchAiReplyResult | null = null;

  if (activeConversationId) {
    const latest = await getLatestPublicMessageForConversation(
      workspaceId,
      activeConversationId
    ).catch(() => undefined);
    if (latest && latest.senderType === 'customer' && !autoRepliedMessageIds.has(latest.id)) {
      const lockKey = `${workspaceId}:${activeConversationId}`;
      if (!inFlightAutoReplyConversations.has(lockKey)) {
        inFlightAutoReplyConversations.add(lockKey);
        try {
          activeResult = await dispatchAiReplyToConversation({
            workspaceId,
            conversationId: activeConversationId,
            io,
            targetMessageId: latest.id,
            isAutoReply: true,
          });
        } finally {
          inFlightAutoReplyConversations.delete(lockKey);
        }
      }
    }
  }

  // Sweep other recently active unanswered customer conversations (last 30 minutes) in background
  void (async () => {
    const [baseConvs, fbConvs, tgConvs] = await Promise.all([
      dataStore.listConversations(workspaceId).catch(() => []),
      dataStore.listMessengerConversations(workspaceId).catch(() => []),
      dataStore.listTelegramConversations(workspaceId).catch(() => []),
    ]);
    const map = new Map<string, Conversation>();
    for (const c of [...tgConvs, ...fbConvs, ...baseConvs]) {
      if (!map.has(c.id)) map.set(c.id, c);
    }

    const recentThresholdMs = Date.now() - 30 * 60 * 1000;
    for (const conv of map.values()) {
      if (conv.id === activeConversationId || conv.isSpam || conv.status === 'resolved') continue;
      const publicMsgs = [...conv.messages]
        .filter((m) => !m.isInternalNote)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      const latest = publicMsgs[publicMsgs.length - 1];
      if (!latest || latest.senderType !== 'customer' || autoRepliedMessageIds.has(latest.id)) {
        continue;
      }
      const msgMs = new Date(latest.createdAt).getTime();
      if (!Number.isFinite(msgMs) || msgMs < recentThresholdMs) {
        continue;
      }
      await maybeTriggerAutoAiReply({
        workspaceId,
        conversationId: conv.id,
        messageId: latest.id,
        createdAtIso: latest.createdAt,
        io,
        skipAgeCheck: true,
      });
    }
  })();

  return activeResult;
}
