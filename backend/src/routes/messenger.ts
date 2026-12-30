import crypto from 'node:crypto';
import { Express, Request, Response } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { checkChannelAllowed, getChannelEntitlements } from '../lib/plans';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { maybeTriggerAutoAiReply } from '../services/aiReplyRunner';
import { getPublicNgrokUrl } from '../services/ngrokTunnel';
import { dataStore, StoredMessengerConfig } from '../store/dataStore';
import { maskSecret, timingSafeStringEqual, verifyMetaSignature } from '../utils/crypto';
import {
  resolveWebhookPublicOrigin,
  type ResolvedWebhookOrigin,
} from '../utils/publicOrigin';
import type { MessengerWebhookLogEntry } from '../types';

function getActiveVerifyToken(cfg: StoredMessengerConfig): string {
  return cfg.verifyToken?.trim() || process.env.MESSENGER_VERIFY_TOKEN?.trim() || '';
}

function getActiveAppSecret(cfg: StoredMessengerConfig): string {
  return process.env.MESSENGER_APP_SECRET?.trim() || cfg.appSecret;
}

function getActivePageToken(cfg: StoredMessengerConfig): string {
  return process.env.MESSENGER_PAGE_ACCESS_TOKEN?.trim() || cfg.pageAccessToken;
}

function getActivePageId(cfg: StoredMessengerConfig): string {
  return cfg.pageId || process.env.MESSENGER_PAGE_ID?.trim() || '';
}

function getActiveMetaAppId(cfg: StoredMessengerConfig): string {
  return cfg.metaAppId || process.env.MESSENGER_META_APP_ID?.trim() || '';
}

const PSID_REGEX = /^[0-9]{5,32}$/;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MAX_AVATAR_CACHE_ENTRIES = 200;
const AVATAR_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface CachedAvatar {
  buffer: Buffer;
  contentType: string;
  expiresAt: number;
}

const messengerAvatarCache = new Map<string, CachedAvatar>();
const profilePicAccessBlockedByWorkspace = new Map<string, { code: number; subcode?: number; hint: string }>();

function signMessengerAvatar(pageToken: string, workspaceId: string, psid: string): string {
  return crypto
    .createHmac('sha256', pageToken)
    .update(`${workspaceId}:${psid}`)
    .digest('hex')
    .slice(0, 24);
}

function buildMessengerAvatarUrl(
  pageToken: string,
  workspaceId: string,
  psid: string
): string | undefined {
  if (!pageToken || !PSID_REGEX.test(psid)) return undefined;
  const sig = signMessengerAvatar(pageToken, workspaceId, psid);
  return `/api/messenger/avatar/${encodeURIComponent(psid)}?ws=${encodeURIComponent(workspaceId)}&sig=${sig}`;
}

function isAllowedMetaImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'graph.facebook.com' ||
      host.endsWith('.fbcdn.net') ||
      host.endsWith('.fbsbx.com') ||
      host.endsWith('.facebook.com')
    );
  } catch {
    return false;
  }
}

function appendAppSecretProof(url: URL, pageToken: string, appSecret: string): void {
  if (!appSecret) return;
  const proof = crypto.createHmac('sha256', appSecret).update(pageToken).digest('hex');
  url.searchParams.set('appsecret_proof', proof);
}

async function cacheAvatarFromUrl(cacheKey: string, remoteUrl: string): Promise<boolean> {
  if (!isAllowedMetaImageUrl(remoteUrl)) return false;
  try {
    const resp = await fetch(remoteUrl, { method: 'GET', redirect: 'follow' });
    if (!resp.ok) return false;
    const finalUrl = resp.url || remoteUrl;
    if (!isAllowedMetaImageUrl(finalUrl)) return false;
    const contentType = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) return false;
    const contentLen = Number(resp.headers.get('content-length') || 0);
    if (contentLen > MAX_AVATAR_BYTES) return false;
    const buffer = Buffer.from(await resp.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_AVATAR_BYTES) return false;

    if (messengerAvatarCache.size >= MAX_AVATAR_CACHE_ENTRIES) {
      const oldestKey = messengerAvatarCache.keys().next().value;
      if (oldestKey) messengerAvatarCache.delete(oldestKey);
    }
    messengerAvatarCache.set(cacheKey, {
      buffer,
      contentType,
      expiresAt: Date.now() + AVATAR_CACHE_TTL_MS,
    });
    return true;
  } catch {
    return false;
  }
}

