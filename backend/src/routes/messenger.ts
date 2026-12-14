import crypto from 'node:crypto';
import { Express, Request, Response } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { getPublicNgrokUrl } from '../services/ngrokTunnel';
import { dataStore, StoredMessengerConfig } from '../store/dataStore';
import { maskSecret, timingSafeStringEqual, verifyMetaSignature } from '../utils/crypto';
import type { MessengerWebhookLogEntry } from '../types';

function getActiveVerifyToken(cfg: StoredMessengerConfig): string {
  return process.env.MESSENGER_VERIFY_TOKEN?.trim() || cfg.verifyToken;
}

function getActiveAppSecret(cfg: StoredMessengerConfig): string {
  return process.env.MESSENGER_APP_SECRET?.trim() || cfg.appSecret;
}

function getActivePageToken(cfg: StoredMessengerConfig): string {
  return process.env.MESSENGER_PAGE_ACCESS_TOKEN?.trim() || cfg.pageAccessToken;
}

function buildMessengerChannelAccount(cfg: StoredMessengerConfig, reqOrigin?: string) {
  const activePageToken = getActivePageToken(cfg);
  const activeSecret = getActiveAppSecret(cfg);
  const configured =
    Boolean(cfg.pageId) ||
    Boolean(cfg.pageName) ||
    Boolean(cfg.verifiedAt) ||
    Boolean(activePageToken) ||
    Boolean(activeSecret);

  if (!configured) {
    return null;
  }

  const isConnected = Boolean(cfg.verifiedAt) && !cfg.disconnected;

  return {
    id: 'ch_fb_live',
    type: 'facebook' as const,
    name: 'Facebook Messenger',
    handle: cfg.pageName || (cfg.pageId ? `Page ${cfg.pageId}` : 'Messenger Webhook'),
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
    webhookUrl: reqOrigin ? `${reqOrigin}/api/webhooks/messenger` : '/api/webhooks/messenger',
    oauthConnectedAs: activePageToken
      ? `Page Token ${maskSecret(activePageToken)}`
      : cfg.verifiedAt
      ? 'Webhook Verified (Add Page Token for replies)'
      : 'Awaiting Meta Webhook Verification',
    platformIdLabel: 'Facebook Page ID',
    platformIdValue: cfg.pageId || undefined,
    businessAccountId: cfg.metaAppId || undefined,
    metaAppId: cfg.metaAppId || undefined,
    verifyTokenHint: maskSecret(getActiveVerifyToken(cfg)),
    oauthScopes: ['pages_messaging', 'pages_show_list', 'pages_manage_metadata'],
    webhookEvents: ['messages', 'messaging_postbacks', 'message_deliveries', 'message_reads'],
    lastWebhookTestAt: cfg.lastEventAt
      ? cfg.lastEventAt.slice(0, 16).replace('T', ' ') + ' UTC'
      : undefined,
    apiRequirementNote: !cfg.verifiedAt
      ? 'Webhook not verified by Meta yet. Copy Callback URL & Verify Token into Meta for Developers.'
      : !activePageToken
      ? 'Webhook verified. Add a Page Access Token to send replies back to Facebook Messenger.'
      : undefined,
  };
}

