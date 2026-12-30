import axios, { AxiosError } from 'axios';
import { useAppStore } from '@/store/useAppStore';
import {
  env,
  getCurrentFrontendOrigin,
  isTrustedBackendUrl,
  verifyBackendOriginHeaders,
} from '@/lib/env';
import {
  ActiveSession,
  Agent,
  AiBrainEntry,
  AiBrainEntryKind,
  AiKnowledgeItem,
  AiProviderConfigPublic,
  AiProviderKind,
  AiProviderPreset,
  AiSettings,
  AiUsageMetrics,
  AiUserProfile,
  ApiKeyRecord,
  AuditLogEntry,
  BillingInvoice,
  ChannelAccount,
  ChannelType,
  ChatWidgetConfig,
  Contact,
  ContactCustomField,
  ContactIdentity,
  Conversation,
  ConversationStatus,
  CreatePlatformUserPayload,
  DashboardMetrics,
  EcommerceOrder,
  EcommerceOrderPaymentStatus,
  EcommerceOrderStatus,
  EcommercePaymentMethod,
  EcommercePaymentProvider,
  EcommercePaymentRecord,
  EcommercePaymentRecordStatus,
  EcommercePlatform,
  EcommerceProduct,
  EcommercePublicConfig,
  Message,
  MessengerServerState,
  NgrokStatus,
  PaymentTransaction,
  PermissionKey,
  PlatformRole,
  PlatformUser,
  RolePermissionsBundle,
  SmtpConfigUpdatePayload,
  SmtpPublicConfig,
  SubscriptionState,
  Team,
  TelegramServerState,
  UpdatePlatformUserPayload,
  WebhookEndpointConfig,
  Workspace,
} from '@/types';

export const SERVER_ORIGIN = env.SERVER_ORIGIN;

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 500, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function getHeaderValue(headers: unknown, name: string): string | null {
  if (!headers || typeof headers !== 'object') return null;
  const maybeGet = (headers as { get?: (key: string) => unknown }).get;
  if (typeof maybeGet === 'function') {
    const val = maybeGet.call(headers, name);
    return typeof val === 'string' ? val : val != null ? String(val) : null;
  }
  const record = headers as Record<string, unknown>;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(record)) {
    if (k.toLowerCase() === target) {
      return typeof v === 'string' ? v : v != null ? String(v) : null;
    }
  }
  return null;
}