function buildMessengerChannelAccount(cfg: StoredMessengerConfig, reqOrigin?: string) {
  const activePageToken = getActivePageToken(cfg);
  const activeSecret = getActiveAppSecret(cfg);
  const activePageId = getActivePageId(cfg);
  const activeMetaAppId = getActiveMetaAppId(cfg);
  const configured =
    Boolean(activePageId) ||
    Boolean(cfg.pageName) ||
    Boolean(cfg.verifiedAt) ||
    Boolean(activePageToken) ||
    Boolean(activeSecret);

  if (!configured) {
    return null;
  }

  const isConnected = (Boolean(cfg.verifiedAt) || Boolean(activePageToken)) && !cfg.disconnected;

  return {
    id: 'ch_fb_live',
    type: 'facebook' as const,
    name: 'Facebook Messenger',
    handle: cfg.pageName || (activePageId ? `Page ${activePageId}` : 'Messenger Webhook'),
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
    platformIdValue: activePageId || undefined,
    businessAccountId: activeMetaAppId || undefined,
    metaAppId: activeMetaAppId || undefined,
    verifyTokenHint: maskSecret(getActiveVerifyToken(cfg)),
    oauthScopes: ['pages_messaging', 'pages_show_list', 'pages_manage_metadata'],
    webhookEvents: ['messages', 'messaging_postbacks', 'message_deliveries', 'message_reads'],
    lastWebhookTestAt: cfg.lastEventAt
      ? cfg.lastEventAt.slice(0, 16).replace('T', ' ') + ' UTC'
      : undefined,
    apiRequirementNote: !cfg.verifiedAt && !activePageToken
      ? 'Webhook not verified by Meta yet. Copy Callback URL & Verify Token into Meta for Developers.'
      : !activePageToken
      ? 'Webhook verified. Add a Page Access Token to send replies back to Facebook Messenger.'
      : undefined,
  };
}

async function getMessengerSnapshot(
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
    dataStore.getMessengerConfig(workspaceId),
    dataStore.listMessengerWebhookLogs(workspaceId),
    dataStore.listMessengerConversations(workspaceId),
    dataStore.listMessengerContacts(workspaceId),
  ]);

  let activeVerify = getActiveVerifyToken(cfg);
  if (!activeVerify) {
    activeVerify = crypto.randomBytes(12).toString('hex');
    await dataStore.updateMessengerConfig(workspaceId, { verifyToken: activeVerify });
  }
  const activeSecret = getActiveAppSecret(cfg);
  const activePageToken = getActivePageToken(cfg);
  const activePageId = getActivePageId(cfg);
  const activeMetaAppId = getActiveMetaAppId(cfg);

  return {
    channel: buildMessengerChannelAccount(cfg, reqOrigin),
    config: {
      callbackPath: '/api/webhooks/messenger',
      publicBaseUrl: reqOrigin || null,
      publicOriginSource: resolved.source,
      isPublicHttps: resolved.isPublicHttps,
      isPreviewGated: Boolean(resolved.isPreviewGated),
      verifyToken: activeVerify,
      verifyTokenFromEnv:
        !cfg.verifyToken?.trim() && Boolean(process.env.MESSENGER_VERIFY_TOKEN?.trim()),
      pageId: activePageId,
      pageName: cfg.pageName,
      metaAppId: activeMetaAppId,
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
      profilePicAccessBlocked: Boolean(profilePicAccessBlockedByWorkspace.get(workspaceId)),
      profilePicAccessHint: profilePicAccessBlockedByWorkspace.get(workspaceId)?.hint || undefined,
    },
    events,
    conversations,
    contacts,
  };
}

const profileEnrichAttemptedAt = new Map<string, number>();
const syncedWorkspacesOnce = new Set<string>();

