import crypto from 'node:crypto';
import { Express, Request, Response } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { checkChannelAllowed, getChannelEntitlements } from '../lib/plans';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { getPublicNgrokUrl } from '../services/ngrokTunnel';
import { maybeTriggerAutoAiReply } from '../services/aiReplyRunner';
import { dataStore, StoredTelegramConfig } from '../store/dataStore';
import { maskSecret, timingSafeStringEqual } from '../utils/crypto';
import {
  resolveWebhookPublicOrigin,
  type ResolvedWebhookOrigin,
} from '../utils/publicOrigin';

const BOT_TOKEN_REGEX = /^\d{5,15}:[A-Za-z0-9_-]{20,100}$/;
const FILE_ID_REGEX = /^[A-Za-z0-9_-]{6,220}$/;

function getActiveBotToken(cfg: StoredTelegramConfig): string {
  return cfg.botToken?.trim() || process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
}

function getActiveBotUsername(cfg: StoredTelegramConfig): string {
  const raw = cfg.botUsername?.trim() || process.env.TELEGRAM_BOT_USERNAME?.trim() || '';
  if (!raw) return '';
  return raw.startsWith('@') ? raw : `@${raw}`;
}

function getActiveWebhookSecret(cfg: StoredTelegramConfig): string {
  return cfg.webhookSecret?.trim() || process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || '';
}

function signTelegramMedia(botToken: string, workspaceId: string, fileId: string): string {
  return crypto
    .createHmac('sha256', botToken)
    .update(`${workspaceId}:${fileId}`)
    .digest('hex')
    .slice(0, 24);
}

function buildTelegramMediaUrl(
  botToken: string,
  workspaceId: string,
  fileId: string
): string | undefined {
  if (!botToken || !FILE_ID_REGEX.test(fileId)) return undefined;
  const sig = signTelegramMedia(botToken, workspaceId, fileId);
  return `/api/telegram/media/${encodeURIComponent(fileId)}?ws=${encodeURIComponent(workspaceId)}&sig=${sig}`;
}

function buildTelegramChannelAccount(cfg: StoredTelegramConfig, reqOrigin?: string) {
  const activeToken = getActiveBotToken(cfg);
  const activeUsername = getActiveBotUsername(cfg);
  const configured = Boolean(activeToken) || Boolean(activeUsername) || Boolean(cfg.verifiedAt);

  if (!configured) {
    return null;
  }

  const isConnected = (Boolean(activeToken) || Boolean(cfg.verifiedAt)) && !cfg.disconnected;

  return {
    id: 'ch_tg_live',
    type: 'telegram' as const,
    name: cfg.botDisplayName || 'Telegram Support Bot',
    handle: activeUsername || (cfg.botId ? `Bot ${cfg.botId}` : '@BotFather'),
    status: cfg.disconnected
      ? ('disconnected' as const)
      : isConnected
      ? ('connected' as const)
      : ('attention' as const),
    webhookHealthy: isConnected,
    inboundToday: cfg.inboundToday,
    avgResponseTime: cfg.inboundToday > 0 ? 'Live' : '—',
    connectedAt: cfg.verifiedAt ? cfg.verifiedAt.slice(0, 10) : undefined,
    autoAssignTeam: cfg.autoAssignTeam,
    webhookUrl:
      cfg.webhookUrl ||
      (reqOrigin ? `${reqOrigin}/api/webhooks/telegram` : '/api/webhooks/telegram'),
    oauthConnectedAs: activeToken
      ? cfg.mode === 'webhook'
        ? `Webhook Live · Token ${maskSecret(activeToken)}`
        : `Bot API Polling · Token ${maskSecret(activeToken)}`
      : 'Add @BotFather Token to Connect',
    platformIdLabel: 'Telegram Bot Username',
    platformIdValue: activeUsername || undefined,
    businessAccountId: cfg.botId || undefined,
    verifyTokenHint: maskSecret(getActiveWebhookSecret(cfg)),
    oauthScopes: ['bot:getMe', 'bot:getUpdates', 'bot:setWebhook', 'bot:sendMessage'],
    webhookEvents: ['message', 'edited_message', 'callback_query'],
    lastWebhookTestAt: cfg.lastEventAt
      ? cfg.lastEventAt.slice(0, 16).replace('T', ' ') + ' UTC'
      : cfg.verifiedAt
      ? cfg.verifiedAt.slice(0, 16).replace('T', ' ') + ' UTC'
      : undefined,
    apiRequirementNote: !activeToken
      ? 'BotFather token is required to receive and reply to Telegram messages.'
      : undefined,
  };
}

async function getTelegramSnapshot(
  workspaceId: string,
  originInfo?: ResolvedWebhookOrigin | string
) {
  const resolved: ResolvedWebhookOrigin =
    typeof originInfo === 'string'
      ? {
          origin: originInfo,
          source: getPublicNgrokUrl() ? 'ngrok' : 'request',
          isPublicHttps: originInfo.startsWith('https://'),
        }
      : originInfo || { origin: undefined, source: 'local', isPublicHttps: false };
  const reqOrigin = resolved.origin;

  const [cfg, events, conversations, contacts] = await Promise.all([
    dataStore.getTelegramConfig(workspaceId),
    dataStore.listTelegramWebhookLogs(workspaceId),
    dataStore.listTelegramConversations(workspaceId),
    dataStore.listTelegramContacts(workspaceId),
  ]);

  const activeToken = getActiveBotToken(cfg);
  const activeUsername = getActiveBotUsername(cfg);
  let activeSecret = getActiveWebhookSecret(cfg);
  if (!activeSecret) {
    activeSecret = crypto.randomBytes(16).toString('hex');
    await dataStore.updateTelegramConfig(workspaceId, { webhookSecret: activeSecret });
  }

  return {
    channel: buildTelegramChannelAccount(cfg, reqOrigin),
    config: {
      callbackPath: '/api/webhooks/telegram',
      publicBaseUrl: reqOrigin || null,
      publicOriginSource: resolved.source,
      isPublicHttps: resolved.isPublicHttps,
      isPreviewGated: Boolean(resolved.isPreviewGated),
      botUsername: activeUsername,
      botDisplayName: cfg.botDisplayName,
      botId: cfg.botId,
      autoAssignTeam: cfg.autoAssignTeam,
      mode: cfg.mode,
      webhookUrl: cfg.webhookUrl,
      hasBotToken: Boolean(activeToken),
      botTokenMasked: maskSecret(activeToken),
      botTokenFromEnv: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()) && !cfg.botToken?.trim(),
      hasWebhookSecret: Boolean(activeSecret),
      webhookSecretMasked: maskSecret(activeSecret),
      webhookSecretFromEnv:
        Boolean(process.env.TELEGRAM_WEBHOOK_SECRET?.trim()) && !cfg.webhookSecret?.trim(),
      verifiedAt: cfg.verifiedAt,
      lastEventAt: cfg.lastEventAt,
      disconnected: cfg.disconnected,
    },
    events,
    conversations,
    contacts,
  };
}