function resolveRequestTargetUrl(baseURL?: string, url?: string): string {
  if (url && /^https?:\/\//i.test(url)) return url;
  const base = (baseURL || '').replace(/\/+$/, '');
  const path = (url || '').replace(/^\/+/, '');
  if (!base) return url || '/';
  return path ? `${base}/${path}` : base;
}

export const httpClient = axios.create({
  baseURL: env.API_BASE_URL,
  timeout: env.REQUEST_TIMEOUT_MS,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
});

const serverClient = axios.create({
  baseURL: SERVER_ORIGIN || undefined,
  timeout: env.REQUEST_TIMEOUT_MS,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
});

const attachRequestSecurity = (config: import('axios').InternalAxiosRequestConfig) => {
  const targetUrl = resolveRequestTargetUrl(config.baseURL, config.url);
  if (!isTrustedBackendUrl(targetUrl)) {
    return Promise.reject(
      new ApiError(
        'Untrusted backend API URL blocked by frontend security cross-check.',
        403,
        'UNTRUSTED_BACKEND_URL'
      )
    );
  }
  const frontendOrigin = getCurrentFrontendOrigin();
  if (frontendOrigin) {
    config.headers['X-Frontend-Origin'] = frontendOrigin;
  }
  const { authToken, activeWorkspaceId } = useAppStore.getState();
  if (authToken) {
    config.headers.Authorization = `Bearer ${authToken}`;
  }
  if (activeWorkspaceId) {
    config.headers['X-Workspace-Id'] = activeWorkspaceId;
  }
  return config;
};

const verifyResponseOrigin = (response: import('axios').AxiosResponse) => {
  const responseUrl =
    (response.request && typeof response.request === 'object' && 'responseURL' in response.request
      ? String((response.request as { responseURL?: string }).responseURL || '')
      : '') || undefined;

  const check = verifyBackendOriginHeaders(
    getHeaderValue(response.headers, 'x-backend-origin-verified'),
    getHeaderValue(response.headers, 'x-authorized-origin'),
    responseUrl
  );

  if (!check.ok) {
    return Promise.reject(
      new ApiError(
        check.reason || 'Backend did not authorize this frontend domain.',
        403,
        'ORIGIN_NOT_AUTHORIZED'
      )
    );
  }
  return response;
};

httpClient.interceptors.request.use(attachRequestSecurity);
serverClient.interceptors.request.use(attachRequestSecurity);

httpClient.interceptors.response.use(
  verifyResponseOrigin,
  (error: AxiosError<{ message?: string; code?: string }>) => {
    if (error instanceof ApiError) {
      return Promise.reject(error);
    }
    const status = error.response?.status ?? 500;
    const message =
      error.response?.data?.message ||
      error.message ||
      'Unable to reach workspace API server.';
    if (status === 401 && useAppStore.getState().isAuthenticated) {
      useAppStore.getState().signOut();
    }
    return Promise.reject(new ApiError(message, status, error.response?.data?.code));
  }
);

serverClient.interceptors.response.use(
  verifyResponseOrigin,
  (error: AxiosError<{ message?: string; code?: string }>) => {
    if (error instanceof ApiError) {
      return Promise.reject(error);
    }
    const status = error.response?.status ?? 500;
    const message =
      error.response?.data?.message ||
      error.message ||
      'Unable to reach server API.';
    if (status === 401 && useAppStore.getState().isAuthenticated) {
      useAppStore.getState().signOut();
    }
    return Promise.reject(new ApiError(message, status, error.response?.data?.code));
  }
);

export const authApi = {
  getStatus: (): Promise<{ hasUsers: boolean; requiresSetup: boolean }> =>
    httpClient.get('/auth/status').then((r) => r.data),
  setupOwner: (payload: {
    fullName: string;
    email: string;
    password: string;
    company?: string;
  }): Promise<{
    token: string;
    requiresTwoFactor: boolean;
    user: {
      id: string;
      name: string;
      email: string;
      role: string;
      workspaceId: string;
      permissions?: string[];
    };
  }> => httpClient.post('/auth/setup', payload).then((r) => r.data),
  login: (payload: {
    email: string;
    password: string;
    requestTwoFactor?: boolean;
  }): Promise<{
    token: string;
    requiresTwoFactor: boolean;
    user: {
      id: string;
      name: string;
      email: string;
      role?: string;
      workspaceId?: string;
      permissions?: string[];
    };
  }> => httpClient.post('/auth/login', payload).then((r) => r.data),
  register: (payload: {
    fullName: string;
    email: string;
    company: string;
    password: string;
  }): Promise<{
    message: string;
    token?: string;
    user?: {
      id: string;
      name: string;
      email: string;
      role?: string;
      workspaceId: string;
      permissions?: string[];
    };
  }> => httpClient.post('/auth/register', payload).then((r) => r.data),
  verifyTwoFactor: (
    code: string,
    challengeToken?: string
  ): Promise<{
    token: string;
    user?: {
      id: string;
      name: string;
      email: string;
      role?: string;
      workspaceId?: string;
      permissions?: string[];
    };
  }> => httpClient.post('/auth/2fa/verify', { code, challengeToken }).then((r) => r.data),
  forgotPassword: (
    email: string
  ): Promise<{
    ok: boolean;
    delivery: 'email' | 'preview';
    message: string;
    previewResetUrl?: string;
  }> => httpClient.post('/auth/forgot-password', { email }).then((r) => r.data),
  validateResetToken: (
    token: string
  ): Promise<{ valid: boolean; emailMasked?: string; message?: string }> =>
    httpClient
      .get('/auth/reset-password/validate', { params: { token } })
      .then((r) => r.data),
  verifyOtp: (email: string, code: string): Promise<{ ok: boolean }> =>
    httpClient.post('/auth/verify-otp', { email, code }).then((r) => r.data),
  resetPassword: (payload: {
    token: string;
    password: string;
  }): Promise<{
    token: string;
    user: {
      id: string;
      name: string;
      email: string;
      role?: string;
      workspaceId: string;
      permissions?: string[];
    };
  }> => httpClient.post('/auth/reset-password', payload).then((r) => r.data),
  me: (): Promise<{
    id: string;
    name: string;
    email: string;
    role: PlatformRole;
    workspaceId: string;
    status: 'active' | 'disabled';
    permissions: PermissionKey[];
    twoFactorEnabled: boolean;
  }> => httpClient.get('/auth/me').then((r) => r.data),
  getTwoFactorStatus: (): Promise<{
    enabled: boolean;
    configured: boolean;
    pendingSetup: boolean;
    verifiedAt: string | null;
  }> => httpClient.get('/auth/2fa/status').then((r) => r.data),
  setupTwoFactor: (): Promise<{
    qrCodeDataUrl: string;
    manualEntryKey: string;
    issuer: string;
    accountName: string;
    periodSeconds: number;
    digits: number;
  }> => httpClient.post('/auth/2fa/setup').then((r) => r.data),
  cancelTwoFactorSetup: (): Promise<{ ok: boolean }> =>
    httpClient.post('/auth/2fa/cancel').then((r) => r.data),
  confirmTwoFactor: (
    code: string
  ): Promise<{
    enabled: boolean;
    configured: boolean;
    verifiedAt: string;
    message: string;
  }> => httpClient.post('/auth/2fa/confirm', { code }).then((r) => r.data),
  verifyCurrentTwoFactor: (
    code: string
  ): Promise<{
    verified: boolean;
    verifiedAt: string;
    message: string;
  }> => httpClient.post('/auth/2fa/verify-current', { code }).then((r) => r.data),
  disableTwoFactor: (
    code?: string
  ): Promise<{
    enabled: boolean;
    configured: boolean;
    message: string;
  }> => httpClient.post('/auth/2fa/disable', code ? { code } : {}).then((r) => r.data),
  logout: (): Promise<{ ok: boolean }> => httpClient.post('/auth/logout').then((r) => r.data),
};

export const usersApi = {
  list: () => httpClient.get<PlatformUser[]>('/users').then((r) => r.data),
  create: (payload: CreatePlatformUserPayload) =>
    httpClient.post<PlatformUser>('/users', payload).then((r) => r.data),
  update: (payload: UpdatePlatformUserPayload) => {
    const { id, ...body } = payload;
    return httpClient.patch<PlatformUser>(`/users/${encodeURIComponent(id)}`, body).then((r) => r.data);
  },
  remove: (id: string) =>
    httpClient.delete<{ ok: boolean }>(`/users/${encodeURIComponent(id)}`).then((r) => r.data),
  getRolePermissions: () =>
    httpClient.get<RolePermissionsBundle>('/roles/permissions').then((r) => r.data),
  updateRolePermissions: (payload: { role: PlatformRole; permissions: PermissionKey[] }) =>
    httpClient
      .put<RolePermissionsBundle>(
        `/roles/${encodeURIComponent(payload.role)}/permissions`,
        { permissions: payload.permissions }
      )
      .then((r) => r.data),
};

export const workspaceApi = {
  getDashboard: () => httpClient.get<DashboardMetrics>('/analytics/overview').then((r) => r.data),
  getWorkspaces: () => httpClient.get<Workspace[]>('/workspaces').then((r) => r.data),
};

export const messengerApi = {
  getState: (): Promise<MessengerServerState> =>
    serverClient.get<MessengerServerState>('/api/messenger/state').then((r) => r.data),
  saveConfig: (payload: {
    pageId?: string;
    pageName?: string;
    metaAppId?: string;
    verifyToken?: string;
    autoAssignTeam?: string;
    appSecret?: string;
    pageAccessToken?: string;
    clearAppSecret?: boolean;
    clearPageAccessToken?: boolean;
    disconnected?: boolean;
  }) => serverClient.put<MessengerServerState>('/api/messenger/config', payload).then((r) => r.data),
  testVerify: () =>
    serverClient
      .post<{ ok: boolean; status: number; message: string }>('/api/messenger/test-verify')
      .then((r) => r.data),
  syncMessages: () =>
    serverClient
      .post<{
        ok: boolean;
        pageId: string;
        pageName: string;
        subscribed: boolean;
        subscribeError?: string;
        syncedConversations: number;
        importedMessages: number;
        error?: string;
        state: MessengerServerState;
      }>('/api/messenger/sync', {}, { timeout: 25000 })
      .then((r) => r.data),
  clearEvents: () => serverClient.delete<{ ok: boolean }>('/api/messenger/events').then((r) => r.data),
  replyConversation: (
    conversationId: string,
    payload: {
      content: string;
      senderName: string;
      senderAvatar?: string;
      isInternalNote?: boolean;
    }
  ) =>
    serverClient
      .post<{
        conversation: Conversation;
        metaDelivered: boolean;
        metaMessageId?: string;
        warning?: string;
      }>(`/api/messenger/conversations/${conversationId}/reply`, payload)
      .then((r) => r.data),
  updateConversationMeta: (
    conversationId: string,
    payload: {
      status?: ConversationStatus;
      priority?: Conversation['priority'];
      important?: boolean;
      isSpam?: boolean;
      assignedAgentId?: string | null;
      assignedTeam?: string;
      tags?: string[];
    }
  ) =>
    serverClient
      .patch<Conversation>(`/api/messenger/conversations/${conversationId}`, payload)
      .then((r) => r.data),
};

export const ngrokApi = {
  getStatus: (): Promise<NgrokStatus> =>
    httpClient.get<NgrokStatus>('/ngrok/status').then((r) => r.data),
  start: (payload?: { authtoken?: string; domain?: string }): Promise<NgrokStatus> =>
    httpClient
      .post<NgrokStatus>('/ngrok/start', payload ?? {}, { timeout: 25000 })
      .then((r) => r.data),
  stop: (): Promise<NgrokStatus> =>
    httpClient.post<NgrokStatus>('/ngrok/stop', {}).then((r) => r.data),
};

async function fetchMessengerStateSafe(): Promise<MessengerServerState | null> {
  try {
    return await messengerApi.getState();
  } catch {
    return null;
  }
}

export const telegramApi = {
  getState: (): Promise<TelegramServerState> =>
    serverClient.get<TelegramServerState>('/api/telegram/state').then((r) => r.data),
  saveConfig: (payload: {
    botUsername?: string;
    autoAssignTeam?: string;
    botToken?: string;
    webhookSecret?: string;
    clearBotToken?: boolean;
    disconnected?: boolean;
  }) => serverClient.put<TelegramServerState>('/api/telegram/config', payload).then((r) => r.data),
  testBot: () =>
    serverClient.post<{ ok: boolean; message: string }>('/api/telegram/test-bot').then((r) => r.data),
  syncMessages: () =>
    serverClient
      .post<{
        ok: boolean;
        botUsername: string;
        botDisplayName: string;
        botId: string;
        mode: 'polling' | 'webhook';
        webhookUrl: string;
        importedMessages: number;
        error?: string;
        state: TelegramServerState;
      }>('/api/telegram/sync', {}, { timeout: 25000 })
      .then((r) => r.data),
  setWebhook: (publicUrl?: string) =>
    serverClient
      .post<{ ok: boolean; webhookUrl?: string; message: string }>('/api/telegram/set-webhook', {
        publicUrl,
      })
      .then((r) => r.data),
  enablePolling: () =>
    serverClient
      .post<{ ok: boolean; importedMessages: number; message?: string }>(
        '/api/telegram/enable-polling'
      )
      .then((r) => r.data),
  clearEvents: () => serverClient.delete<{ ok: boolean }>('/api/telegram/events').then((r) => r.data),
  replyConversation: (
    conversationId: string,
    payload: {
      content: string;
      senderName: string;
      senderAvatar?: string;
      isInternalNote?: boolean;
    }
  ) =>
    serverClient
      .post<{
        conversation: Conversation;
        telegramDelivered: boolean;
        telegramMessageId?: string;
        warning?: string;
      }>(`/api/telegram/conversations/${conversationId}/reply`, payload)
      .then((r) => r.data),
  updateConversationMeta: (
    conversationId: string,
    payload: {
      status?: ConversationStatus;
      priority?: Conversation['priority'];
      important?: boolean;
      isSpam?: boolean;
      assignedAgentId?: string | null;
      assignedTeam?: string;
      tags?: string[];
    }
  ) =>
    serverClient
      .patch<Conversation>(`/api/telegram/conversations/${conversationId}`, payload)
      .then((r) => r.data),
};

async function fetchTelegramStateSafe(): Promise<TelegramServerState | null> {
  try {
    return await telegramApi.getState();
  } catch {
    return null;
  }
}

export interface CreateChannelPayload {
  type: ChannelType;
  name: string;
  handle: string;
  autoAssignTeam: string;
  oauthConnectedAs?: string;
  platformIdLabel?: string;
  platformIdValue?: string;
  businessAccountId?: string;
  metaAppId?: string;
  verifyTokenHint?: string;
  oauthScopes?: string[];
  webhookEvents?: string[];
  metaSuiteLinked?: boolean;
}

export interface UpdateChannelPayload {
  id: string;
  status?: ChannelAccount['status'];
  handle?: string;
  name?: string;
  autoAssignTeam?: string;
  platformIdValue?: string;
  businessAccountId?: string;
  metaAppId?: string;
  verifyTokenHint?: string;
  webhookUrl?: string;
  oauthConnectedAs?: string;
  webhookHealthy?: boolean;
  metaSuiteLinked?: boolean;
}

export interface ConnectMetaSuitePayload {
  metaAppId: string;
  businessPortfolioId: string;
  verifyTokenHint: string;
  autoAssignTeam: string;
  pageAccessToken?: string;
  enableFacebook: boolean;
  facebookPageId?: string;
  facebookPageName?: string;
  enableInstagram: boolean;
  instagramAccountId?: string;
  instagramHandle?: string;
  enableWhatsapp: boolean;
  whatsappPhoneId?: string;
  whatsappDisplayPhone?: string;
}

export const channelApi = {
  list: async () => {
    const [base, ms, tg] = await Promise.all([
      httpClient.get<ChannelAccount[]>('/channels').then((r) => r.data),
      fetchMessengerStateSafe(),
      fetchTelegramStateSafe(),
    ]);
    const rest = base.filter((c) => c.type !== 'facebook' && c.type !== 'telegram');
    const live: ChannelAccount[] = [];
    if (ms?.channel) live.push(ms.channel);
    if (tg?.channel) live.push(tg.channel);
    return [...live, ...rest];
  },
  create: async (payload: CreateChannelPayload) => {
    if (payload.type === 'facebook') {
      const ms = await messengerApi.saveConfig({
        pageId: payload.platformIdValue || '',
        pageName: payload.handle || payload.name,
        metaAppId: payload.metaAppId,
        autoAssignTeam: payload.autoAssignTeam,
        disconnected: false,
      });
      if (ms.channel) return ms.channel;
    }
    if (payload.type === 'telegram') {
      const tg = await telegramApi.saveConfig({
        botUsername: payload.platformIdValue || payload.handle || '',
        autoAssignTeam: payload.autoAssignTeam,
        disconnected: false,
      });
      if (tg.channel) return tg.channel;
    }
    return httpClient.post<ChannelAccount>('/channels', payload).then((r) => r.data);
  },
  update: async (payload: UpdateChannelPayload) => {
    if (payload.id === 'ch_fb_live') {
      const ms = await messengerApi.saveConfig({
        pageId: payload.platformIdValue,
        pageName: payload.handle,
        autoAssignTeam: payload.autoAssignTeam,
        disconnected:
          payload.status === 'disconnected'
            ? true
            : payload.status === 'connected'
            ? false
            : undefined,
      });
      if (ms.channel) return ms.channel;
    }
    if (payload.id === 'ch_tg_live') {
      const tg = await telegramApi.saveConfig({
        botUsername: payload.platformIdValue || payload.handle,
        autoAssignTeam: payload.autoAssignTeam,
        disconnected:
          payload.status === 'disconnected'
            ? true
            : payload.status === 'connected'
            ? false
            : undefined,
      });
      if (tg.channel) return tg.channel;
    }
    return httpClient.patch<ChannelAccount>(`/channels/${payload.id}`, payload).then((r) => r.data);
  },
  verifyWebhook: async (id: string) => {
    if (id === 'ch_fb_live') {
      const res = await messengerApi.testVerify();
      const ms = await messengerApi.getState();
      if (!ms.channel) {
        throw new ApiError('Configure your Messenger Webhook settings first.', 400);
      }
      return {
        ok: res.ok,
        channel: ms.channel,
        message: res.message,
      };
    }
    if (id === 'ch_tg_live') {
      const res = await telegramApi.testBot();
      const tg = await telegramApi.getState();
      if (!tg.channel) {
        throw new ApiError('Configure your Telegram Bot token first.', 400);
      }
      return {
        ok: res.ok,
        channel: tg.channel,
        message: res.message,
      };
    }
    return httpClient
      .post<{ ok: boolean; channel: ChannelAccount; message: string }>(
        `/channels/${id}/verify-webhook`
      )
      .then((r) => r.data);
  },
  connectMetaSuite: async (payload: ConnectMetaSuitePayload) => {
    const results: ChannelAccount[] = [];
    if (payload.enableFacebook) {
      const ms = await messengerApi.saveConfig({
        pageId: payload.facebookPageId || '',
        pageName: payload.facebookPageName || '',
        metaAppId: payload.metaAppId,
        autoAssignTeam: payload.autoAssignTeam,
        pageAccessToken: payload.pageAccessToken,
        disconnected: false,
      });
      if (ms.channel) results.push(ms.channel);
    }
    const others = await httpClient
      .post<ChannelAccount[]>('/channels/meta-suite', { ...payload, enableFacebook: false })
      .then((r) => r.data);
    return [...results, ...others];
  },
};

export const inboxApi = {
  listConversations: async () => {
    const base = await httpClient.get<Conversation[]>('/inbox/conversations').then((r) => r.data);
    const ms = await fetchMessengerStateSafe();
    const liveFb = ms?.conversations ?? [];
    const merged = [...liveFb, ...base.filter((c) => c.channel !== 'facebook')];
    return merged.sort(
      (a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
    );
  },
  sendMessage: async (payload: {
    conversationId: string;
    content: string;
    senderName: string;
    senderAvatar?: string;
    isInternalNote?: boolean;
    attachment?: Message['attachment'];
  }): Promise<
    Conversation & { metaWarning?: string; metaDelivered?: boolean; telegramDelivered?: boolean }
  > => {
    if (payload.conversationId.startsWith('conv_fb_')) {
      const res = await messengerApi.replyConversation(payload.conversationId, {
        content: payload.content,
        senderName: payload.senderName,
        senderAvatar: payload.senderAvatar,
        isInternalNote: payload.isInternalNote,
      });
      return {
        ...res.conversation,
        metaWarning: res.warning,
        metaDelivered: res.metaDelivered,
      };
    }
    if (payload.conversationId.startsWith('conv_tg_')) {
      const res = await telegramApi.replyConversation(payload.conversationId, {
        content: payload.content,
        senderName: payload.senderName,
        senderAvatar: payload.senderAvatar,
        isInternalNote: payload.isInternalNote,
      });
      return {
        ...res.conversation,
        metaWarning: res.warning,
        telegramDelivered: res.telegramDelivered,
      };
    }
    return httpClient
      .post<Conversation>(`/inbox/conversations/${payload.conversationId}/messages`, payload)
      .then((r) => r.data);
  },
  updateMeta: (payload: {
    conversationId: string;
    status?: ConversationStatus;
    priority?: Conversation['priority'];
    important?: boolean;
    isSpam?: boolean;
    assignedAgentId?: string | null;
    assignedTeam?: string;
    tags?: string[];
  }) => {
    if (payload.conversationId.startsWith('conv_fb_')) {
      const { conversationId, ...rest } = payload;
      return messengerApi.updateConversationMeta(conversationId, rest);
    }
    if (payload.conversationId.startsWith('conv_tg_')) {
      const { conversationId, ...rest } = payload;
      return telegramApi.updateConversationMeta(conversationId, rest);
    }
    return httpClient
      .patch<Conversation>(`/inbox/conversations/${payload.conversationId}`, payload)
      .then((r) => r.data);
  },
};

export const contactApi = {
  list: async () => {
    const base = await httpClient.get<Contact[]>('/contacts').then((r) => r.data);
    const ms = await fetchMessengerStateSafe();
    const liveContacts = ms?.contacts ?? [];
    const map = new Map<string, Contact>();
    for (const c of [...liveContacts, ...base]) {
      if (!map.has(c.id)) map.set(c.id, c);
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime()
    );
  },
  create: (payload: {
    name: string;
    email: string;
    phone: string;
    company?: string;
    location: string;
    lifecycleStage: Contact['lifecycleStage'];
    channel: ChannelType;
    handle: string;
  }) => httpClient.post<Contact>('/contacts', payload).then((r) => r.data),
  updateProfile: (payload: {
    contactId: string;
    name?: string;
    email?: string;
    phone?: string;
    company?: string;
    location?: string;
    lifecycleStage?: Contact['lifecycleStage'];
    customFields?: ContactCustomField[];
    identities?: ContactIdentity[];
  }) => httpClient.patch<Contact>(`/contacts/${payload.contactId}`, payload).then((r) => r.data),
  addNote: (payload: { contactId: string; authorName: string; content: string }) =>
    httpClient
      .post<Contact>(`/contacts/${payload.contactId}/notes`, payload)
      .then((r) => r.data),
  updateTags: (payload: { contactId: string; tags: string[] }) =>
    httpClient
      .put<Contact>(`/contacts/${payload.contactId}/tags`, { tags: payload.tags })
      .then((r) => r.data),
};

export const teamApi = {
  listAgents: () => httpClient.get<Agent[]>('/agents').then((r) => r.data),
  inviteAgent: (payload: { name: string; email: string; role: Agent['role']; team: string }) =>
    httpClient.post<Agent>('/agents/invite', payload).then((r) => r.data),
  updateAvailability: (payload: { agentId: string; availability: Agent['availability'] }) =>
    httpClient
      .patch<Agent>(`/agents/${payload.agentId}/availability`, payload)
      .then((r) => r.data),
  updateAgentDetails: (payload: {
    agentId: string;
    role?: Agent['role'];
    team?: string;
    maxChats?: number;
    autoAssignEnabled?: boolean;
    permissions?: string[];
  }) => httpClient.patch<Agent>(`/agents/${payload.agentId}`, payload).then((r) => r.data),
  listTeams: () => httpClient.get<Team[]>('/teams').then((r) => r.data),
  createTeam: (payload: Omit<Team, 'id'>) =>
    httpClient.post<Team>('/teams', payload).then((r) => r.data),
  updateTeam: (team: Team) =>
    httpClient.put<Team>(`/teams/${team.id}`, team).then((r) => r.data),
};

export const aiApi = {
  getBundle: () =>
    httpClient
      .get<{ settings: AiSettings; knowledge: AiKnowledgeItem[]; usage: AiUsageMetrics }>(
        '/ai/overview'
      )
      .then((r) => r.data),
  updateSettings: (settings: AiSettings) =>
    httpClient.put<AiSettings>('/ai/settings', settings).then((r) => r.data),
  toggleAutoReply: (payload: { enabled: boolean; activeConversationId?: string }) =>
    httpClient
      .post<{
        settings: AiSettings;
        replied: boolean;
        conversation?: Conversation;
        message?: Message;
        delivered?: boolean;
        warning?: string;
      }>('/ai/auto-reply', payload, { timeout: 65000 })
      .then((r) => r.data),
  addKnowledge: (item: Omit<AiKnowledgeItem, 'id' | 'updatedAt'>) =>
    httpClient.post<AiKnowledgeItem>('/ai/knowledge', item).then((r) => r.data),
  deleteKnowledge: (id: string) =>
    httpClient.delete(`/ai/knowledge/${id}`).then(() => undefined),
  replyConversation: (payload: { conversationId: string; targetMessageId?: string }) =>
    httpClient
      .post<{
        conversation: Conversation;
        message?: Message;
        delivered?: boolean;
        warning?: string;
      }>(
        `/ai/conversations/${payload.conversationId}/reply`,
        { targetMessageId: payload.targetMessageId },
        { timeout: 65000 }
      )
      .then((r) => r.data),
  suggestReplies: (conversationId: string) =>
    httpClient
      .post<{ suggestions: string[] }>(
        `/ai/conversations/${conversationId}/suggestions`,
        {},
        { timeout: 65000 }
      )
      .then((r) => r.data),
  runSandbox: (payload: {
    conversationId: string;
    task: 'summary' | 'reply' | 'translate' | 'sentiment' | 'intent';
  }) =>
    httpClient
      .post<{ output: string }>('/ai/sandbox', payload, { timeout: 65000 })
      .then((r) => r.data),
  getBrain: (contactId?: string) =>
    httpClient
      .get<{ entries: AiBrainEntry[]; userProfiles: AiUserProfile[] }>('/ai/brain', {
        params: contactId ? { contactId } : undefined,
      })
      .then((r) => r.data),
  createBrainEntry: (payload: {
    scope: 'global' | 'user';
    contactId?: string;
    contactName?: string;
    kind: AiBrainEntryKind;
    title: string;
    content: string;
    language?: string;
    active?: boolean;
  }) => httpClient.post<AiBrainEntry>('/ai/brain/entries', payload).then((r) => r.data),
  updateBrainEntry: (payload: {
    id: string;
    scope?: 'global' | 'user';
    contactId?: string;
    contactName?: string;
    kind?: AiBrainEntryKind;
    title?: string;
    content?: string;
    language?: string;
    active?: boolean;
  }) => {
    const { id, ...patch } = payload;
    return httpClient.patch<AiBrainEntry>(`/ai/brain/entries/${id}`, patch).then((r) => r.data);
  },
  deleteBrainEntry: (id: string) =>
    httpClient.delete(`/ai/brain/entries/${id}`).then(() => undefined),
  upsertBrainUser: (payload: {
    contactId: string;
    collectedName?: string;
    collectedPhone?: string;
    collectedEmail?: string;
    summaryNotes?: string;
    channel?: AiUserProfile['channel'];
    conversationId?: string;
  }) => {
    const { contactId, ...body } = payload;
    return httpClient
      .put<AiUserProfile>(`/ai/brain/users/${encodeURIComponent(contactId)}`, body)
      .then((r) => r.data);
  },
  deleteBrainUser: (contactId: string) =>
    httpClient
      .delete(`/ai/brain/users/${encodeURIComponent(contactId)}`)
      .then(() => undefined),
  getProviders: () =>
    httpClient
      .get<{
        providers: AiProviderConfigPublic[];
        presets: AiProviderPreset[];
        serverDefaultGeminiConfigured: boolean;
      }>('/ai/providers')
      .then((r) => r.data),
  createProvider: (payload: {
    label: string;
    provider: AiProviderKind;
    model: string;
    baseUrl?: string;
    apiKey?: string;
    enabled: boolean;
    priority: number;
    isFreeTier: boolean;
  }) => httpClient.post<AiProviderConfigPublic>('/ai/providers', payload).then((r) => r.data),
  updateProvider: (payload: {
    id: string;
    label?: string;
    provider?: AiProviderKind;
    model?: string;
    baseUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
    enabled?: boolean;
    priority?: number;
    isFreeTier?: boolean;
  }) => {
    const { id, ...patch } = payload;
    return httpClient
      .patch<AiProviderConfigPublic>(`/ai/providers/${encodeURIComponent(id)}`, patch)
      .then((r) => r.data);
  },
  deleteProvider: (id: string) =>
    httpClient.delete(`/ai/providers/${encodeURIComponent(id)}`).then(() => undefined),
  testProvider: (id: string) =>
    httpClient
      .post<{
        ok: boolean;
        latencyMs: number;
        model: string;
        provider: AiProviderKind;
        message: string;
        error?: string;
        providerConfig: AiProviderConfigPublic | null;
      }>(`/ai/providers/${encodeURIComponent(id)}/test`, {}, { timeout: 35000 })
      .then((r) => r.data),
};

export const billingApi = {
  getBundle: (): Promise<{
    invoices: BillingInvoice[];
    payments: PaymentTransaction[];
    subscription: SubscriptionState;
    auditLogs: AuditLogEntry[];
  }> => httpClient.get('/billing/overview').then((r) => r.data),
  checkout: (payload: {
    planId: SubscriptionState['planId'];
    cadence: SubscriptionState['cadence'];
    paymentMethod: 'bkash' | 'nagad' | 'rocket' | 'card' | 'bank';
    senderNumber?: string;
    transactionId?: string;
    cardBrand?: string;
    cardLast4?: string;
    cardExpiry?: string;
    billingEmail?: string;
  }) =>
    httpClient
      .post<{
        subscription: SubscriptionState;
        invoice: BillingInvoice;
        payment: PaymentTransaction;
      }>('/billing/checkout', payload)
      .then((r) => r.data),
  updateSubscription: (patch: Partial<SubscriptionState>) =>
    httpClient.patch<SubscriptionState>('/billing/subscription', patch).then((r) => r.data),
  updatePaymentMethod: (payload: { cardBrand: string; cardLast4: string; cardExpiry: string }) =>
    httpClient.put<SubscriptionState>('/billing/payment-method', payload).then((r) => r.data),
  createInvoice: (payload: {
    planId?: SubscriptionState['planId'];
    cadence?: SubscriptionState['cadence'];
    description: string;
    amount: number;
    tax?: number;
    status: 'Paid' | 'Pending';
    paymentMethod: 'bkash' | 'nagad' | 'rocket' | 'card' | 'bank';
    senderNumber?: string;
    transactionId?: string;
    billingEmail?: string;
  }) =>
    httpClient
      .post<{ invoice: BillingInvoice; payment: PaymentTransaction | null }>(
        '/billing/invoices',
        payload
      )
      .then((r) => r.data),
  markInvoicePaid: (payload: {
    id: string;
    paymentMethod?: string;
    transactionRef?: string;
  }) =>
    httpClient
      .patch<{ invoice: BillingInvoice; payment: PaymentTransaction }>(
        `/billing/invoices/${encodeURIComponent(payload.id)}/mark-paid`,
        {
          paymentMethod: payload.paymentMethod,
          transactionRef: payload.transactionRef,
        }
      )
      .then((r) => r.data),
  downloadInvoice: async (invoiceId: string): Promise<Blob> => {
    const resp = await httpClient.get(
      `/billing/invoices/${encodeURIComponent(invoiceId)}/download`,
      { responseType: 'blob' }
    );
    return resp.data as Blob;
  },
};

export const settingsApi = {
  getBundle: (): Promise<{
    apiKeys: ApiKeyRecord[];
    webhookConfig: WebhookEndpointConfig;
  }> => httpClient.get('/settings/developer').then((r) => r.data),
  createApiKey: (payload: { name: string; scopes: string[] }) =>
    httpClient.post<ApiKeyRecord>('/settings/api-keys', payload).then((r) => r.data),
  revokeApiKey: (id: string) =>
    httpClient.delete(`/settings/api-keys/${id}`).then(() => undefined),
  updateWebhookConfig: (config: WebhookEndpointConfig) =>
    httpClient.put<WebhookEndpointConfig>('/settings/webhooks', config).then((r) => r.data),
  getWidget: () =>
    httpClient.get<ChatWidgetConfig>('/settings/widget').then((r) => r.data),
  updateWidget: (config: ChatWidgetConfig) =>
    httpClient.put<ChatWidgetConfig>('/settings/widget', config).then((r) => r.data),
  getSmtp: () =>
    httpClient.get<SmtpPublicConfig>('/settings/smtp').then((r) => r.data),
  updateSmtp: (payload: SmtpConfigUpdatePayload) =>
    httpClient.put<SmtpPublicConfig>('/settings/smtp', payload).then((r) => r.data),
  testSmtp: (payload: {
    to: string;
    host?: string;
    port?: number;
    secure?: boolean;
    user?: string;
    password?: string;
    fromName?: string;
    fromEmail?: string;
  }) =>
    httpClient
      .post<{ ok: boolean; message: string; config: SmtpPublicConfig }>('/settings/smtp/test', payload, {
        timeout: 25000,
      })
      .then((r) => r.data),
  listSessions: () => httpClient.get<ActiveSession[]>('/auth/sessions').then((r) => r.data),
  revokeSession: (sessionId: string) =>
    httpClient.delete<ActiveSession[]>(`/auth/sessions/${sessionId}`).then((r) => r.data),
};

export const ecommerceApi = {
  getOverview: (): Promise<{
    config: EcommercePublicConfig;
    products: EcommerceProduct[];
    orders: EcommerceOrder[];
    payments: EcommercePaymentRecord[];
  }> => httpClient.get('/ecommerce/overview').then((r) => r.data),
  searchProducts: (q: string): Promise<{
    matches: Array<EcommerceProduct & { score: number }>;
    catalogSample: EcommerceProduct[];
    tokens: string[];
    totalActive: number;
  }> => httpClient.get('/ecommerce/search', { params: { q } }).then((r) => r.data),
  updateConfig: (payload: {
    enabled?: boolean;
    storeName?: string;
    storeUrl?: string;
    platform?: EcommercePlatform;
    apiBaseUrl?: string;
    apiKey?: string;
    apiSecret?: string;
    clearApiKey?: boolean;
    clearApiSecret?: boolean;
    currency?: string;
    deliveryChargeInside?: number;
    deliveryChargeOutside?: number;
    cashOnDelivery?: boolean;
    autoConfirmOrders?: boolean;
    autoReduceStock?: boolean;
    advancePaymentNumber?: string;
    paymentApiUrl?: string;
    paymentApiKey?: string;
    clearPaymentApiKey?: boolean;
  }) => httpClient.put<EcommercePublicConfig>('/ecommerce/config', payload).then((r) => r.data),
  syncProducts: () =>
    httpClient
      .post<{
        ok: boolean;
        fetched: number;
        created: number;
        updated: number;
        config: EcommercePublicConfig;
      }>('/ecommerce/sync')
      .then((r) => r.data),
  createProduct: (payload: Omit<EcommerceProduct, 'id' | 'updatedAt' | 'source' | 'externalId'>) =>
    httpClient.post<EcommerceProduct>('/ecommerce/products', payload).then((r) => r.data),
  updateProduct: (
    payload: { id: string } & Partial<Omit<EcommerceProduct, 'id' | 'updatedAt' | 'source'>>
  ) => {
    const { id, ...patch } = payload;
    return httpClient.patch<EcommerceProduct>(`/ecommerce/products/${id}`, patch).then((r) => r.data);
  },
  deleteProduct: (id: string) =>
    httpClient.delete(`/ecommerce/products/${id}`).then(() => undefined),
  importProducts: (
    products: Array<Omit<EcommerceProduct, 'id' | 'updatedAt' | 'source' | 'externalId'>>
  ) =>
    httpClient
      .post<{ ok: boolean; total: number; created: number; updated: number }>(
        '/ecommerce/products/import',
        { products }
      )
      .then((r) => r.data),

  createOrder: (payload: {
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    deliveryAddress: string;
    city?: string;
    paymentMethod?: EcommercePaymentMethod;
    paymentStatus?: EcommerceOrderPaymentStatus;
    paymentReference?: string;
    note?: string;
    items: Array<{ productId: string; quantity: number; variant?: string }>;
  }) => httpClient.post<EcommerceOrder>('/ecommerce/orders', payload).then((r) => r.data),
  updateOrderStatus: (payload: { id: string; status: EcommerceOrderStatus }) =>
    httpClient
      .patch<EcommerceOrder>(`/ecommerce/orders/${payload.id}/status`, { status: payload.status })
      .then((r) => r.data),
  updateOrderPaymentStatus: (payload: {
    id: string;
    paymentStatus: EcommerceOrderPaymentStatus;
    reference?: string;
  }) =>
    httpClient
      .patch<EcommerceOrder>(`/ecommerce/orders/${payload.id}/payment-status`, {
        paymentStatus: payload.paymentStatus,
        reference: payload.reference,
      })
      .then((r) => r.data),
  updateOrderCancelRequest: (payload: { id: string; requested: boolean }) =>
    httpClient
      .patch<EcommerceOrder>(`/ecommerce/orders/${payload.id}/cancel-request`, {
        requested: payload.requested,
      })
      .then((r) => r.data),
  deleteOrder: (id: string) =>
    httpClient.delete(`/ecommerce/orders/${id}`).then(() => undefined),
  searchPayments: (q: string): Promise<{
    query: string;
    total: number;
    matches: EcommercePaymentRecord[];
  }> => httpClient.get('/ecommerce/payments/search', { params: { q } }).then((r) => r.data),
  createPayment: (payload: {
    paymentId: string;
    orderNumber?: string;
    customerName: string;
    customerPhone: string;
    amount: number;
    currency?: string;
    method?: EcommercePaymentMethod;
    status?: EcommercePaymentRecordStatus;
    reference?: string;
    note?: string;
    paidAt?: string;
  }) => httpClient.post<EcommercePaymentRecord>('/ecommerce/payments', payload).then((r) => r.data),

  createPaymentApi: (payload: {
    provider: EcommercePaymentProvider;
    label: string;
    apiUrl: string;
    apiKey?: string;
    apiSecret?: string;
    enabled?: boolean;
  }) =>
    httpClient
      .post<{ config: EcommercePublicConfig; apiId: string }>('/ecommerce/payments/apis', payload)
      .then((r) => r.data),
  updatePaymentApi: (payload: {
    id: string;
    provider?: EcommercePaymentProvider;
    label?: string;
    apiUrl?: string;
    apiKey?: string;
    apiSecret?: string;
    clearApiKey?: boolean;
    clearApiSecret?: boolean;
    enabled?: boolean;
  }) => {
    const { id, ...body } = payload;
    return httpClient
      .put<{ config: EcommercePublicConfig }>(`/ecommerce/payments/apis/${encodeURIComponent(id)}`, body)
      .then((r) => r.data);
  },
  deletePaymentApi: (id: string) =>
    httpClient
      .delete<{ config: EcommercePublicConfig }>(`/ecommerce/payments/apis/${encodeURIComponent(id)}`)
      .then((r) => r.data),
  syncPayments: (params?: string | { apiId?: string; tranId?: string }) => {
    const body =
      typeof params === 'string'
        ? params
          ? { apiId: params }
          : {}
        : params
        ? {
            ...(params.apiId ? { apiId: params.apiId } : {}),
            ...(params.tranId ? { tranId: params.tranId } : {}),
          }
        : {};
    return httpClient
      .post<{
        ok: boolean;
        fetched: number;
        created: number;
        updated: number;
        verifiedConnection?: boolean;
        message?: string;
        results?: Array<{
          id: string;
          label: string;
          provider: string;
          ok: boolean;
          fetched: number;
          created: number;
          updated: number;
          message: string;
        }>;
        config: EcommercePublicConfig;
      }>('/ecommerce/payments/sync', body)
      .then((r) => r.data);
  },
  deletePayment: (id: string) =>
    httpClient.delete(`/ecommerce/payments/${id}`).then(() => undefined),
};