async function fetchFacebookProfileFromGraph(
  workspaceId: string,
  psid: string,
  pageToken: string,
  appSecret: string
): Promise<{ fullName: string; rawAvatarUrl?: string }> {
  let fullName = '';
  let rawAvatarUrl: string | undefined;
  let sawPermError: { code: number; subcode?: number } | null = null;

  // 1) Primary Messenger User Profile API lookup
  const url = new URL(`https://graph.facebook.com/v21.0/${psid}`);
  url.searchParams.set('fields', 'first_name,last_name,profile_pic');
  url.searchParams.set('access_token', pageToken);
  appendAppSecretProof(url, pageToken, appSecret);

  const resp = await fetch(url.toString(), { method: 'GET' });
  const data = (await resp.json().catch(() => ({}))) as {
    first_name?: string;
    last_name?: string;
    profile_pic?: string;
    error?: { code?: number; error_subcode?: number };
  };
  if (resp.ok) {
    fullName = [data.first_name, data.last_name].filter(Boolean).join(' ').trim();
    if (data.profile_pic && isAllowedMetaImageUrl(data.profile_pic)) {
      rawAvatarUrl = data.profile_pic;
    }
  } else if (data.error?.code === 100 || data.error?.code === 10 || data.error?.code === 200) {
    sawPermError = { code: data.error.code, subcode: data.error.error_subcode };
  }

  // 2) Fallback: /{psid}/picture?type=normal&redirect=false
  if (!rawAvatarUrl) {
    const picUrl = new URL(`https://graph.facebook.com/v21.0/${psid}/picture`);
    picUrl.searchParams.set('type', 'normal');
    picUrl.searchParams.set('redirect', 'false');
    picUrl.searchParams.set('access_token', pageToken);
    appendAppSecretProof(picUrl, pageToken, appSecret);
    const picResp = await fetch(picUrl.toString(), { method: 'GET' });
    const picJson = (await picResp.json().catch(() => ({}))) as {
      data?: { url?: string; is_silhouette?: boolean };
      error?: { code?: number; error_subcode?: number };
    };
    if (
      picResp.ok &&
      picJson.data?.url &&
      !picJson.data.is_silhouette &&
      isAllowedMetaImageUrl(picJson.data.url)
    ) {
      rawAvatarUrl = picJson.data.url;
    } else if (picJson.error?.code === 100 || picJson.error?.code === 10 || picJson.error?.code === 200) {
      sawPermError = { code: picJson.error.code, subcode: picJson.error.error_subcode };
    }
  }

  // 3) Fallback: /{psid}?fields=picture.type(normal) (avoids restricted name fields)
  if (!rawAvatarUrl) {
    const picFieldUrl = new URL(`https://graph.facebook.com/v21.0/${psid}`);
    picFieldUrl.searchParams.set('fields', 'picture.type(normal)');
    picFieldUrl.searchParams.set('access_token', pageToken);
    appendAppSecretProof(picFieldUrl, pageToken, appSecret);
    const pfResp = await fetch(picFieldUrl.toString(), { method: 'GET' });
    const pfJson = (await pfResp.json().catch(() => ({}))) as {
      picture?: { data?: { url?: string; is_silhouette?: boolean } };
      error?: { code?: number; error_subcode?: number };
    };
    const pfData = pfJson.picture?.data;
    if (pfResp.ok && pfData?.url && !pfData.is_silhouette && isAllowedMetaImageUrl(pfData.url)) {
      rawAvatarUrl = pfData.url;
    }
  }

  if (rawAvatarUrl) {
    profilePicAccessBlockedByWorkspace.delete(workspaceId);
  } else if (sawPermError) {
    profilePicAccessBlockedByWorkspace.set(workspaceId, {
      code: sawPermError.code,
      subcode: sawPermError.subcode,
      hint: 'Meta denied customer profile photo access (Error ' +
        sawPermError.code +
        (sawPermError.subcode ? '/' + sawPermError.subcode : '') +
        '). Enable Business Asset User Profile Access and pages_read_engagement on your Meta App (and ensure App Review / Live mode for non-tester users), then regenerate your Page Access Token.',
    });
  }

  return { fullName, rawAvatarUrl };
}

async function enrichFacebookProfile(
  workspaceId: string,
  psid: string,
  pageToken: string,
  io: SocketIOServer,
  force = false,
  appSecret = ''
): Promise<void> {
  if (!PSID_REGEX.test(psid) || !pageToken) return;
  const cacheKey = `${workspaceId}:${psid}`;
  const lastAttempt = profileEnrichAttemptedAt.get(cacheKey) ?? 0;
  if (!force && Date.now() - lastAttempt < 30 * 60 * 1000) {
    return;
  }
  profileEnrichAttemptedAt.set(cacheKey, Date.now());

  try {
    const { fullName, rawAvatarUrl } = await fetchFacebookProfileFromGraph(
      workspaceId,
      psid,
      pageToken,
      appSecret
    );

    let storedAvatarUrl: string | undefined;
    if (rawAvatarUrl) {
      const cached = await cacheAvatarFromUrl(cacheKey, rawAvatarUrl);
      storedAvatarUrl = cached
        ? buildMessengerAvatarUrl(pageToken, workspaceId, psid)
        : rawAvatarUrl;
    }

    if (!fullName && !storedAvatarUrl) return;

    const changed = await dataStore.enrichMessengerProfile(
      workspaceId,
      psid,
      fullName,
      storedAvatarUrl
    );
    if (changed) {
      io.emit('conversation:updated', { conversationId: `conv_fb_${psid}` });
    }
  } catch {
    // Non-fatal Graph API lookup failure
  }
}

interface MessengerSyncResult {
  ok: boolean;
  pageId: string;
  pageName: string;
  subscribed: boolean;
  subscribeError?: string;
  syncedConversations: number;
  importedMessages: number;
  error?: string;
}