const tgProfileEnrichAttemptedAt = new Map<string, number>();

async function enrichTelegramUserAvatar(
  workspaceId: string,
  tgUserId: string,
  chatId: string,
  botToken: string,
  io: SocketIOServer,
  force = false
): Promise<string | undefined> {
  if (!/^\d{3,24}$/.test(tgUserId) || !BOT_TOKEN_REGEX.test(botToken)) return undefined;
  const cacheKey = `${workspaceId}:${tgUserId}`;
  const lastAttempt = tgProfileEnrichAttemptedAt.get(cacheKey) ?? 0;
  if (!force && Date.now() - lastAttempt < 30 * 60 * 1000) {
    return undefined;
  }
  tgProfileEnrichAttemptedAt.set(cacheKey, Date.now());

  try {
    const url = new URL(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/getUserProfilePhotos`);
    url.searchParams.set('user_id', tgUserId);
    url.searchParams.set('limit', '1');
    const resp = await fetch(url.toString(), { method: 'GET' });
    if (!resp.ok) return undefined;
    const json = (await resp.json()) as {
      ok?: boolean;
      result?: {
        photos?: Array<Array<{ file_id?: string; width?: number }>>;
      };
    };
    const sizes = json.result?.photos?.[0];
    if (!Array.isArray(sizes) || sizes.length === 0) return undefined;
    const chosen = sizes[Math.min(sizes.length - 1, 1)] || sizes[0];
    if (!chosen?.file_id) return undefined;

    const avatarUrl = buildTelegramMediaUrl(botToken, workspaceId, chosen.file_id);
    if (!avatarUrl) return undefined;

    const changed = await dataStore.enrichTelegramProfile(workspaceId, chatId, avatarUrl);
    if (changed) {
      io.emit('conversation:updated', { conversationId: `conv_tg_${chatId}` });
    }
    return avatarUrl;
  } catch {
    return undefined;
  }
}

interface TelegramPhotoSize {
  file_id?: string;
  file_size?: number;
  width?: number;
  height?: number;
}

interface TelegramUpdatePayload {
  update_id: number;
  message?: {
    message_id: number;
    date?: number;
    text?: string;
    caption?: string;
    from?: {
      id: number;
      is_bot?: boolean;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
    chat: {
      id: number;
      type?: string;
      first_name?: string;
      last_name?: string;
      username?: string;
      title?: string;
    };
    photo?: TelegramPhotoSize[];
    document?: {
      file_id?: string;
      file_name?: string;
      mime_type?: string;
      file_size?: number;
    };
    sticker?: { emoji?: string; set_name?: string };
    voice?: { duration?: number };
    video?: { file_name?: string };
    audio?: { title?: string };
  };
  edited_message?: TelegramUpdatePayload['message'];
  callback_query?: {
    id: string;
    from?: {
      id: number;
      is_bot?: boolean;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
    message?: TelegramUpdatePayload['message'];
    data?: string;
  };
}

const syncedTelegramWorkspacesOnce = new Set<string>();

async function processTelegramUpdate(
  workspaceId: string,
  cfg: StoredTelegramConfig,
  botToken: string,
  update: TelegramUpdatePayload,
  io: SocketIOServer,
  opts: { skipAgeCheck?: boolean } = {}
): Promise<{ imported: boolean; kind?: 'message' | 'callback_query' }> {
  const nowIso = new Date().toISOString();

  if (update.callback_query) {
    const cq = update.callback_query;
    const chatId = cq.message?.chat?.id
      ? String(cq.message.chat.id)
      : cq.from?.id
      ? String(cq.from.id)
      : '';
    if (!chatId) return { imported: false };
    const mid = `tg_cb_${cq.id}`;
    if (await dataStore.hasSeenTelegramMessage(workspaceId, mid)) {
      return { imported: false };
    }
    await dataStore.markTelegramMessageSeen(workspaceId, mid);
    if (botToken && cq.id) {
      void fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/answerCallbackQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callback_query_id: cq.id }),
      }).catch(() => {});
    }

    const contact = await dataStore.upsertTelegramContact(workspaceId, chatId, nowIso, {
      firstName: cq.from?.first_name,
      lastName: cq.from?.last_name,
      username: cq.from?.username,
    });
    const conv = await dataStore.upsertTelegramConversation(
      workspaceId,
      chatId,
      contact,
      getActiveBotUsername(cfg),
      cfg.autoAssignTeam,
      nowIso
    );
    const content = `[Button] ${cq.data || 'Callback action'}`;
    await dataStore.appendTelegramMessage(
      workspaceId,
      conv.id,
      {
        id: mid,
        conversationId: conv.id,
        senderType: 'customer',
        senderName: contact.name,
        senderAvatar: contact.avatarUrl,
        content,
        channel: 'telegram',
        createdAt: nowIso,
      },
      { incrementUnread: true }
    );
    await dataStore.pushTelegramWebhookLog(workspaceId, {
      id: `tg_wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'callback_query',
      ok: true,
      chatId,
      senderUsername: cq.from?.username ? `@${cq.from.username}` : undefined,
      summary: `Callback from ${contact.name}`,
      payloadSnippet: content.slice(0, 120),
      timestamp: nowIso,
    });
    io.emit('message:created', { conversationId: conv.id, messageId: mid });
    io.emit('conversation:updated', { conversationId: conv.id });
    io.emit('telegram:webhook', { kind: 'callback_query', ok: true, timestamp: nowIso });
    io.emit('notification:new', {
      id: `notif_${mid}`,
      title: `New Telegram action from ${contact.name}`,
      detail: content.slice(0, 120),
      time: 'Just now',
      conversationId: conv.id,
      avatarUrl: contact.avatarUrl,
    });
    void maybeTriggerAutoAiReply({
      workspaceId,
      conversationId: conv.id,
      messageId: mid,
      createdAtIso: nowIso,
      io,
      skipAgeCheck: opts.skipAgeCheck,
    });
    return { imported: true, kind: 'callback_query' };
  }

  const tgMsg = update.message || update.edited_message;
  if (!tgMsg || !tgMsg.chat?.id) return { imported: false };
  if (tgMsg.from?.is_bot) return { imported: false };

  const chatId = String(tgMsg.chat.id);
  const tgUserId = tgMsg.from?.id ? String(tgMsg.from.id) : chatId;
  const mid = `tg_${chatId}_${tgMsg.message_id}`;
  if (await dataStore.hasSeenTelegramMessage(workspaceId, mid)) {
    return { imported: false };
  }
  await dataStore.markTelegramMessageSeen(workspaceId, mid);

  const createdAt =
    typeof tgMsg.date === 'number' ? new Date(tgMsg.date * 1000).toISOString() : nowIso;

  const contact = await dataStore.upsertTelegramContact(workspaceId, chatId, createdAt, {
    firstName: tgMsg.from?.first_name || tgMsg.chat.first_name || tgMsg.chat.title,
    lastName: tgMsg.from?.last_name || tgMsg.chat.last_name,
    username: tgMsg.from?.username || tgMsg.chat.username,
  });

  const conv = await dataStore.upsertTelegramConversation(
    workspaceId,
    chatId,
    contact,
    getActiveBotUsername(cfg),
    cfg.autoAssignTeam,
    createdAt
  );

  let attachment:
    | { name: string; size: string; type: 'image' | 'pdf' | 'order'; url?: string }
    | undefined;
  if (Array.isArray(tgMsg.photo) && tgMsg.photo.length > 0) {
    const largest = tgMsg.photo[tgMsg.photo.length - 1];
    const url = largest?.file_id
      ? buildTelegramMediaUrl(botToken, workspaceId, largest.file_id)
      : undefined;
    const sizeKb = largest?.file_size ? `${Math.max(1, Math.round(largest.file_size / 1024))} KB` : 'Telegram CDN';
    attachment = {
      name: 'telegram_photo.jpg',
      size: sizeKb,
      type: 'image',
      url,
    };
  } else if (tgMsg.document?.file_id) {
    const isImage = Boolean(tgMsg.document.mime_type?.startsWith('image/'));
    const url = buildTelegramMediaUrl(botToken, workspaceId, tgMsg.document.file_id);
    const sizeKb = tgMsg.document.file_size
      ? `${Math.max(1, Math.round(tgMsg.document.file_size / 1024))} KB`
      : 'Telegram CDN';
    attachment = {
      name: tgMsg.document.file_name || (isImage ? 'telegram_image' : 'telegram_document'),
      size: sizeKb,
      type: isImage ? 'image' : 'pdf',
      url,
    };
  }

  const rawText = (tgMsg.text || tgMsg.caption || '').trim();
  const content =
    rawText ||
    (attachment
      ? `[Sent ${attachment.type === 'image' ? 'photo' : 'document'} attachment]`
      : tgMsg.sticker
      ? `[Sticker ${tgMsg.sticker.emoji || ''}]`.trim()
      : tgMsg.voice
      ? `[Voice message · ${tgMsg.voice.duration || 0}s]`
      : tgMsg.video
      ? '[Video message]'
      : tgMsg.audio
      ? `[Audio: ${tgMsg.audio.title || 'file'}]`
      : '[Telegram message]');

  await dataStore.appendTelegramMessage(
    workspaceId,
    conv.id,
    {
      id: mid,
      conversationId: conv.id,
      senderType: 'customer',
      senderName: contact.name,
      senderAvatar: contact.avatarUrl,
      content,
      channel: 'telegram',
      createdAt,
      attachment,
    },
    { incrementUnread: true }
  );

  await dataStore.pushTelegramWebhookLog(workspaceId, {
    id: `tg_wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'message',
    ok: true,
    chatId,
    senderUsername: tgMsg.from?.username ? `@${tgMsg.from.username}` : undefined,
    summary: `Inbound Telegram message from ${contact.name}`,
    payloadSnippet: content.slice(0, 120),
    timestamp: nowIso,
  });

  io.emit('message:created', { conversationId: conv.id, messageId: mid });
  io.emit('conversation:updated', { conversationId: conv.id });
  io.emit('telegram:webhook', { kind: 'message', ok: true, timestamp: nowIso });
  io.emit('notification:new', {
    id: `notif_${mid}`,
    title: `New Telegram message from ${contact.name}`,
    detail: content.slice(0, 120),
    time: 'Just now',
    conversationId: conv.id,
    avatarUrl: contact.avatarUrl,
  });

  if (!contact.avatarUrl) {
    void enrichTelegramUserAvatar(workspaceId, tgUserId, chatId, botToken, io);
  }

  void maybeTriggerAutoAiReply({
    workspaceId,
    conversationId: conv.id,
    messageId: mid,
    createdAtIso: createdAt,
    io,
    skipAgeCheck: opts.skipAgeCheck,
  });

  return { imported: true, kind: 'message' };
}

interface TelegramSyncResult {
  ok: boolean;
  botUsername: string;
  botDisplayName: string;
  botId: string;
  mode: 'polling' | 'webhook';
  webhookUrl: string;
  importedMessages: number;
  error?: string;
}

async function syncTelegramBot(
  workspaceId: string,
  io: SocketIOServer,
  opts: { manual?: boolean } = {}
): Promise<TelegramSyncResult> {
  const sub = await dataStore.getWorkspaceSubscription(workspaceId);
  if (!getChannelEntitlements(sub).packageActive) {
    return {
      ok: false,
      botUsername: '',
      botDisplayName: '',
      botId: '',
      mode: 'polling',
      webhookUrl: '',
      importedMessages: 0,
      error: 'No active package. Activate a plan in Billing to sync Telegram Bot.',
    };
  }
  const cfg = await dataStore.getTelegramConfig(workspaceId);
  const botToken = getActiveBotToken(cfg);
  let botUsername = getActiveBotUsername(cfg);
  let botDisplayName = cfg.botDisplayName;
  let botId = cfg.botId;

  if (!botToken) {
    return {
      ok: false,
      botUsername,
      botDisplayName,
      botId,
      mode: cfg.mode,
      webhookUrl: cfg.webhookUrl,
      importedMessages: 0,
      error: 'Telegram Bot Token is missing. Enter your @BotFather token first.',
    };
  }

  if (!BOT_TOKEN_REGEX.test(botToken)) {
    return {
      ok: false,
      botUsername,
      botDisplayName,
      botId,
      mode: cfg.mode,
      webhookUrl: cfg.webhookUrl,
      importedMessages: 0,
      error: 'Invalid Telegram Bot Token format.',
    };
  }

  const nowIso = new Date().toISOString();

  // 1. Verify bot identity via getMe
  try {
    const meResp = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getMe`,
      { method: 'GET' }
    );
    const meJson = (await meResp.json()) as {
      ok?: boolean;
      description?: string;
      result?: { id?: number; first_name?: string; username?: string };
    };
    if (!meResp.ok || !meJson.ok || !meJson.result) {
      return {
        ok: false,
        botUsername,
        botDisplayName,
        botId,
        mode: cfg.mode,
        webhookUrl: cfg.webhookUrl,
        importedMessages: 0,
        error: meJson.description || `Telegram getMe failed (HTTP ${meResp.status}).`,
      };
    }
    botId = meJson.result.id ? String(meJson.result.id) : botId;
    botDisplayName = meJson.result.first_name || botDisplayName;
    if (meJson.result.username) {
      botUsername = `@${meJson.result.username}`;
    }
    await dataStore.updateTelegramConfig(workspaceId, {
      botId,
      botDisplayName,
      botUsername,
      verifiedAt: cfg.verifiedAt || nowIso,
      disconnected: false,
    });
  } catch (err) {
    return {
      ok: false,
      botUsername,
      botDisplayName,
      botId,
      mode: cfg.mode,
      webhookUrl: cfg.webhookUrl,
      importedMessages: 0,
      error: err instanceof Error ? err.message : 'Unable to reach Telegram Bot API.',
    };
  }

  if (cfg.mode === 'webhook' && cfg.webhookUrl) {
    if (opts.manual) {
      await dataStore.pushTelegramWebhookLog(workspaceId, {
        id: `tg_sync_${Date.now()}`,
        kind: 'verification',
        ok: true,
        summary: `Verified ${botUsername || 'Telegram Bot'} (${botDisplayName}) · Webhook active`,
        timestamp: nowIso,
      });
      io.emit('telegram:webhook', { kind: 'verification', ok: true, timestamp: nowIso });
    }
    return {
      ok: true,
      botUsername,
      botDisplayName,
      botId,
      mode: 'webhook',
      webhookUrl: cfg.webhookUrl,
      importedMessages: 0,
    };
  }

  // 2. Fetch pending updates via getUpdates (auto-clearing stale external webhook on 409 when in polling mode)
  let importedMessages = 0;
  let maxUpdateId = cfg.lastUpdateId || 0;

  try {
    const fetchUpdates = async () => {
      const url = new URL(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/getUpdates`);
      if (maxUpdateId > 0) {
        url.searchParams.set('offset', String(maxUpdateId + 1));
      }
      url.searchParams.set('limit', '50');
      url.searchParams.set('timeout', '0');
      const resp = await fetch(url.toString(), { method: 'GET' });
      const json = (await resp.json()) as {
        ok?: boolean;
        error_code?: number;
        description?: string;
        result?: TelegramUpdatePayload[];
      };
      return { resp, json };
    };

    let { resp, json } = await fetchUpdates();
    if (resp.status === 409 || json.error_code === 409) {
      await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(botToken)}/deleteWebhook?drop_pending_updates=false`,
        { method: 'POST' }
      );
      ({ resp, json } = await fetchUpdates());
    }

    if (!resp.ok || !json.ok) {
      return {
        ok: false,
        botUsername,
        botDisplayName,
        botId,
        mode: cfg.mode,
        webhookUrl: cfg.webhookUrl,
        importedMessages: 0,
        error: json.description || `Telegram getUpdates failed (HTTP ${resp.status}).`,
      };
    }

    const updates = Array.isArray(json.result) ? json.result : [];
    const refreshedCfg = await dataStore.getTelegramConfig(workspaceId);
    const hasSyncedBefore = syncedTelegramWorkspacesOnce.has(workspaceId);
    for (const upd of updates) {
      if (typeof upd.update_id === 'number' && upd.update_id > maxUpdateId) {
        maxUpdateId = upd.update_id;
      }
      const res = await processTelegramUpdate(workspaceId, refreshedCfg, botToken, upd, io, {
        skipAgeCheck: hasSyncedBefore,
      });
      if (res.imported) importedMessages += 1;
    }
    syncedTelegramWorkspacesOnce.add(workspaceId);

    await dataStore.updateTelegramConfig(workspaceId, {
      lastUpdateId: maxUpdateId,
      mode: 'polling',
      webhookUrl: '',
      ...(importedMessages > 0 ? { inboundToday: refreshedCfg.inboundToday + importedMessages } : {}),
    });

    if (opts.manual || importedMessages > 0) {
      await dataStore.pushTelegramWebhookLog(workspaceId, {
        id: `tg_sync_${Date.now()}`,
        kind: 'sync',
        ok: true,
        summary: `Bot API synced ${botUsername || 'Telegram Bot'} · ${importedMessages} new message(s)`,
        timestamp: nowIso,
      });
      io.emit('telegram:webhook', { kind: 'sync', ok: true, timestamp: nowIso });
    }
  } catch (err) {
    return {
      ok: false,
      botUsername,
      botDisplayName,
      botId,
      mode: cfg.mode,
      webhookUrl: cfg.webhookUrl,
      importedMessages,
      error: err instanceof Error ? err.message : 'Failed to poll Telegram updates.',
    };
  }

  return {
    ok: true,
    botUsername,
    botDisplayName,
    botId,
    mode: 'polling',
    webhookUrl: '',
    importedMessages,
  };
}