async function getMessengerSnapshot(workspaceId: string, reqOrigin?: string) {
  const [cfg, events, conversations, contacts] = await Promise.all([
    dataStore.getMessengerConfig(workspaceId),
    dataStore.listMessengerWebhookLogs(workspaceId),
    dataStore.listMessengerConversations(workspaceId),
    dataStore.listMessengerContacts(workspaceId),
  ]);

  const activeVerify = getActiveVerifyToken(cfg);
  const activeSecret = getActiveAppSecret(cfg);
  const activePageToken = getActivePageToken(cfg);

  return {
    channel: buildMessengerChannelAccount(cfg, reqOrigin),
    config: {
      callbackPath: '/api/webhooks/messenger',
      publicBaseUrl: reqOrigin || null,
      verifyToken: activeVerify,
      verifyTokenFromEnv: Boolean(process.env.MESSENGER_VERIFY_TOKEN?.trim()),
      pageId: cfg.pageId,
      pageName: cfg.pageName,
      metaAppId: cfg.metaAppId,
      autoAssignTeam: cfg.autoAssignTeam,
      hasAppSecret: Boolean(activeSecret),
      appSecretMasked: maskSecret(activeSecret),
      appSecretFromEnv: Boolean(process.env.MESSENGER_APP_SECRET?.trim()),
      hasPageAccessToken: Boolean(activePageToken),
      pageAccessTokenMasked: maskSecret(activePageToken),
      pageTokenFromEnv: Boolean(process.env.MESSENGER_PAGE_ACCESS_TOKEN?.trim()),
      verifiedAt: cfg.verifiedAt,
      lastEventAt: cfg.lastEventAt,
      disconnected: cfg.disconnected,
    },
    events,
    conversations,
    contacts,
  };
}

async function enrichFacebookProfile(
  workspaceId: string,
  psid: string,
  pageToken: string,
  io: SocketIOServer
): Promise<void> {
  if (!/^[0-9]{5,32}$/.test(psid) || !pageToken) return;
  try {
    const url = new URL(`https://graph.facebook.com/v21.0/${psid}`);
    url.searchParams.set('fields', 'first_name,last_name,profile_pic');
    url.searchParams.set('access_token', pageToken);

    const resp = await fetch(url.toString(), { method: 'GET' });
    if (!resp.ok) return;
    const data = (await resp.json()) as {
      first_name?: string;
      last_name?: string;
      profile_pic?: string;
    };
    const fullName = [data.first_name, data.last_name].filter(Boolean).join(' ').trim();
    const changed = await dataStore.enrichMessengerProfile(
      workspaceId,
      psid,
      fullName,
      data.profile_pic
    );
    if (changed) {
      io.emit('conversation:updated', { conversationId: `conv_fb_${psid}` });
    }
  } catch {
    // Non-fatal Graph API lookup failure
  }
}

const configUpdateSchema = z.object({
  pageId: z.string().trim().max(64).optional(),
  pageName: z.string().trim().max(120).optional(),
  metaAppId: z.string().trim().max(64).optional(),
  verifyToken: z.string().trim().min(4).max(128).optional(),
  autoAssignTeam: z.string().trim().min(1).max(80).optional(),
  appSecret: z.string().trim().max(256).optional(),
  pageAccessToken: z.string().trim().max(512).optional(),
  clearAppSecret: z.boolean().optional(),
  clearPageAccessToken: z.boolean().optional(),
  disconnected: z.boolean().optional(),
});