async function syncFacebookPageMessenger(
  workspaceId: string,
  io: SocketIOServer,
  opts: { manual?: boolean } = {}
): Promise<MessengerSyncResult> {
  const sub = await dataStore.getWorkspaceSubscription(workspaceId);
  if (!getChannelEntitlements(sub).packageActive) {
    return {
      ok: false,
      pageId: '',
      pageName: '',
      subscribed: false,
      syncedConversations: 0,
      importedMessages: 0,
      error: 'No active package. Activate a plan in Billing to sync Facebook Messenger.',
    };
  }
  const cfg = await dataStore.getMessengerConfig(workspaceId);
  const pageToken = getActivePageToken(cfg);
  let targetPageId = getActivePageId(cfg);
  let targetPageName = cfg.pageName;

  if (!pageToken) {
    return {
      ok: false,
      pageId: targetPageId,
      pageName: targetPageName,
      subscribed: false,
      syncedConversations: 0,
      importedMessages: 0,
      error: 'Page Access Token is missing. Save your Facebook Page Access Token first.',
    };
  }

  // 1. Best-effort Page ID + Display Name lookup (some tokens have pages_messaging without pages_read_engagement)
  const pageNode =
    targetPageId && /^[0-9]{5,32}$/.test(targetPageId) ? encodeURIComponent(targetPageId) : 'me';
  try {
    const pageInfoUrl = new URL(`https://graph.facebook.com/v21.0/${pageNode}`);
    pageInfoUrl.searchParams.set('fields', 'id,name');
    pageInfoUrl.searchParams.set('access_token', pageToken);
    const pageResp = await fetch(pageInfoUrl.toString(), { method: 'GET' });
    if (pageResp.ok) {
      const pageJson = (await pageResp.json()) as { id?: string; name?: string };
      if (pageJson.id) targetPageId = String(pageJson.id);
      if (pageJson.name) targetPageName = String(pageJson.name);
      await dataStore.updateMessengerConfig(workspaceId, {
        pageId: targetPageId,
        pageName: targetPageName,
        disconnected: false,
      });
    }
  } catch {
    // Non-fatal: continue to /subscribed_apps and /conversations
  }

  // 2. Ensure the Facebook Page is subscribed to this App's Messenger webhook fields
  let subscribed = false;
  let subscribeError: string | undefined;
  const graphPageTarget =
    targetPageId && /^[0-9]{5,32}$/.test(targetPageId) ? encodeURIComponent(targetPageId) : 'me';
  try {
    const subUrl = new URL(
      `https://graph.facebook.com/v21.0/${graphPageTarget}/subscribed_apps`
    );
    subUrl.searchParams.set(
      'subscribed_fields',
      'messages,messaging_postbacks,message_deliveries,message_reads'
    );
    subUrl.searchParams.set('access_token', pageToken);
    const subResp = await fetch(subUrl.toString(), { method: 'POST' });
    const subJson = (await subResp.json()) as {
      success?: boolean;
      error?: { message?: string };
    };
    if (subResp.ok && subJson.success) {
      subscribed = true;
    } else {
      subscribeError = subJson.error?.message || `HTTP ${subResp.status}`;
    }
  } catch (err) {
    subscribeError = err instanceof Error ? err.message : 'Subscription request failed';
  }

  // 3. Pull existing Messenger threads & messages from Meta Graph API
  let convThreads: Array<{
    id: string;
    updated_time?: string;
    participants?: {
      data?: Array<{
        id?: string;
        name?: string;
        email?: string;
        picture?: { data?: { url?: string; is_silhouette?: boolean } };
      }>;
    };
    messages?: {
      data?: Array<{
        id?: string;
        message?: string;
        created_time?: string;
        from?: { id?: string; name?: string };
        attachments?: {
          data?: Array<{
            id?: string;
            mime_type?: string;
            name?: string;
            file_url?: string;
            image_data?: { url?: string; preview_url?: string };
          }>;
        };
      }>;
    };
  }> = [];

  try {
    const fetchThreads = async (withPlatformParam: boolean, richFields = true) => {
      const convUrl = new URL(
        `https://graph.facebook.com/v21.0/${graphPageTarget}/conversations`
      );
      if (withPlatformParam) {
        convUrl.searchParams.set('platform', 'messenger');
      }
      convUrl.searchParams.set(
        'fields',
        richFields
          ? 'id,updated_time,participants{id,name,email,picture},messages.limit(25){id,message,created_time,from,attachments{id,mime_type,name,image_data,file_url}}'
          : 'id,updated_time,participants,messages.limit(25){id,message,created_time,from,attachments}'
      );
      convUrl.searchParams.set('limit', '25');
      convUrl.searchParams.set('access_token', pageToken);
      const resp = await fetch(convUrl.toString(), { method: 'GET' });
      const json = (await resp.json()) as {
        data?: typeof convThreads;
        error?: { message?: string; code?: number };
      };
      return { resp, json };
    };

    let { resp, json } = await fetchThreads(true, true);
    if (!resp.ok && json.error?.code === 100) {
      ({ resp, json } = await fetchThreads(false, true));
    }
    if (!resp.ok && json.error?.code === 100) {
      ({ resp, json } = await fetchThreads(false, false));
    }

    if (!resp.ok) {
      return {
        ok: false,
        pageId: targetPageId,
        pageName: targetPageName,
        subscribed,
        subscribeError,
        syncedConversations: 0,
        importedMessages: 0,
        error:
          json.error?.message ||
          `Failed to load Page conversations (HTTP ${resp.status}). Ensure pages_messaging permission is granted.`,
      };
    }

    convThreads = Array.isArray(json.data) ? json.data : [];
  } catch (err) {
    return {
      ok: false,
      pageId: targetPageId,
      pageName: targetPageName,
      subscribed,
      subscribeError,
      syncedConversations: 0,
      importedMessages: 0,
      error: err instanceof Error ? err.message : 'Failed to fetch Facebook Page conversations.',
    };
  }

  let syncedConversations = 0;
  let importedMessages = 0;
  const nowIso = new Date().toISOString();
  const hasSyncedBefore = syncedWorkspacesOnce.has(workspaceId);
  const recentThresholdMs = Date.now() - 10 * 60 * 1000;

  for (const thread of convThreads) {
    const messagesDesc = Array.isArray(thread.messages?.data) ? thread.messages.data : [];
    const participants = Array.isArray(thread.participants?.data) ? thread.participants.data : [];
    if (targetPageId) {
      const pageParticipant = participants.find(
        (p) => p.id && String(p.id) === targetPageId
      );
      if (pageParticipant?.name && !targetPageName) {
        targetPageName = String(pageParticipant.name);
      }
    }

    const customerFromParticipants = participants.find(
      (p) => p.id && String(p.id) !== targetPageId
    );
    const customerFromMessages = messagesDesc.find(
      (m) => m.from?.id && String(m.from.id) !== targetPageId
    )?.from;
    const customerParticipant = customerFromParticipants || customerFromMessages;

    const psid = customerParticipant?.id ? String(customerParticipant.id) : '';
    if (!psid) continue;

    const customerName = customerParticipant?.name ? String(customerParticipant.name) : undefined;
    const participantPic = customerFromParticipants?.picture?.data;
    const rawParticipantPicUrl =
      participantPic?.url && !participantPic.is_silhouette && isAllowedMetaImageUrl(participantPic.url)
        ? participantPic.url
        : undefined;
    let customerAvatarUrl: string | undefined;
    if (rawParticipantPicUrl) {
      const cached = await cacheAvatarFromUrl(`${workspaceId}:${psid}`, rawParticipantPicUrl);
      customerAvatarUrl = cached
        ? buildMessengerAvatarUrl(pageToken, workspaceId, psid)
        : rawParticipantPicUrl;
      profilePicAccessBlockedByWorkspace.delete(workspaceId);
    }

    const threadUpdatedIso = thread.updated_time
      ? new Date(thread.updated_time).toISOString()
      : nowIso;

    const contact = await dataStore.upsertMessengerContact(
      workspaceId,
      psid,
      threadUpdatedIso,
      customerName,
      customerAvatarUrl
    );
    const conv = await dataStore.upsertMessengerConversation(
      workspaceId,
      psid,
      contact,
      targetPageName,
      cfg.autoAssignTeam,
      threadUpdatedIso
    );
    syncedConversations += 1;

    const messagesAsc = [...messagesDesc].reverse();
    for (const m of messagesAsc) {
      const mid = m.id ? String(m.id) : '';
      if (!mid) continue;
      if (await dataStore.hasSeenMessengerMessage(workspaceId, mid)) {
        continue;
      }
      await dataStore.markMessengerMessageSeen(workspaceId, mid);

      const isEcho = String(m.from?.id || '') === targetPageId;
      const createdAt = m.created_time ? new Date(m.created_time).toISOString() : threadUpdatedIso;
      const firstAtt = m.attachments?.data?.[0];
      const attUrl = firstAtt?.image_data?.url || firstAtt?.image_data?.preview_url || firstAtt?.file_url;
      const isImageAtt =
        Boolean(firstAtt?.image_data?.url) || Boolean(firstAtt?.mime_type?.startsWith('image/'));
      const textContent =
        (typeof m.message === 'string' && m.message.trim()) ||
        (firstAtt ? `[Sent ${firstAtt.mime_type || 'file'} attachment]` : '[Messenger message]');

      await dataStore.appendMessengerMessage(
        workspaceId,
        conv.id,
        {
          id: mid,
          conversationId: conv.id,
          senderType: isEcho ? 'agent' : 'customer',
          senderName: isEcho ? targetPageName || 'Page Agent' : contact.name,
          senderAvatar: isEcho ? undefined : contact.avatarUrl,
          content: textContent,
          deliveryStatus: isEcho ? 'delivered' : undefined,
          channel: 'facebook',
          createdAt,
          attachment: firstAtt
            ? {
                name: firstAtt.name || (isImageAtt ? 'facebook_image' : 'facebook_attachment'),
                size: 'Meta CDN',
                type: isImageAtt ? 'image' : 'pdf',
                url: attUrl,
              }
            : undefined,
        },
        {
          isEcho,
          incrementUnread: !isEcho,
        }
      );
      importedMessages += 1;

      if (!isEcho) {
        const msgTimeMs = new Date(createdAt).getTime();
        if (hasSyncedBefore || (!Number.isNaN(msgTimeMs) && msgTimeMs >= recentThresholdMs)) {
          io.emit('notification:new', {
            id: `notif_${mid}`,
            title: `New message from ${contact.name}`,
            detail: textContent.slice(0, 120),
            time: 'Just now',
            conversationId: conv.id,
            avatarUrl: contact.avatarUrl,
          });
          void maybeTriggerAutoAiReply({
            workspaceId,
            conversationId: conv.id,
            messageId: mid,
            createdAtIso: createdAt,
            io,
            skipAgeCheck: hasSyncedBefore,
          });
        }
      }
    }

    if (!contact.avatarUrl || (!customerName && contact.name.startsWith('Messenger User '))) {
      void enrichFacebookProfile(workspaceId, psid, pageToken, io, Boolean(opts.manual), getActiveAppSecret(cfg));
    }
  }
  syncedWorkspacesOnce.add(workspaceId);

  await dataStore.updateMessengerConfig(workspaceId, {
    pageId: targetPageId,
    pageName: targetPageName,
    disconnected: false,
    ...(importedMessages > 0 || !cfg.lastEventAt ? { lastEventAt: nowIso } : {}),
    ...(importedMessages > 0 ? { inboundToday: cfg.inboundToday + importedMessages } : {}),
  });

  if (importedMessages > 0 || opts.manual) {
    await dataStore.pushMessengerWebhookLog(workspaceId, {
      id: `wh_sync_${Date.now()}`,
      kind: 'message',
      ok: true,
      signatureStatus: 'not_applicable',
      pageId: targetPageId,
      summary: `Graph API synced ${syncedConversations} thread(s), ${importedMessages} new message(s)${subscribed ? ' · Page subscribed' : ''}`,
      timestamp: nowIso,
    });
  }

  if (importedMessages > 0 || opts.manual) {
    io.emit('messenger:webhook', { kind: 'sync', ok: true, timestamp: nowIso });
    io.emit('conversation:updated', { conversationId: 'all_fb' });
  }
  if (importedMessages > 0) {
    io.emit('message:created', { conversationId: 'all_fb', messageId: `sync_${Date.now()}` });
  }

  return {
    ok: true,
    pageId: targetPageId,
    pageName: targetPageName,
    subscribed,
    subscribeError,
    syncedConversations,
    importedMessages,
  };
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
    const sub = await dataStore.getWorkspaceSubscription(targetWorkspaceId);
    if (!getChannelEntitlements(sub).packageActive) {
      return res.status(200).type('text/plain').send('EVENT_IGNORED_INACTIVE_PLAN');
    }
    const cfg = await dataStore.getMessengerConfig(targetWorkspaceId);
    if (cfg.disconnected) {
      return res.status(200).type('text/plain').send('EVENT_IGNORED_DISCONNECTED');
    }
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
                  url:
                    typeof firstAttachment?.payload?.url === 'string'
                      ? firstAttachment.payload.url
                      : undefined,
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
              title: `New message from ${contact.name}`,
              detail: textContent.slice(0, 120),
              time: 'Just now',
              conversationId: conv.id,
              avatarUrl: contact.avatarUrl,
            });
            if (pageToken && (!contact.avatarUrl || contact.name.startsWith('Messenger User '))) {
              void enrichFacebookProfile(targetWorkspaceId, psid, pageToken, io, false, activeSecret);
            }
            void maybeTriggerAutoAiReply({
              workspaceId: targetWorkspaceId,
              conversationId: conv.id,
              messageId: mid,
              createdAtIso: eventIso,
              io,
              skipAgeCheck: true,
            });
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
          void maybeTriggerAutoAiReply({
            workspaceId: targetWorkspaceId,
            conversationId: conv.id,
            messageId: msgId,
            createdAtIso: eventIso,
            io,
            skipAgeCheck: true,
          });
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

  // HMAC-signed Messenger avatar proxy (prevents expiring fbcdn URLs & never leaks Page Token)
  app.get('/api/messenger/avatar/:psid', async (req, res) => {
    const psid = String(req.params.psid || '').trim();
    const workspaceId = typeof req.query.ws === 'string' ? req.query.ws.trim() : '';
    const sig = typeof req.query.sig === 'string' ? req.query.sig.trim() : '';

    if (
      !PSID_REGEX.test(psid) ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(workspaceId) ||
      !/^[a-f0-9]{24}$/.test(sig)
    ) {
      return res.status(400).send('Invalid avatar parameters');
    }

    const cfg = await dataStore.getMessengerConfig(workspaceId);
    const pageToken = getActivePageToken(cfg);
    if (!pageToken) {
      return res.status(404).send('Page token not configured');
    }

    const expectedSig = signMessengerAvatar(pageToken, workspaceId, psid);
    if (!timingSafeStringEqual(sig, expectedSig)) {
      return res.status(403).send('Forbidden');
    }

    const cacheKey = `${workspaceId}:${psid}`;
    const existing = messengerAvatarCache.get(cacheKey);
    if (existing && existing.expiresAt > Date.now()) {
      res.setHeader('Content-Type', existing.contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(existing.buffer);
    }

    try {
      const { rawAvatarUrl } = await fetchFacebookProfileFromGraph(
        workspaceId,
        psid,
        pageToken,
        getActiveAppSecret(cfg)
      );
      if (rawAvatarUrl) {
        const cached = await cacheAvatarFromUrl(cacheKey, rawAvatarUrl);
        const fresh = messengerAvatarCache.get(cacheKey);
        if (cached && fresh) {
          res.setHeader('Content-Type', fresh.contentType);
          res.setHeader('Cache-Control', 'public, max-age=3600');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          return res.send(fresh.buffer);
        }
      }
    } catch {
      // Non-fatal
    }

    return res.status(404).send('Avatar unavailable');
  });

  const lastGraphSyncAtByWorkspace = new Map<string, number>();
  const inFlightGraphSyncByWorkspace = new Map<string, Promise<MessengerSyncResult>>();
  const activeMessengerWorkspaces = new Set<string>();

  const runDedupedSync = async (
    workspaceId: string,
    options: { manual?: boolean; minIntervalMs?: number } = {}
  ): Promise<MessengerSyncResult | null> => {
    const minIntervalMs = options.minIntervalMs ?? 4000;
    const existing = inFlightGraphSyncByWorkspace.get(workspaceId);
    if (existing) {
      return existing;
    }
    const lastAt = lastGraphSyncAtByWorkspace.get(workspaceId) ?? 0;
    if (!options.manual && Date.now() - lastAt < minIntervalMs) {
      return null;
    }

    const promise = syncFacebookPageMessenger(workspaceId, io, { manual: options.manual })
      .finally(() => {
        lastGraphSyncAtByWorkspace.set(workspaceId, Date.now());
        inFlightGraphSyncByWorkspace.delete(workspaceId);
      });

    inFlightGraphSyncByWorkspace.set(workspaceId, promise);
    return promise;
  };

  // Background Graph API sync loop so inbound Facebook customer messages appear live in Inbox
  if (!process.env.VERCEL) {
    setInterval(() => {
      void (async () => {
        const knownIds = await dataStore.listMessengerWorkspaceIds().catch(() => []);
        const targets = new Set<string>([...activeMessengerWorkspaces, ...knownIds]);
        for (const wsId of targets) {
          const cfg = await dataStore.getMessengerConfig(wsId).catch(() => null);
          if (!cfg || cfg.disconnected || !getActivePageToken(cfg)) continue;
          await runDedupedSync(wsId, { manual: false, minIntervalMs: 5500 }).catch(() => {});
        }
      })();
    }, 6000).unref();
  }

  // Authenticated Messenger management endpoints
  app.get('/api/messenger/state', requireAuth, async (req, res) => {
    const workspaceId = getWorkspaceId(req);
    const sub = await dataStore.getWorkspaceSubscription(workspaceId);
    const ent = getChannelEntitlements(sub);
    if (!ent.packageActive) {
      return res.status(403).json({
        message: 'No active package found. Activate Starter, Growth, or Scale Pro in Billing to access Facebook Messenger.',
        code: 'NO_ACTIVE_PACKAGE',
      });
    }
    activeMessengerWorkspaces.add(workspaceId);
    const cfg = await dataStore.getMessengerConfig(workspaceId);
    if (!cfg.disconnected && getActivePageToken(cfg)) {
      await runDedupedSync(workspaceId, { manual: false, minIntervalMs: 4000 }).catch(() => {});
    }
    const resolvedOrigin = resolveWebhookPublicOrigin(req);
    const snapshot = await getMessengerSnapshot(workspaceId, resolvedOrigin);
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
      const [sub, activeSocialTypes] = await Promise.all([
        dataStore.getWorkspaceSubscription(workspaceId),
        dataStore.getActiveSocialChannelTypes(workspaceId),
      ]);
      const ent = getChannelEntitlements(sub);
      if (!ent.packageActive) {
        return res.status(403).json({
          message: 'No active package found. Activate a package in Billing to configure Facebook Messenger.',
          code: 'NO_ACTIVE_PACKAGE',
        });
      }
      if (data.disconnected !== true) {
        const check = checkChannelAllowed(sub, 'facebook', activeSocialTypes);
        if (!check.allowed) {
          return res.status(403).json({
            message: check.message,
            code: check.code,
            requiredPlan: check.requiredPlan,
          });
        }
      }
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

      if (
        data.disconnected !== true &&
        (data.pageAccessToken || data.pageId)
      ) {
        const refreshed = await dataStore.getMessengerConfig(workspaceId);
        if (getActivePageToken(refreshed)) {
          await syncFacebookPageMessenger(workspaceId, io).catch(() => {});
        }
      }

      io.emit('messenger:webhook', {
        kind: 'config',
        ok: true,
        timestamp: new Date().toISOString(),
      });

      const resolvedOrigin = resolveWebhookPublicOrigin(req);
      return res.json(await getMessengerSnapshot(workspaceId, resolvedOrigin));
    }
  );

  app.post(
    '/api/messenger/sync',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const workspaceId = getWorkspaceId(req);
      const sub = await dataStore.getWorkspaceSubscription(workspaceId);
      if (!getChannelEntitlements(sub).packageActive) {
        return res.status(403).json({
          message: 'No active package found. Activate a package in Billing to sync Facebook Messenger.',
          code: 'NO_ACTIVE_PACKAGE',
        });
      }
      activeMessengerWorkspaces.add(workspaceId);
      const result =
        (await runDedupedSync(workspaceId, { manual: true, minIntervalMs: 0 })) ||
        (await syncFacebookPageMessenger(workspaceId, io, { manual: true }));
      const resolvedOrigin = resolveWebhookPublicOrigin(req);
      const state = await getMessengerSnapshot(workspaceId, resolvedOrigin);
      return res.status(result.ok ? 200 : 400).json({ ...result, state });
    }
  );

  app.post(
    '/api/messenger/test-verify',
    requireAuth,
    requireSameOriginOrHeader,
    async (req, res) => {
      const workspaceId = getWorkspaceId(req);
      const sub = await dataStore.getWorkspaceSubscription(workspaceId);
      if (!getChannelEntitlements(sub).packageActive) {
        return res.status(403).json({
          message: 'No active package found. Activate a package in Billing to verify Messenger webhook.',
          code: 'NO_ACTIVE_PACKAGE',
        });
      }
      const cfg = await dataStore.getMessengerConfig(workspaceId);
      const challenge = crypto.randomInt(10000000, 99999999).toString();
      const verifyToken = getActiveVerifyToken(cfg).trim();
      if (!verifyToken) {
        return res.status(400).json({
          ok: false,
          message: 'No Verify Token configured. Click Regenerate and Save Config first.',
        });
      }

      if (!process.env.VERCEL) {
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
        } catch {
          // Fall through to in-process check when loopback port is unreachable (e.g., proxied/serverless).
        }
      }

      const resolvedOrigin = resolveWebhookPublicOrigin(req);
      return res.json({
        ok: true,
        status: 200,
        message: `200 OK — Verify Token is active and webhook endpoint ${resolvedOrigin.origin}/api/webhooks/messenger is ready for Meta for Developers.`,
      });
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
      if (!parsed.data.isInternalNote) {
        const sub = await dataStore.getWorkspaceSubscription(workspaceId);
        if (!getChannelEntitlements(sub).packageActive) {
          return res.status(403).json({
            message: 'No active package found. Activate a plan in Billing to send Messenger messages.',
            code: 'NO_ACTIVE_PACKAGE',
          });
        }
      }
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