const configUpdateSchema = z.object({
  botUsername: z.string().trim().max(80).optional(),
  autoAssignTeam: z.string().trim().min(1).max(80).optional(),
  botToken: z.string().trim().max(256).optional(),
  webhookSecret: z.string().trim().max(128).optional(),
  clearBotToken: z.boolean().optional(),
  disconnected: z.boolean().optional(),
});

const replySchema = z.object({
  content: z.string().trim().max(4000),
  senderName: z.string().trim().min(1).max(120),
  senderAvatar: z.string().trim().optional(),
  isInternalNote: z.boolean().optional(),
});

const metaPatchSchema = z.object({
  status: z.enum(['open', 'pending', 'resolved', 'snoozed']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  important: z.boolean().optional(),
  isSpam: z.boolean().optional(),
  assignedAgentId: z.string().nullable().optional(),
  assignedTeam: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

export function registerTelegramRoutes(app: Express, io: SocketIOServer) {
  // Public Telegram Webhook receiver (optional HTTPS webhook mode)
  const handleTelegramWebhook = async (req: Request, res: Response) => {
    const nowIso = new Date().toISOString();
    const secretHeader = req.header('x-telegram-bot-api-secret-token') || '';
    const explicitWs =
      typeof req.params.workspaceId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(req.params.workspaceId.trim())
        ? req.params.workspaceId.trim()
        : '';
    const targetWorkspaceId =
      explicitWs || (await dataStore.resolveTelegramWorkspaceId(secretHeader || undefined));
    const sub = await dataStore.getWorkspaceSubscription(targetWorkspaceId);
    if (!getChannelEntitlements(sub).packageActive) {
      return res.status(200).json({ ok: true, ignored: 'inactive_plan' });
    }
    const cfg = await dataStore.getTelegramConfig(targetWorkspaceId);
    if (cfg.disconnected) {
      return res.status(200).json({ ok: true, ignored: 'disconnected' });
    }
    const expectedSecret = getActiveWebhookSecret(cfg);

    if (expectedSecret && !timingSafeStringEqual(secretHeader, expectedSecret)) {
      await dataStore.pushTelegramWebhookLog(targetWorkspaceId, {
        id: `tg_wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'rejected',
        ok: false,
        summary: 'POST rejected: invalid X-Telegram-Bot-Api-Secret-Token header',
        timestamp: nowIso,
      });
      io.emit('telegram:webhook', { kind: 'rejected', ok: false, timestamp: nowIso });
      return res.status(401).json({ ok: false, message: 'Invalid secret token' });
    }

    const update = req.body as TelegramUpdatePayload | undefined;
    if (!update || typeof update.update_id !== 'number') {
      return res.status(400).json({ ok: false, message: 'Invalid Telegram update payload' });
    }

    const botToken = getActiveBotToken(cfg);
    const result = await processTelegramUpdate(targetWorkspaceId, cfg, botToken, update, io, {
      skipAgeCheck: true,
    });
    await dataStore.updateTelegramConfig(targetWorkspaceId, {
      lastUpdateId: Math.max(cfg.lastUpdateId || 0, update.update_id),
      verifiedAt: cfg.verifiedAt || nowIso,
      disconnected: false,
      ...(result.imported ? { inboundToday: cfg.inboundToday + 1 } : {}),
    });

    return res.status(200).json({ ok: true });
  };

  app.post('/api/webhooks/telegram', handleTelegramWebhook);
  app.post('/api/webhooks/telegram/:workspaceId', handleTelegramWebhook);

  // Authenticated & HMAC-signed media/avatar proxy (never leaks TELEGRAM_BOT_TOKEN to client)
  app.get('/api/telegram/media/:fileId', async (req, res) => {
    const fileId = String(req.params.fileId || '').trim();
    const workspaceId = typeof req.query.ws === 'string' ? req.query.ws.trim() : '';
    const sig = typeof req.query.sig === 'string' ? req.query.sig.trim() : '';

    if (
      !FILE_ID_REGEX.test(fileId) ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(workspaceId) ||
      !/^[a-f0-9]{24}$/.test(sig)
    ) {
      return res.status(400).send('Invalid media parameters');
    }

    const cfg = await dataStore.getTelegramConfig(workspaceId);
    const botToken = getActiveBotToken(cfg);
    if (!BOT_TOKEN_REGEX.test(botToken)) {
      return res.status(404).send('Bot token not configured');
    }

    const expectedSig = signTelegramMedia(botToken, workspaceId, fileId);
    if (!timingSafeStringEqual(sig, expectedSig)) {
      return res.status(403).send('Forbidden');
    }

    try {
      const infoResp = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getFile?file_id=${encodeURIComponent(fileId)}`,
        { method: 'GET' }
      );
      const infoJson = (await infoResp.json()) as {
        ok?: boolean;
        result?: { file_path?: string };
      };
      const filePath = infoJson.result?.file_path || '';
      if (
        !infoResp.ok ||
        !infoJson.ok ||
        !filePath ||
        filePath.includes('..') ||
        filePath.includes('://') ||
        !/^[A-Za-z0-9_./-]+$/.test(filePath)
      ) {
        return res.status(404).send('Telegram file unavailable');
      }

      const fileResp = await fetch(
        `https://api.telegram.org/file/bot${encodeURIComponent(botToken)}/${filePath}`,
        { method: 'GET' }
      );
      if (!fileResp.ok) {
        return res.status(404).send('Failed to fetch Telegram media');
      }
      const rawType = (fileResp.headers.get('content-type') || 'application/octet-stream')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const SAFE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
      const safeType = SAFE_IMAGE_TYPES.has(rawType)
        ? rawType
        : rawType === 'application/pdf'
        ? 'application/pdf'
        : 'application/octet-stream';
      const buffer = Buffer.from(await fileResp.arrayBuffer());

      res.setHeader('Content-Type', safeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      if (!safeType.startsWith('image/')) {
        res.setHeader('Content-Disposition', 'attachment');
      }
      return res.status(200).send(buffer);
    } catch {
      return res.status(502).send('Media proxy error');
    }
  });

  const lastSyncAtByWorkspace = new Map<string, number>();
  const inFlightSyncByWorkspace = new Map<string, Promise<TelegramSyncResult>>();
  const activeTelegramWorkspaces = new Set<string>();

  const runDedupedSync = async (
    workspaceId: string,
    options: { manual?: boolean; minIntervalMs?: number } = {}
  ): Promise<TelegramSyncResult | null> => {
    const minIntervalMs = options.minIntervalMs ?? 3000;
    const existing = inFlightSyncByWorkspace.get(workspaceId);
    if (existing) {
      return existing;
    }
    const lastAt = lastSyncAtByWorkspace.get(workspaceId) ?? 0;
    if (!options.manual && Date.now() - lastAt < minIntervalMs) {
      return null;
    }
    const promise = syncTelegramBot(workspaceId, io, { manual: options.manual }).finally(() => {
      lastSyncAtByWorkspace.set(workspaceId, Date.now());
      inFlightSyncByWorkspace.delete(workspaceId);
    });
    inFlightSyncByWorkspace.set(workspaceId, promise);
    return promise;
  };

  // Background Telegram Bot API polling loop so messages sent to @onechatmbot appear live
  if (!process.env.VERCEL) {
    setInterval(() => {
      void (async () => {
        const knownIds = await dataStore.listTelegramWorkspaceIds().catch(() => []);
        const targets = new Set<string>([...activeTelegramWorkspaces, ...knownIds]);
        for (const wsId of targets) {
          const cfg = await dataStore.getTelegramConfig(wsId).catch(() => null);
          if (!cfg || cfg.disconnected || cfg.mode !== 'polling' || !getActiveBotToken(cfg)) {
            continue;
          }
          await runDedupedSync(wsId, { manual: false, minIntervalMs: 3500 }).catch(() => {});
        }
      })();
    }, 4000).unref();
  }

  // Authenticated Telegram management routes
  app.get('/api/telegram/state', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const sub = await dataStore.getWorkspaceSubscription(workspaceId);
    const ent = getChannelEntitlements(sub);
    if (!ent.packageActive) {
      return res.status(403).json({
        message: 'No active package found. Activate Starter, Growth, or Scale Pro in Billing to access Telegram Bot.',
        code: 'NO_ACTIVE_PACKAGE',
      });
    }
    activeTelegramWorkspaces.add(workspaceId);
    const cfg = await dataStore.getTelegramConfig(workspaceId);
    if (!cfg.disconnected && getActiveBotToken(cfg)) {
      await runDedupedSync(workspaceId, { manual: false, minIntervalMs: 3000 }).catch(() => {});
    }
    const resolvedOrigin = resolveWebhookPublicOrigin(req);
    return res.json(await getTelegramSnapshot(workspaceId, resolvedOrigin));
  });

  app.put(
    '/api/telegram/config',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const parsed = configUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ message: parsed.error.issues[0]?.message || 'Invalid Telegram config' });
      }
      const workspaceId = getWorkspaceId(req);
      const data = parsed.data;
      const [sub, activeSocialTypes] = await Promise.all([
        dataStore.getWorkspaceSubscription(workspaceId),
        dataStore.getActiveSocialChannelTypes(workspaceId),
      ]);
      const ent = getChannelEntitlements(sub);
      if (!ent.packageActive) {
        return res.status(403).json({
          message: 'No active package found. Activate a package in Billing to configure Telegram Bot.',
          code: 'NO_ACTIVE_PACKAGE',
        });
      }
      if (data.disconnected !== true) {
        const check = checkChannelAllowed(sub, 'telegram', activeSocialTypes);
        if (!check.allowed) {
          return res.status(403).json({
            message: check.message,
            code: check.code,
            requiredPlan: check.requiredPlan,
          });
        }
      }
      activeTelegramWorkspaces.add(workspaceId);
      const patch: Partial<StoredTelegramConfig> = {};

      if (data.botUsername !== undefined) {
        const trimmed = data.botUsername.trim();
        patch.botUsername = trimmed ? (trimmed.startsWith('@') ? trimmed : `@${trimmed}`) : '';
      }
      if (data.autoAssignTeam !== undefined) patch.autoAssignTeam = data.autoAssignTeam;
      if (data.clearBotToken) patch.botToken = '';
      else if (data.botToken) {
        if (!BOT_TOKEN_REGEX.test(data.botToken)) {
          return res.status(400).json({ message: 'Invalid Telegram BotFather token format.' });
        }
        patch.botToken = data.botToken;
      }
      if (data.webhookSecret) patch.webhookSecret = data.webhookSecret;
      if (data.disconnected !== undefined) patch.disconnected = data.disconnected;

      await dataStore.updateTelegramConfig(workspaceId, patch);

      if (data.disconnected !== true && (data.botToken || data.botUsername !== undefined)) {
        await runDedupedSync(workspaceId, { manual: true, minIntervalMs: 0 }).catch(() => {});
      }

      io.emit('telegram:webhook', {
        kind: 'config',
        ok: true,
        timestamp: new Date().toISOString(),
      });

      const resolvedOrigin = resolveWebhookPublicOrigin(req);
      return res.json(await getTelegramSnapshot(workspaceId, resolvedOrigin));
    }
  );

  app.post(
    '/api/telegram/sync',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const workspaceId = getWorkspaceId(req);
      const sub = await dataStore.getWorkspaceSubscription(workspaceId);
      if (!getChannelEntitlements(sub).packageActive) {
        return res.status(403).json({
          message: 'No active package found. Activate a package in Billing to sync Telegram Bot.',
          code: 'NO_ACTIVE_PACKAGE',
        });
      }
      activeTelegramWorkspaces.add(workspaceId);
      const result =
        (await runDedupedSync(workspaceId, { manual: true, minIntervalMs: 0 })) ||
        (await syncTelegramBot(workspaceId, io, { manual: true }));
      const resolvedOrigin = resolveWebhookPublicOrigin(req);
      const state = await getTelegramSnapshot(workspaceId, resolvedOrigin);
      return res.status(result.ok ? 200 : 400).json({ ...result, state });
    }
  );

  app.post(
    '/api/telegram/test-bot',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const workspaceId = getWorkspaceId(req);
      const [sub, activeSocialTypes] = await Promise.all([
        dataStore.getWorkspaceSubscription(workspaceId),
        dataStore.getActiveSocialChannelTypes(workspaceId),
      ]);
      const check = checkChannelAllowed(sub, 'telegram', activeSocialTypes);
      if (!check.allowed) {
        return res.status(403).json({
          message: check.message,
          code: check.code,
          requiredPlan: check.requiredPlan,
        });
      }
      const cfg = await dataStore.getTelegramConfig(workspaceId);
      const botToken = getActiveBotToken(cfg);
      if (!botToken || !BOT_TOKEN_REGEX.test(botToken)) {
        return res.status(400).json({
          ok: false,
          message: 'Telegram Bot Token is missing or invalid.',
        });
      }

      try {
        const [meResp, whResp] = await Promise.all([
          fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/getMe`),
          fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/getWebhookInfo`),
        ]);
        const meJson = (await meResp.json()) as {
          ok?: boolean;
          description?: string;
          result?: { id?: number; first_name?: string; username?: string };
        };
        const whJson = (await whResp.json()) as {
          ok?: boolean;
          result?: { url?: string; pending_update_count?: number };
        };
        if (!meResp.ok || !meJson.ok || !meJson.result) {
          return res.status(400).json({
            ok: false,
            message: meJson.description || 'Telegram getMe verification failed.',
          });
        }
        const nowIso = new Date().toISOString();
        const username = meJson.result.username ? `@${meJson.result.username}` : getActiveBotUsername(cfg);
        await dataStore.updateTelegramConfig(workspaceId, {
          botId: meJson.result.id ? String(meJson.result.id) : cfg.botId,
          botDisplayName: meJson.result.first_name || cfg.botDisplayName,
          botUsername: username,
          verifiedAt: nowIso,
          disconnected: false,
        });
        await dataStore.pushTelegramWebhookLog(workspaceId, {
          id: `tg_test_${Date.now()}`,
          kind: 'verification',
          ok: true,
          summary: `Verified ${username} (${meJson.result.first_name || 'Bot'}) via Telegram getMe`,
          payloadSnippet: whJson.result?.url
            ? `Webhook: ${whJson.result.url}`
            : `Live Polling Active · Pending updates: ${whJson.result?.pending_update_count ?? 0}`,
          timestamp: nowIso,
        });
        return res.json({
          ok: true,
          message: `200 OK — Connected to ${username} (${meJson.result.first_name || 'Telegram Bot'}). ${
            whJson.result?.url ? `Webhook: ${whJson.result.url}` : 'Live Bot API polling is active.'
          }`,
        });
      } catch (err) {
        return res.status(502).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to reach api.telegram.org.',
        });
      }
    }
  );

  app.post(
    '/api/telegram/set-webhook',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const workspaceId = getWorkspaceId(req);
      const [sub, activeSocialTypes] = await Promise.all([
        dataStore.getWorkspaceSubscription(workspaceId),
        dataStore.getActiveSocialChannelTypes(workspaceId),
      ]);
      const check = checkChannelAllowed(sub, 'telegram', activeSocialTypes);
      if (!check.allowed) {
        return res.status(403).json({
          message: check.message,
          code: check.code,
          requiredPlan: check.requiredPlan,
        });
      }
      const cfg = await dataStore.getTelegramConfig(workspaceId);
      const botToken = getActiveBotToken(cfg);
      if (!botToken || !BOT_TOKEN_REGEX.test(botToken)) {
        return res.status(400).json({ ok: false, message: 'Telegram Bot Token is missing or invalid.' });
      }
      const ngrokUrl = getPublicNgrokUrl();
      const bodyUrl = typeof req.body?.publicUrl === 'string' ? req.body.publicUrl.trim() : '';
      const baseOrigin = ngrokUrl || bodyUrl;
      if (!baseOrigin || !baseOrigin.startsWith('https://')) {
        return res.status(400).json({
          ok: false,
          message:
            'Telegram requires a public HTTPS URL for setWebhook. Start the ngrok HTTPS tunnel first or use Live Polling mode.',
        });
      }
      let webhookUrl: string;
      try {
        const parsed = new URL(baseOrigin);
        webhookUrl = `${parsed.origin}/api/webhooks/telegram/${encodeURIComponent(workspaceId)}`;
      } catch {
        return res.status(400).json({ ok: false, message: 'Invalid public HTTPS URL.' });
      }

      const secretToken = getActiveWebhookSecret(cfg);
      const resp = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(botToken)}/setWebhook`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: webhookUrl,
            secret_token: secretToken || undefined,
            allowed_updates: ['message', 'edited_message', 'callback_query'],
          }),
        }
      );
      const json = (await resp.json()) as { ok?: boolean; description?: string };
      if (!resp.ok || !json.ok) {
        return res.status(400).json({
          ok: false,
          message: json.description || 'Telegram setWebhook failed.',
        });
      }
      const nowIso = new Date().toISOString();
      await dataStore.updateTelegramConfig(workspaceId, {
        mode: 'webhook',
        webhookUrl,
        verifiedAt: nowIso,
        disconnected: false,
      });
      await dataStore.pushTelegramWebhookLog(workspaceId, {
        id: `tg_whset_${Date.now()}`,
        kind: 'verification',
        ok: true,
        summary: `Registered Telegram setWebhook -> ${webhookUrl}`,
        timestamp: nowIso,
      });
      return res.json({
        ok: true,
        webhookUrl,
        message: `Telegram webhook registered at ${webhookUrl}`,
      });
    }
  );

  app.post(
    '/api/telegram/enable-polling',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const workspaceId = getWorkspaceId(req);
      const [sub, activeSocialTypes] = await Promise.all([
        dataStore.getWorkspaceSubscription(workspaceId),
        dataStore.getActiveSocialChannelTypes(workspaceId),
      ]);
      const check = checkChannelAllowed(sub, 'telegram', activeSocialTypes);
      if (!check.allowed) {
        return res.status(403).json({
          message: check.message,
          code: check.code,
          requiredPlan: check.requiredPlan,
        });
      }
      activeTelegramWorkspaces.add(workspaceId);
      const cfg = await dataStore.getTelegramConfig(workspaceId);
      const botToken = getActiveBotToken(cfg);
      if (!botToken || !BOT_TOKEN_REGEX.test(botToken)) {
        return res.status(400).json({ ok: false, message: 'Telegram Bot Token is missing or invalid.' });
      }
      await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(botToken)}/deleteWebhook?drop_pending_updates=false`,
        { method: 'POST' }
      ).catch(() => {});
      await dataStore.updateTelegramConfig(workspaceId, {
        mode: 'polling',
        webhookUrl: '',
        disconnected: false,
      });
      const result = await syncTelegramBot(workspaceId, io, { manual: true });
      return res.status(result.ok ? 200 : 400).json({
        ...result,
        message: result.ok
          ? `Live Polling enabled for ${result.botUsername || 'Telegram Bot'}.`
          : result.error,
      });
    }
  );

  app.delete(
    '/api/telegram/events',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const workspaceId = getWorkspaceId(req);
      await dataStore.clearTelegramWebhookLogs(workspaceId);
      return res.json({ ok: true });
    }
  );

  app.post(
    '/api/telegram/conversations/:conversationId/reply',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const parsed = replySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid reply payload' });
      }
      const workspaceId = getWorkspaceId(req);
      if (!parsed.data.isInternalNote) {
        const sub = await dataStore.getWorkspaceSubscription(workspaceId);
        if (!getChannelEntitlements(sub).packageActive) {
          return res.status(403).json({
            message: 'No active package found. Activate a plan in Billing to send Telegram messages.',
            code: 'NO_ACTIVE_PACKAGE',
          });
        }
      }
      const convId = String(req.params.conversationId);
      const conv = await dataStore.getTelegramConversationById(workspaceId, convId);
      if (!conv) {
        return res.status(404).json({ message: 'Telegram conversation not found' });
      }

      const { content, senderName, senderAvatar, isInternalNote } = parsed.data;
      const nowIso = new Date().toISOString();

      let telegramDelivered = false;
      let warning: string | undefined;
      let telegramMessageId: string | undefined;

      const cfg = await dataStore.getTelegramConfig(workspaceId);
      const botToken = getActiveBotToken(cfg);
      const chatId = conv.psid || conv.id.replace(/^conv_tg_/, '');

      if (!isInternalNote && content) {
        if (!botToken || !BOT_TOKEN_REGEX.test(botToken)) {
          warning =
            'Reply saved in inbox, but Telegram Bot Token is missing or invalid on the server.';
        } else if (!/^-?\d{3,24}$/.test(chatId)) {
          warning = 'Invalid Telegram chat ID.';
        } else {
          try {
            const tgResp = await fetch(
              `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  chat_id: chatId,
                  text: content,
                }),
              }
            );
            const tgJson = (await tgResp.json()) as {
              ok?: boolean;
              description?: string;
              result?: { message_id?: number };
            };
            if (tgResp.ok && tgJson.ok && tgJson.result?.message_id) {
              telegramDelivered = true;
              telegramMessageId = `tg_${chatId}_${tgJson.result.message_id}`;
            } else {
              warning = tgJson.description || `Telegram Bot API returned HTTP ${tgResp.status}`;
            }
          } catch (err) {
            warning = err instanceof Error ? err.message : 'Failed to reach Telegram Bot API';
          }
        }
      }

      const msg = {
        id: telegramMessageId || `m_tg_${Date.now()}`,
        conversationId: conv.id,
        senderType: 'agent' as const,
        senderName,
        senderAvatar,
        content,
        isInternalNote,
        deliveryStatus: isInternalNote
          ? undefined
          : telegramDelivered
          ? ('delivered' as const)
          : ('sent' as const),
        channel: 'telegram' as const,
        createdAt: nowIso,
      };
      if (telegramMessageId) {
        await dataStore.markTelegramMessageSeen(workspaceId, telegramMessageId);
      }

      const updated = await dataStore.appendTelegramMessage(workspaceId, conv.id, msg, {
        isInternalNote,
      });

      io.emit('message:created', { conversationId: conv.id, messageId: msg.id });
      io.emit('conversation:updated', { conversationId: conv.id });

      return res.json({
        conversation: updated,
        telegramDelivered,
        telegramMessageId,
        warning,
      });
    }
  );

  app.patch(
    '/api/telegram/conversations/:conversationId',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const parsed = metaPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid conversation update' });
      }
      const workspaceId = getWorkspaceId(req);
      const updated = await dataStore.updateConversationMeta(
        workspaceId,
        String(req.params.conversationId),
        parsed.data
      );
      if (!updated) {
        return res.status(404).json({ message: 'Telegram conversation not found' });
      }
      io.emit('conversation:updated', { conversationId: updated.id });
      return res.json(updated);
    }
  );
}