const replySchema = z.object({
  content: z.string().trim().max(2000),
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

export function registerMessengerRoutes(app: Express, io: SocketIOServer, port: number) {
  const handleWebhookVerify = async (req: Request, res: Response) => {
    const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
    const token =
      typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
    const challenge =
      typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

    const targetWorkspaceId = await dataStore.resolveMessengerWorkspaceId(undefined, token);
    const cfg = await dataStore.getMessengerConfig(targetWorkspaceId);
    const expectedToken = getActiveVerifyToken(cfg);
    const matched =
      mode === 'subscribe' &&
      Boolean(challenge) &&
      Boolean(expectedToken) &&
      timingSafeStringEqual(token, expectedToken);

    const nowIso = new Date().toISOString();

    if (matched) {
      await dataStore.updateMessengerConfig(targetWorkspaceId, {
        verifiedAt: nowIso,
        disconnected: false,
      });
      await dataStore.pushMessengerWebhookLog(targetWorkspaceId, {
        id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'verification',
        ok: true,
        signatureStatus: 'not_applicable',
        summary: 'GET hub.challenge verified (200 OK)',
        payloadSnippet: `hub.mode=${mode} · challenge=${challenge.slice(0, 24)}`,
        timestamp: nowIso,
      });
      io.emit('messenger:webhook', { kind: 'verification', ok: true, timestamp: nowIso });
      return res.status(200).type('text/plain').send(challenge);
    }

    await dataStore.pushMessengerWebhookLog(targetWorkspaceId, {
      id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'rejected',
      ok: false,
      signatureStatus: 'not_applicable',
      summary: 'GET verification rejected (403 Forbidden — token or mode mismatch)',
      payloadSnippet: `hub.mode=${mode || '(missing)'}`,
      timestamp: nowIso,
    });
    io.emit('messenger:webhook', { kind: 'rejected', ok: false, timestamp: nowIso });
    return res.status(403).type('text/plain').send('Forbidden');
  };

  const handleWebhookEvent = async (req: Request, res: Response) => {
    const nowIso = new Date().toISOString();
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from('');
    const signatureHeader = req.header('x-hub-signature-256');
    const preBody = req.body as { entry?: Array<{ id?: string }> } | undefined;
    const incomingPageId = preBody?.entry?.[0]?.id ? String(preBody.entry[0].id) : undefined;
    const targetWorkspaceId = await dataStore.resolveMessengerWorkspaceId(incomingPageId);
    const cfg = await dataStore.getMessengerConfig(targetWorkspaceId);
    const activeSecret = getActiveAppSecret(cfg);

    let signatureStatus: MessengerWebhookLogEntry['signatureStatus'] = 'unverified_no_app_secret';
    if (activeSecret) {
      const valid = verifyMetaSignature(rawBody, signatureHeader, activeSecret);
      if (!valid) {
        await dataStore.pushMessengerWebhookLog(targetWorkspaceId, {
          id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'rejected',
          ok: false,
          signatureStatus: 'invalid',
          summary: 'POST rejected: invalid X-Hub-Signature-256 HMAC signature',
          timestamp: nowIso,
        });
        io.emit('messenger:webhook', { kind: 'rejected', ok: false, timestamp: nowIso });
        return res.status(401).type('text/plain').send('Invalid signature');
      }
      signatureStatus = 'verified';
    }

    const body = req.body as {
      object?: string;
      entry?: Array<{
        id?: string;
        time?: number;
        messaging?: Array<Record<string, any>>;
        standby?: Array<Record<string, any>>;
      }>;
    };

    if (!body || body.object !== 'page' || !Array.isArray(body.entry)) {
      return res.status(404).type('text/plain').send('Not a Messenger page event');
    }

    let inboundDelta = 0;
    const configPatch: Partial<StoredMessengerConfig> = { disconnected: false };
    if (!cfg.verifiedAt) {
      configPatch.verifiedAt = nowIso;
    }

    const pageToken = getActivePageToken(cfg);

    for (const entry of body.entry) {
      const pageId = entry.id ? String(entry.id) : '';
      if (pageId && !cfg.pageId && !configPatch.pageId) {
        configPatch.pageId = pageId;
      }

      const events = [
        ...(Array.isArray(entry.messaging) ? entry.messaging : []),
        ...(Array.isArray(entry.standby) ? entry.standby : []),
      ];

      for (const ev of events) {
        const senderId = ev?.sender?.id ? String(ev.sender.id) : '';
        const recipientId = ev?.recipient?.id ? String(ev.recipient.id) : '';
        const eventIso =
          typeof ev?.timestamp === 'number' ? new Date(ev.timestamp).toISOString() : nowIso;

        if (ev?.message) {
          const isEcho = Boolean(ev.message.is_echo);
          const mid = ev.message.mid
            ? String(ev.message.mid)
            : `mid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

          if (await dataStore.hasSeenMessengerMessage(targetWorkspaceId, mid)) {
            continue;
          }
          await dataStore.markMessengerMessageSeen(targetWorkspaceId, mid);

          const psid = isEcho ? recipientId : senderId;
          if (!psid) continue;

          const contact = await dataStore.upsertMessengerContact(targetWorkspaceId, psid, eventIso);
          const conv = await dataStore.upsertMessengerConversation(
            targetWorkspaceId,
            psid,
            contact,
            cfg.pageName,
            cfg.autoAssignTeam,
            eventIso
          );

          const rawText = typeof ev.message.text === 'string' ? ev.message.text : '';
          const firstAttachment = Array.isArray(ev.message.attachments)
            ? ev.message.attachments[0]
            : undefined;
          const attachmentType = firstAttachment?.type;
          const textContent =
            rawText ||
            (attachmentType
              ? `[Sent ${String(attachmentType)} attachment]`
              : '[Messenger message]');

          const msg = {
            id: mid,
            conversationId: conv.id,
            senderType: isEcho ? ('agent' as const) : ('customer' as const),
            senderName: isEcho ? cfg.pageName || 'Page Agent' : contact.name,
            senderAvatar: isEcho ? undefined : contact.avatarUrl,
            content: textContent,
            deliveryStatus: isEcho ? ('delivered' as const) : undefined,
            channel: 'facebook' as const,
            createdAt: eventIso,
            attachment: firstAttachment
              ? {
                  name: `${String(attachmentType || 'file')}_attachment`,
                  size: 'Meta CDN',
                  type: attachmentType === 'image' ? ('image' as const) : ('pdf' as const),
                }
              : undefined,
          };

          await dataStore.appendMessengerMessage(targetWorkspaceId, conv.id, msg, {
            isEcho,
            incrementUnread: !isEcho,
          });
          if (!isEcho) inboundDelta += 1;

          await dataStore.pushMessengerWebhookLog(targetWorkspaceId, {
            id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            kind: isEcho ? 'echo' : 'message',
            ok: true,
            signatureStatus,
            pageId,
            senderId: psid,
            summary: isEcho
              ? `Outbound page echo to PSID ${psid}`
              : `Inbound Messenger text from PSID ${psid}`,
            payloadSnippet: textContent.slice(0, 120),
            timestamp: nowIso,
          });

          io.emit('message:created', { conversationId: conv.id, messageId: msg.id });
          io.emit('conversation:updated', { conversationId: conv.id });
          io.emit('messenger:webhook', {
            kind: isEcho ? 'echo' : 'message',
            ok: true,
            timestamp: nowIso,
          });

          if (!isEcho) {
            io.emit('notification:new', {
              id: `notif_${mid}`,
              title: `New Messenger message (${contact.name})`,
              detail: textContent.slice(0, 90),
              time: 'Just now',
              conversationId: conv.id,
            });
            if (pageToken && contact.name.startsWith('Messenger User ')) {
              void enrichFacebookProfile(targetWorkspaceId, psid, pageToken, io);
            }
          }
        } else if (ev?.postback) {
          if (!senderId) continue;
          const contact = await dataStore.upsertMessengerContact(
            targetWorkspaceId,
            senderId,
            eventIso
          );
          const conv = await dataStore.upsertMessengerConversation(
            targetWorkspaceId,
            senderId,
            contact,
            cfg.pageName,
            cfg.autoAssignTeam,
            eventIso
          );
          const title = String(ev.postback.title || ev.postback.payload || 'Postback action');
          const content = `[Postback] ${title}`;
          const msgId = `pb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          await dataStore.appendMessengerMessage(
            targetWorkspaceId,
            conv.id,
            {
              id: msgId,
              conversationId: conv.id,
              senderType: 'customer',
              senderName: contact.name,
              senderAvatar: contact.avatarUrl,
              content,
              channel: 'facebook',
              createdAt: eventIso,
            },
            { incrementUnread: true }
          );
          inboundDelta += 1;

          await dataStore.pushMessengerWebhookLog(targetWorkspaceId, {
            id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            kind: 'postback',
            ok: true,
            signatureStatus,
            pageId,
            senderId,
            summary: `Postback received from PSID ${senderId}`,
            payloadSnippet: content.slice(0, 120),
            timestamp: nowIso,
          });
          io.emit('message:created', { conversationId: conv.id, messageId: msgId });
          io.emit('messenger:webhook', { kind: 'postback', ok: true, timestamp: nowIso });
        } else if (ev?.delivery) {
          if (senderId) {
            const convId = await dataStore.updateMessengerDeliveryStatus(
              targetWorkspaceId,
              senderId,
              'delivered'
            );
            if (convId) io.emit('conversation:updated', { conversationId: convId });
          }
          await dataStore.pushMessengerWebhookLog(targetWorkspaceId, {
            id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            kind: 'delivery',
            ok: true,
            signatureStatus,
            pageId,
            senderId,
            summary: 'Message delivery receipt received',
            timestamp: nowIso,
          });
          io.emit('messenger:webhook', { kind: 'delivery', ok: true, timestamp: nowIso });
        } else if (ev?.read) {
          if (senderId) {
            const convId = await dataStore.updateMessengerDeliveryStatus(
              targetWorkspaceId,
              senderId,
              'read'
            );
            if (convId) io.emit('conversation:updated', { conversationId: convId });
          }
          await dataStore.pushMessengerWebhookLog(targetWorkspaceId, {
            id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            kind: 'read',
            ok: true,
            signatureStatus,
            pageId,
            senderId,
            summary: 'Message read receipt received',
            timestamp: nowIso,
          });
          io.emit('messenger:webhook', { kind: 'read', ok: true, timestamp: nowIso });
        }
      }
    }

    if (inboundDelta > 0) {
      configPatch.inboundToday = cfg.inboundToday + inboundDelta;
    }
    await dataStore.updateMessengerConfig(targetWorkspaceId, configPatch);

    return res.status(200).type('text/plain').send('EVENT_RECEIVED');
  };

  // Official public Meta callback endpoints
  app.get('/api/webhooks/messenger', handleWebhookVerify);
  app.post('/api/webhooks/messenger', handleWebhookEvent);
  app.get('/webhooks/messenger', handleWebhookVerify);
  app.post('/webhooks/messenger', handleWebhookEvent);

  // Authenticated Messenger management endpoints
  app.get('/api/messenger/state', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const host = req.header('x-forwarded-host') || req.header('host');
    const proto = req.header('x-forwarded-proto') || req.protocol || 'https';
    const origin = host ? `${proto}://${host}` : undefined;
    const effectiveOrigin = getPublicNgrokUrl() || origin;
    const snapshot = await getMessengerSnapshot(workspaceId, effectiveOrigin);
    return res.json(snapshot);
  });

  app.put(
    '/api/messenger/config',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const parsed = configUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res
          .status(400)
          .json({ message: parsed.error.issues[0]?.message || 'Invalid config' });
      }
      const workspaceId = getWorkspaceId(req);
      const data = parsed.data;
      const patch: Partial<StoredMessengerConfig> = {};

      if (data.pageId !== undefined) patch.pageId = data.pageId;
      if (data.pageName !== undefined) patch.pageName = data.pageName;
      if (data.metaAppId !== undefined) patch.metaAppId = data.metaAppId;
      if (data.verifyToken !== undefined) patch.verifyToken = data.verifyToken;
      if (data.autoAssignTeam !== undefined) patch.autoAssignTeam = data.autoAssignTeam;
      if (data.clearAppSecret) patch.appSecret = '';
      else if (data.appSecret) patch.appSecret = data.appSecret;
      if (data.clearPageAccessToken) patch.pageAccessToken = '';
      else if (data.pageAccessToken) patch.pageAccessToken = data.pageAccessToken;
      if (data.disconnected !== undefined) patch.disconnected = data.disconnected;

      await dataStore.updateMessengerConfig(workspaceId, patch);
      io.emit('messenger:webhook', {
        kind: 'config',
        ok: true,
        timestamp: new Date().toISOString(),
      });

      const host = req.header('x-forwarded-host') || req.header('host');
      const proto = req.header('x-forwarded-proto') || req.protocol || 'https';
      const origin = host ? `${proto}://${host}` : undefined;
      const effectiveOrigin = getPublicNgrokUrl() || origin;
      return res.json(await getMessengerSnapshot(workspaceId, effectiveOrigin));
    }
  );

  app.post(
    '/api/messenger/test-verify',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const workspaceId = getWorkspaceId(req);
      const cfg = await dataStore.getMessengerConfig(workspaceId);
      const challenge = crypto.randomInt(10000000, 99999999).toString();
      const verifyToken = getActiveVerifyToken(cfg);
      const url = new URL(`http://127.0.0.1:${port}/api/webhooks/messenger`);
      url.searchParams.set('hub.mode', 'subscribe');
      url.searchParams.set('hub.verify_token', verifyToken);
      url.searchParams.set('hub.challenge', challenge);

      try {
        const resp = await fetch(url.toString(), { method: 'GET' });
        const text = await resp.text();
        const ok = resp.status === 200 && text === challenge;
        return res.json({
          ok,
          status: resp.status,
          message: ok
            ? `200 OK — GET hub.challenge matched (${challenge}). Endpoint is ready for Meta for Developers.`
            : `Verification returned HTTP ${resp.status}. Check Verify Token.`,
        });
      } catch (err) {
        return res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : 'Local verification request failed',
        });
      }
    }
  );

  app.delete(
    '/api/messenger/events',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const workspaceId = getWorkspaceId(req);
      await dataStore.clearMessengerWebhookLogs(workspaceId);
      return res.json({ ok: true });
    }
  );

  app.post(
    '/api/messenger/conversations/:conversationId/reply',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const parsed = replySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid reply payload' });
      }
      const workspaceId = getWorkspaceId(req);
      const convId = String(req.params.conversationId);
      const conv = await dataStore.getMessengerConversationById(workspaceId, convId);
      if (!conv) {
        return res.status(404).json({ message: 'Messenger conversation not found' });
      }

      const { content, senderName, senderAvatar, isInternalNote } = parsed.data;
      const nowIso = new Date().toISOString();

      let metaDelivered = false;
      let warning: string | undefined;
      let metaMessageId: string | undefined;

      const cfg = await dataStore.getMessengerConfig(workspaceId);
      const pageToken = getActivePageToken(cfg);
      const psid = conv.psid || '';

      if (!isInternalNote && content) {
        if (!pageToken) {
          warning =
            'Reply saved in inbox, but no Page Access Token is saved on the server to send to Facebook.';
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
                message: { text: content },
              }),
            });
            const fbJson = (await fbResp.json()) as {
              message_id?: string;
              error?: { message?: string };
            };
            if (fbResp.ok && fbJson.message_id) {
              metaDelivered = true;
              metaMessageId = fbJson.message_id;
            } else {
              warning = fbJson.error?.message || `Meta Graph API returned HTTP ${fbResp.status}`;
            }
          } catch (err) {
            warning = err instanceof Error ? err.message : 'Failed to reach Meta Graph API';
          }
        }
      }

      const msg = {
        id: metaMessageId || `m_fb_${Date.now()}`,
        conversationId: conv.id,
        senderType: 'agent' as const,
        senderName,
        senderAvatar,
        content,
        isInternalNote,
        deliveryStatus: isInternalNote
          ? undefined
          : metaDelivered
          ? ('delivered' as const)
          : ('sent' as const),
        channel: 'facebook' as const,
        createdAt: nowIso,
      };
      if (metaMessageId) {
        await dataStore.markMessengerMessageSeen(workspaceId, metaMessageId);
      }

      const updated = await dataStore.appendMessengerMessage(workspaceId, conv.id, msg, {
        isInternalNote,
      });

      io.emit('message:created', { conversationId: conv.id, messageId: msg.id });

      return res.json({
        conversation: updated,
        metaDelivered,
        metaMessageId,
        warning,
      });
    }
  );

  app.patch(
    '/api/messenger/conversations/:conversationId',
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
        return res.status(404).json({ message: 'Messenger conversation not found' });
      }
      io.emit('conversation:updated', { conversationId: updated.id });
      return res.json(updated);
    }
  );
}
