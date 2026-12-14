import axios, { AxiosError } from 'axios';
import {
  INITIAL_ACTIVE_SESSIONS,
  INITIAL_AGENTS,
  INITIAL_AI_SETTINGS,
  INITIAL_AI_USAGE,
  INITIAL_API_KEYS,
  INITIAL_AUDIT_LOGS,
  INITIAL_CHANNELS,
  INITIAL_CONTACTS,
  INITIAL_CONVERSATIONS,
  INITIAL_DASHBOARD_METRICS,
  INITIAL_INVOICES,
  INITIAL_KNOWLEDGE_BASE,
  INITIAL_PAYMENT_HISTORY,
  INITIAL_SUBSCRIPTION,
  INITIAL_TEAMS,
  INITIAL_WEBHOOK_CONFIG,
  INITIAL_WORKFLOWS,
  INITIAL_WORKFLOW_EXECUTIONS,
  INITIAL_WORKSPACES,
} from '@/data/mockData';
import { useAppStore } from '@/store/useAppStore';
import {
  ActiveSession,
  Agent,
  AiKnowledgeItem,
  AiSettings,
  AiUsageMetrics,
  ApiKeyRecord,
  AuditLogEntry,
  AutomationExecution,
  AutomationWorkflow,
  BillingInvoice,
  ChannelAccount,
  ChannelType,
  Contact,
  ContactCustomField,
  ContactIdentity,
  Conversation,
  ConversationStatus,
  DashboardMetrics,
  Message,
  MessengerServerState,
  PaymentTransaction,
  SubscriptionState,
  Team,
  WebhookEndpointConfig,
  Workspace,
} from '@/types';

/**
 * Phase 17 — Backend API Integration Layer
 * Uses mock services in standalone frontend mode (VITE_USE_MOCK_API !== "false").
 * Set VITE_USE_MOCK_API="false" alongside VITE_API_BASE_URL & VITE_SERVER_ORIGIN
 * to connect to the separate Node.js + MongoDB backend (/backend).
 */
export const USE_MOCK_API = import.meta.env.VITE_USE_MOCK_API !== 'false';
export const SERVER_ORIGIN = import.meta.env.VITE_SERVER_ORIGIN || '';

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

export const httpClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1',
  timeout: 12000,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
});

const serverClient = axios.create({
  baseURL: SERVER_ORIGIN,
  timeout: 12000,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
});

httpClient.interceptors.request.use((config) => {
  const { authToken, activeWorkspaceId } = useAppStore.getState();
  if (authToken) {
    config.headers.Authorization = `Bearer ${authToken}`;
  }
  if (activeWorkspaceId) {
    config.headers['X-Workspace-Id'] = activeWorkspaceId;
  }
  return config;
});

serverClient.interceptors.request.use((config) => {
  const { authToken, activeWorkspaceId } = useAppStore.getState();
  if (authToken) {
    config.headers.Authorization = `Bearer ${authToken}`;
  }
  if (activeWorkspaceId) {
    config.headers['X-Workspace-Id'] = activeWorkspaceId;
  }
  return config;
});

httpClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ message?: string; code?: string }>) => {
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
  (response) => response,
  (error: AxiosError<{ message?: string; code?: string }>) => {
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

const delay = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));

const db = {
  workspaces: structuredClone(INITIAL_WORKSPACES) as Workspace[],
  agents: structuredClone(INITIAL_AGENTS) as Agent[],
  teams: structuredClone(INITIAL_TEAMS) as Team[],
  channels: structuredClone(INITIAL_CHANNELS) as ChannelAccount[],
  contacts: structuredClone(INITIAL_CONTACTS) as Contact[],
  conversations: structuredClone(INITIAL_CONVERSATIONS) as Conversation[],
  workflows: structuredClone(INITIAL_WORKFLOWS) as AutomationWorkflow[],
  executions: structuredClone(INITIAL_WORKFLOW_EXECUTIONS) as AutomationExecution[],
  knowledgeBase: structuredClone(INITIAL_KNOWLEDGE_BASE) as AiKnowledgeItem[],
  aiSettings: structuredClone(INITIAL_AI_SETTINGS) as AiSettings,
  aiUsage: structuredClone(INITIAL_AI_USAGE) as AiUsageMetrics,
  invoices: structuredClone(INITIAL_INVOICES) as BillingInvoice[],
  payments: structuredClone(INITIAL_PAYMENT_HISTORY) as PaymentTransaction[],
  subscription: structuredClone(INITIAL_SUBSCRIPTION) as SubscriptionState,
  apiKeys: structuredClone(INITIAL_API_KEYS) as ApiKeyRecord[],
  webhookConfig: structuredClone(INITIAL_WEBHOOK_CONFIG) as WebhookEndpointConfig,
  auditLogs: structuredClone(INITIAL_AUDIT_LOGS) as AuditLogEntry[],
  sessions: structuredClone(INITIAL_ACTIVE_SESSIONS) as ActiveSession[],
  dashboard: structuredClone(INITIAL_DASHBOARD_METRICS) as DashboardMetrics,
};

export const mockApi = {
  async login(payload: { email: string; password: string }): Promise<{
    token: string;
    requiresTwoFactor: boolean;
    user: { name: string; email: string };
  }> {
    await delay(220);
    if (!payload.email || payload.password.length < 6) {
      throw new ApiError('Invalid email or password credentials.', 401, 'AUTH_INVALID');
    }
    return {
      token: 'session_token_demo',
      requiresTwoFactor: false,
      user: { name: 'Sarah Lin', email: payload.email },
    };
  },

  async register(payload: {
    fullName: string;
    email: string;
    company: string;
  }): Promise<{
    message: string;
    token: string;
    user: { id: string; name: string; email: string; workspaceId: string };
  }> {
    await delay(220);
    return {
      message: `Workspace created for ${payload.company}`,
      token: 'session_token_demo',
      user: {
        id: 'usr_demo',
        name: payload.fullName,
        email: payload.email,
        workspaceId: 'ws_acme',
      },
    };
  },

  async verifyTwoFactor(code: string): Promise<{ token: string }> {
    await delay(180);
    if (code === '000000') {
      throw new ApiError('Invalid authenticator code.', 400, 'INVALID_OTP');
    }
    return { token: 'session_token_2fa' };
  },

  async getDashboard(): Promise<DashboardMetrics> {
    await delay(110);
    return structuredClone(db.dashboard);
  },

  async getWorkspaces(): Promise<Workspace[]> {
    await delay(80);
    return structuredClone(db.workspaces);
  },

  async createWorkspace(payload: Omit<Workspace, 'id' | 'memberCount'>): Promise<Workspace> {
    await delay(160);
    const created: Workspace = {
      ...payload,
      id: `ws_${Date.now()}`,
      memberCount: 1,
    };
    db.workspaces.push(created);
    return structuredClone(created);
  },

  async getConversations(): Promise<Conversation[]> {
    await delay(100);
    return structuredClone(db.conversations);
  },

  async sendMessage(payload: {
    conversationId: string;
    content: string;
    senderName: string;
    senderAvatar?: string;
    isInternalNote?: boolean;
    attachment?: Message['attachment'];
  }): Promise<Conversation> {
    await delay(100);
    const conv = db.conversations.find((c) => c.id === payload.conversationId);
    if (!conv) throw new ApiError('Conversation not found', 404);

    const msg: Message = {
      id: `m_${Date.now()}`,
      conversationId: conv.id,
      senderType: 'agent',
      senderName: payload.senderName,
      senderAvatar: payload.senderAvatar,
      content: payload.content,
      isInternalNote: payload.isInternalNote,
      deliveryStatus: payload.isInternalNote ? undefined : 'delivered',
      attachment: payload.attachment,
      channel: conv.channel,
      createdAt: new Date().toISOString(),
    };

    conv.messages.push(msg);
    if (!payload.isInternalNote) {
      conv.lastMessagePreview = payload.content || payload.attachment?.name || '';
      conv.lastMessageAt = msg.createdAt;
    }
    conv.unreadCount = 0;

    return structuredClone(conv);
  },

  async simulateIncomingCustomerReply(conversationId: string): Promise<Conversation> {
    await delay(200);
    const conv = db.conversations.find((c) => c.id === conversationId);
    if (!conv) throw new ApiError('Conversation not found', 404);
    const contact = db.contacts.find((ct) => ct.id === conv.contactId);

    const cannedFollowups = [
      'Thank you! Could you also send the tracking link when it updates?',
      'Got it — appreciate the fast response.',
      'Perfect, let me verify that on our side right now.',
    ];
    const replyText = cannedFollowups[conv.messages.length % cannedFollowups.length];

    const msg: Message = {
      id: `m_${Date.now()}`,
      conversationId: conv.id,
      senderType: 'customer',
      senderName: contact?.name ?? 'Customer',
      senderAvatar: contact?.avatarUrl,
      content: replyText,
      channel: conv.channel,
      createdAt: new Date().toISOString(),
    };

    conv.messages.push(msg);
    conv.lastMessagePreview = replyText;
    conv.lastMessageAt = msg.createdAt;
    conv.unreadCount += 1;
    conv.status = 'open';
    return structuredClone(conv);
  },

  async updateConversationMeta(payload: {
    conversationId: string;
    status?: ConversationStatus;
    priority?: Conversation['priority'];
    important?: boolean;
    isSpam?: boolean;
    assignedAgentId?: string | null;
    assignedTeam?: string;
    tags?: string[];
  }): Promise<Conversation> {
    await delay(90);
    const conv = db.conversations.find((c) => c.id === payload.conversationId);
    if (!conv) throw new ApiError('Conversation not found', 404);
    if (payload.status !== undefined) conv.status = payload.status;
    if (payload.priority !== undefined) conv.priority = payload.priority;
    if (payload.important !== undefined) conv.important = payload.important;
    if (payload.isSpam !== undefined) conv.isSpam = payload.isSpam;
    if (payload.assignedAgentId !== undefined) conv.assignedAgentId = payload.assignedAgentId;
    if (payload.assignedTeam !== undefined) conv.assignedTeam = payload.assignedTeam;
    if (payload.tags !== undefined) conv.tags = payload.tags;
    conv.unreadCount = 0;
    return structuredClone(conv);
  },

  async getChannels(): Promise<ChannelAccount[]> {
    await delay(100);
    return structuredClone(db.channels);
  },

  async createChannel(payload: {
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
  }): Promise<ChannelAccount> {
    await delay(160);
    const isMeta =
      payload.type === 'whatsapp' || payload.type === 'instagram' || payload.type === 'facebook';
    const isPending = payload.type === 'tiktok' || payload.type === 'linkedin';
    const created: ChannelAccount = {
      id: `ch_${Date.now()}`,
      type: payload.type,
      name: payload.name,
      handle: payload.handle,
      status: isPending ? 'attention' : 'connected',
      webhookHealthy: !isPending,
      inboundToday: 0,
      avgResponseTime: '—',
      connectedAt: isPending ? undefined : new Date().toISOString().slice(0, 10),
      autoAssignTeam: payload.autoAssignTeam,
      webhookUrl: isMeta
        ? 'https://api.relaydesk.app/webhooks/meta/ws_acme'
        : payload.type === 'webchat'
        ? 'https://cdn.relaydesk.app/widget.js?ws=ws_acme'
        : `https://api.relaydesk.app/webhooks/${payload.type}/ws_acme`,
      oauthConnectedAs: payload.oauthConnectedAs ?? 'OAuth Verified',
      platformIdLabel: payload.platformIdLabel,
      platformIdValue: payload.platformIdValue,
      businessAccountId: payload.businessAccountId,
      metaAppId: payload.metaAppId,
      verifyTokenHint: payload.verifyTokenHint ?? `rdk_${payload.type}_wh_••••42A9`,
      oauthScopes: payload.oauthScopes,
      webhookEvents: payload.webhookEvents,
      metaSuiteLinked: payload.metaSuiteLinked ?? isMeta,
      lastWebhookTestAt: isPending ? undefined : new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
      apiRequirementNote:
        payload.type === 'tiktok'
          ? 'Conditional on TikTok Business Messaging API access & partner approval.'
          : payload.type === 'telegram'
          ? 'Supports official Telegram Bots via @BotFather API only.'
          : payload.type === 'linkedin'
          ? 'Requires Verified LinkedIn Organization Page + Community Management / Messaging API approval.'
          : undefined,
    };
    db.channels.unshift(created);
    return structuredClone(created);
  },

  async updateChannel(payload: {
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
  }): Promise<ChannelAccount> {
    await delay(130);
    const channel = db.channels.find((c) => c.id === payload.id);
    if (!channel) throw new ApiError('Channel not found', 404);
    Object.assign(channel, payload);
    if (payload.status === 'connected') {
      channel.webhookHealthy = true;
      channel.connectedAt = channel.connectedAt || new Date().toISOString().slice(0, 10);
    }
    if (payload.status === 'disconnected') {
      channel.webhookHealthy = false;
    }
    return structuredClone(channel);
  },

  async verifyChannelWebhook(id: string): Promise<{ ok: boolean; channel: ChannelAccount; message: string }> {
    await delay(260);
    const channel = db.channels.find((c) => c.id === id);
    if (!channel) throw new ApiError('Channel not found', 404);
    const nowStamp = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    if (channel.type === 'tiktok' && !channel.platformIdValue) {
      return {
        ok: false,
        channel: structuredClone(channel),
        message: 'TikTok App ID missing or partner approval still pending.',
      };
    }
    channel.status = 'connected';
    channel.webhookHealthy = true;
    channel.connectedAt = channel.connectedAt || new Date().toISOString().slice(0, 10);
    channel.lastWebhookTestAt = nowStamp;
    return {
      ok: true,
      channel: structuredClone(channel),
      message: `200 OK — ${channel.name} webhook challenge verified at ${nowStamp}.`,
    };
  },

  async connectMetaSuite(payload: {
    metaAppId: string;
    businessPortfolioId: string;
    verifyTokenHint: string;
    autoAssignTeam: string;
    enableFacebook: boolean;
    facebookPageId?: string;
    facebookPageName?: string;
    enableInstagram: boolean;
    instagramAccountId?: string;
    instagramHandle?: string;
    enableWhatsapp: boolean;
    whatsappPhoneId?: string;
    whatsappDisplayPhone?: string;
  }): Promise<ChannelAccount[]> {
    await delay(300);
    const nowDate = new Date().toISOString().slice(0, 10);
    const nowStamp = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    const updated: ChannelAccount[] = [];

    const upsertMeta = (
      type: 'facebook' | 'instagram' | 'whatsapp',
      name: string,
      handle: string,
      platformIdLabel: string,
      platformIdValue: string,
      oauthScopes: string[]
    ) => {
      const existing = db.channels.find((c) => c.type === type);
      if (existing) {
        existing.handle = handle || existing.handle;
        existing.platformIdLabel = platformIdLabel;
        existing.platformIdValue = platformIdValue || existing.platformIdValue;
        existing.businessAccountId = payload.businessPortfolioId;
        existing.metaAppId = payload.metaAppId;
        existing.verifyTokenHint = payload.verifyTokenHint;
        existing.autoAssignTeam = payload.autoAssignTeam;
        existing.webhookUrl = 'https://api.relaydesk.app/webhooks/meta/ws_acme';
        existing.oauthConnectedAs = `Meta Suite App #${payload.metaAppId}`;
        existing.status = 'connected';
        existing.webhookHealthy = true;
        existing.metaSuiteLinked = true;
        existing.connectedAt = existing.connectedAt || nowDate;
        existing.lastWebhookTestAt = nowStamp;
        updated.push(structuredClone(existing));
      } else {
        const created: ChannelAccount = {
          id: `ch_${type}_${Date.now()}`,
          type,
          name,
          handle,
          status: 'connected',
          webhookHealthy: true,
          inboundToday: 0,
          avgResponseTime: '—',
          connectedAt: nowDate,
          autoAssignTeam: payload.autoAssignTeam,
          webhookUrl: 'https://api.relaydesk.app/webhooks/meta/ws_acme',
          oauthConnectedAs: `Meta Suite App #${payload.metaAppId}`,
          platformIdLabel,
          platformIdValue,
          businessAccountId: payload.businessPortfolioId,
          metaAppId: payload.metaAppId,
          verifyTokenHint: payload.verifyTokenHint,
          oauthScopes,
          webhookEvents: ['messages', 'messaging_postbacks'],
          metaSuiteLinked: true,
          lastWebhookTestAt: nowStamp,
        };
        db.channels.unshift(created);
        updated.push(structuredClone(created));
      }
    };

    if (payload.enableWhatsapp) {
      upsertMeta(
        'whatsapp',
        'WhatsApp Business Cloud',
        payload.whatsappDisplayPhone || '+1 (415) 890-4410',
        'Phone Number ID',
        payload.whatsappPhoneId || '104928371029384',
        ['whatsapp_business_messaging', 'whatsapp_business_management', 'business_management']
      );
    }
    if (payload.enableInstagram) {
      upsertMeta(
        'instagram',
        'Instagram Direct',
        payload.instagramHandle || '@northstar.studio',
        'IG Business Account ID',
        payload.instagramAccountId || '17841405793187218',
        ['instagram_basic', 'instagram_manage_messages', 'pages_manage_metadata']
      );
    }
    if (payload.enableFacebook && (payload.facebookPageId || payload.facebookPageName)) {
      upsertMeta(
        'facebook',
        'Facebook Messenger',
        payload.facebookPageName || 'Facebook Messenger',
        'Facebook Page ID',
        payload.facebookPageId || '',
        ['pages_messaging', 'pages_show_list', 'pages_manage_metadata']
      );
    }

    return updated;
  },

  async getContacts(): Promise<Contact[]> {
    await delay(100);
    return structuredClone(db.contacts);
  },

  async createContact(payload: {
    name: string;
    email: string;
    phone: string;
    company?: string;
    location: string;
    lifecycleStage: Contact['lifecycleStage'];
    channel: ChannelType;
    handle: string;
  }): Promise<Contact> {
    await delay(140);
    const created: Contact = {
      id: `ct_${Date.now()}`,
      name: payload.name,
      email: payload.email,
      phone: payload.phone,
      company: payload.company,
      location: payload.location,
      lifecycleStage: payload.lifecycleStage,
      tags: ['New Contact'],
      customFields: [],
      identities: [{ channel: payload.channel, handle: payload.handle, verified: true }],
      notes: [],
      totalConversations: 0,
      lifetimeValue: 0,
      lastSeenAt: new Date().toISOString(),
    };
    db.contacts.unshift(created);
    return structuredClone(created);
  },

  async updateContactProfile(payload: {
    contactId: string;
    name?: string;
    email?: string;
    phone?: string;
    company?: string;
    location?: string;
    lifecycleStage?: Contact['lifecycleStage'];
    customFields?: ContactCustomField[];
    identities?: ContactIdentity[];
  }): Promise<Contact> {
    await delay(100);
    const contact = db.contacts.find((c) => c.id === payload.contactId);
    if (!contact) throw new ApiError('Contact not found', 404);
    const { contactId: _, ...rest } = payload;
    Object.assign(contact, rest);
    return structuredClone(contact);
  },

  async addContactNote(payload: { contactId: string; authorName: string; content: string }): Promise<Contact> {
    await delay(90);
    const contact = db.contacts.find((c) => c.id === payload.contactId);
    if (!contact) throw new ApiError('Contact not found', 404);
    contact.notes.unshift({
      id: `nt_${Date.now()}`,
      authorName: payload.authorName,
      content: payload.content,
      createdAt: new Date().toISOString(),
    });
    return structuredClone(contact);
  },

  async updateContactTags(payload: { contactId: string; tags: string[] }): Promise<Contact> {
    await delay(80);
    const contact = db.contacts.find((c) => c.id === payload.contactId);
    if (!contact) throw new ApiError('Contact not found', 404);
    contact.tags = payload.tags;
    return structuredClone(contact);
  },

  async getAgents(): Promise<Agent[]> {
    await delay(100);
    return structuredClone(db.agents);
  },

  async inviteAgent(payload: { name: string; email: string; role: Agent['role']; team: string }): Promise<Agent> {
    await delay(140);
    const agent: Agent = {
      id: `ag_${Date.now()}`,
      name: payload.name,
      email: payload.email,
      role: payload.role,
      team: payload.team,
      availability: 'online',
      activeChats: 0,
      maxChats: 8,
      autoAssignEnabled: true,
      avgResponseMinutes: 0,
      csatScore: 100,
      permissions:
        payload.role === 'Workspace Owner' || payload.role === 'Admin'
          ? ['inbox:manage', 'channels:configure', 'team:invite', 'billing:manage', 'automation:edit', 'analytics:export']
          : payload.role === 'Manager' || payload.role === 'Supervisor'
          ? ['inbox:manage', 'channels:configure', 'automation:edit']
          : payload.role === 'Analyst'
          ? ['analytics:export']
          : ['inbox:manage'],
    };
    db.agents.push(agent);
    return structuredClone(agent);
  },

  async updateAgentAvailability(payload: { agentId: string; availability: Agent['availability'] }): Promise<Agent> {
    await delay(80);
    const agent = db.agents.find((a) => a.id === payload.agentId);
    if (!agent) throw new ApiError('Agent not found', 404);
    agent.availability = payload.availability;
    return structuredClone(agent);
  },

  async updateAgentDetails(payload: {
    agentId: string;
    role?: Agent['role'];
    team?: string;
    maxChats?: number;
    autoAssignEnabled?: boolean;
    permissions?: string[];
  }): Promise<Agent> {
    await delay(90);
    const agent = db.agents.find((a) => a.id === payload.agentId);
    if (!agent) throw new ApiError('Agent not found', 404);
    const { agentId: _, ...rest } = payload;
    Object.assign(agent, rest);
    return structuredClone(agent);
  },

  async getTeams(): Promise<Team[]> {
    await delay(80);
    return structuredClone(db.teams);
  },

  async createTeam(payload: Omit<Team, 'id'>): Promise<Team> {
    await delay(120);
    const team: Team = { ...payload, id: `tm_${Date.now()}` };
    db.teams.unshift(team);
    return structuredClone(team);
  },

  async updateTeam(team: Team): Promise<Team> {
    await delay(90);
    const idx = db.teams.findIndex((t) => t.id === team.id);
    if (idx >= 0) db.teams[idx] = structuredClone(team);
    return structuredClone(team);
  },

  async getWorkflows(): Promise<AutomationWorkflow[]> {
    await delay(90);
    return structuredClone(db.workflows);
  },

  async saveWorkflow(workflow: AutomationWorkflow): Promise<AutomationWorkflow> {
    await delay(120);
    const idx = db.workflows.findIndex((w) => w.id === workflow.id);
    if (idx >= 0) {
      db.workflows[idx] = structuredClone(workflow);
    } else {
      db.workflows.unshift(structuredClone(workflow));
    }
    return structuredClone(workflow);
  },

  async getWorkflowExecutions(): Promise<AutomationExecution[]> {
    await delay(90);
    return structuredClone(db.executions);
  },

  async logWorkflowExecution(entry: Omit<AutomationExecution, 'id' | 'executedAt'>): Promise<AutomationExecution> {
    await delay(80);
    const created: AutomationExecution = {
      ...entry,
      id: `exec_${Date.now()}`,
      executedAt: new Date().toISOString(),
    };
    db.executions.unshift(created);
    return structuredClone(created);
  },

  async getAiBundle(): Promise<{ settings: AiSettings; knowledge: AiKnowledgeItem[]; usage: AiUsageMetrics }> {
    await delay(90);
    return {
      settings: structuredClone(db.aiSettings),
      knowledge: structuredClone(db.knowledgeBase),
      usage: structuredClone(db.aiUsage),
    };
  },

  async updateAiSettings(settings: AiSettings): Promise<AiSettings> {
    await delay(90);
    db.aiSettings = structuredClone(settings);
    return structuredClone(db.aiSettings);
  },

  async addKnowledgeItem(item: Omit<AiKnowledgeItem, 'id' | 'updatedAt'>): Promise<AiKnowledgeItem> {
    await delay(100);
    const created: AiKnowledgeItem = {
      ...item,
      id: `kb_${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    db.knowledgeBase.unshift(created);
    return structuredClone(created);
  },

  async deleteKnowledgeItem(id: string): Promise<void> {
    await delay(80);
    db.knowledgeBase = db.knowledgeBase.filter((k) => k.id !== id);
  },

  async getBillingAndAudit(): Promise<{
    invoices: BillingInvoice[];
    payments: PaymentTransaction[];
    subscription: SubscriptionState;
    auditLogs: AuditLogEntry[];
  }> {
    await delay(90);
    return {
      invoices: structuredClone(db.invoices),
      payments: structuredClone(db.payments),
      subscription: structuredClone(db.subscription),
      auditLogs: structuredClone(db.auditLogs),
    };
  },

  async updateSubscription(patch: Partial<SubscriptionState>): Promise<SubscriptionState> {
    await delay(140);
    Object.assign(db.subscription, patch);
    if (patch.planId) {
      const ws = db.workspaces.find((w) => w.id === useAppStore.getState().activeWorkspaceId);
      if (ws) ws.plan = patch.planId;
    }
    return structuredClone(db.subscription);
  },

  async updatePaymentMethod(payload: { cardBrand: string; cardLast4: string; cardExpiry: string }): Promise<SubscriptionState> {
    await delay(140);
    db.subscription.cardBrand = payload.cardBrand;
    db.subscription.cardLast4 = payload.cardLast4;
    db.subscription.cardExpiry = payload.cardExpiry;
    return structuredClone(db.subscription);
  },

  async getSettingsBundle(): Promise<{
    apiKeys: ApiKeyRecord[];
    webhookConfig: WebhookEndpointConfig;
  }> {
    await delay(90);
    return {
      apiKeys: structuredClone(db.apiKeys),
      webhookConfig: structuredClone(db.webhookConfig),
    };
  },

  async createApiKey(payload: { name: string; scopes: string[] }): Promise<ApiKeyRecord> {
    await delay(120);
    const rand = Math.random().toString(16).slice(2, 6);
    const tail = Math.random().toString(16).slice(2, 6);
    const created: ApiKeyRecord = {
      id: `key_${Date.now()}`,
      name: payload.name,
      maskedPrefix: `rdk_live_${rand}••••${tail}`,
      scopes: payload.scopes,
      createdAt: new Date().toISOString().slice(0, 10),
      lastUsedAt: new Date().toISOString(),
    };
    db.apiKeys.unshift(created);
    return structuredClone(created);
  },

  async revokeApiKey(id: string): Promise<void> {
    await delay(90);
    db.apiKeys = db.apiKeys.filter((k) => k.id !== id);
  },

  async updateWebhookConfig(config: WebhookEndpointConfig): Promise<WebhookEndpointConfig> {
    await delay(100);
    db.webhookConfig = structuredClone(config);
    return structuredClone(db.webhookConfig);
  },

  async getSessions(): Promise<ActiveSession[]> {
    await delay(80);
    return structuredClone(db.sessions);
  },

  async revokeSession(sessionId: string): Promise<ActiveSession[]> {
    await delay(100);
    db.sessions = db.sessions.filter((s) => s.id !== sessionId);
    return structuredClone(db.sessions);
  },
};

/**
 * Domain API Adapters (Phase 17)
 * Routes to backend REST endpoints when VITE_USE_MOCK_API="false", or mockApi during UI development.
 */
export const authApi = {
  getStatus: (): Promise<{ hasUsers: boolean; requiresSetup: boolean }> =>
    USE_MOCK_API
      ? Promise.resolve({ hasUsers: false, requiresSetup: true })
      : httpClient.get('/auth/status').then((r) => r.data),
  setupOwner: (payload: {
    fullName: string;
    email: string;
    password: string;
  }): Promise<{
    token: string;
    requiresTwoFactor: boolean;
    user: { id: string; name: string; email: string; role: string; workspaceId: string };
  }> =>
    USE_MOCK_API
      ? Promise.resolve({
          token: 'session_token_demo',
          requiresTwoFactor: false,
          user: {
            id: 'usr_demo',
            name: payload.fullName,
            email: payload.email,
            role: 'Workspace Owner',
            workspaceId: 'ws_acme',
          },
        })
      : httpClient.post('/auth/setup', payload).then((r) => r.data),
  login: (payload: {
    email: string;
    password: string;
    requestTwoFactor?: boolean;
  }): Promise<{
    token: string;
    requiresTwoFactor: boolean;
    user: { id?: string; name: string; email: string; workspaceId?: string };
  }> =>
    USE_MOCK_API
      ? mockApi.login(payload).then((res) => ({
          ...res,
          requiresTwoFactor: Boolean(payload.requestTwoFactor || res.requiresTwoFactor),
        }))
      : httpClient.post('/auth/login', payload).then((r) => r.data),
  register: (payload: {
    fullName: string;
    email: string;
    company: string;
    password: string;
  }): Promise<{
    message: string;
    token?: string;
    user?: { id: string; name: string; email: string; workspaceId: string };
  }> =>
    USE_MOCK_API
      ? mockApi.register(payload)
      : httpClient.post('/auth/register', payload).then((r) => r.data),
  verifyTwoFactor: (code: string, challengeToken?: string): Promise<{ token: string }> =>
    USE_MOCK_API
      ? mockApi.verifyTwoFactor(code)
      : httpClient.post('/auth/2fa/verify', { code, challengeToken }).then((r) => r.data),
  forgotPassword: (email: string): Promise<{ ok: boolean; message: string }> =>
    USE_MOCK_API
      ? Promise.resolve({
          ok: true,
          message: `Verification code sent to ${email}`,
        })
      : httpClient.post('/auth/forgot-password', { email }).then((r) => r.data),
  verifyOtp: (email: string, code: string): Promise<{ ok: boolean }> =>
    USE_MOCK_API
      ? code.length === 6
        ? Promise.resolve({ ok: true })
        : Promise.reject(new ApiError('Invalid verification code.', 400))
      : httpClient.post('/auth/verify-otp', { email, code }).then((r) => r.data),
  resetPassword: (payload: {
    email: string;
    password: string;
  }): Promise<{
    token: string;
    user: { id: string; name: string; email: string; workspaceId: string };
  }> =>
    USE_MOCK_API
      ? Promise.resolve({
          token: 'session_token_demo',
          user: {
            id: 'usr_demo',
            name: payload.email.split('@')[0] || 'Workspace User',
            email: payload.email,
            workspaceId: 'ws_acme',
          },
        })
      : httpClient.post('/auth/reset-password', payload).then((r) => r.data),
  logout: (): Promise<{ ok: boolean }> =>
    USE_MOCK_API
      ? Promise.resolve({ ok: true })
      : httpClient.post('/auth/logout').then((r) => r.data),
};

export const workspaceApi = {
  getDashboard: () =>
    USE_MOCK_API
      ? mockApi.getDashboard()
      : httpClient.get<DashboardMetrics>('/analytics/overview').then((r) => r.data),
  getWorkspaces: () =>
    USE_MOCK_API
      ? mockApi.getWorkspaces()
      : httpClient.get<Workspace[]>('/workspaces').then((r) => r.data),
  createWorkspace: (payload: Omit<Workspace, 'id' | 'memberCount'>) =>
    USE_MOCK_API
      ? mockApi.createWorkspace(payload)
      : httpClient.post<Workspace>('/workspaces', payload).then((r) => r.data),
};

export const messengerApi = {
  getState: (): Promise<MessengerServerState> =>
    USE_MOCK_API && !SERVER_ORIGIN
      ? Promise.resolve({
          channel: null,
          config: {
            callbackPath: '/api/webhooks/messenger',
            verifyToken: '',
            verifyTokenFromEnv: false,
            pageId: '',
            pageName: '',
            metaAppId: '',
            autoAssignTeam: 'Customer Operations',
            hasAppSecret: false,
            appSecretMasked: '',
            appSecretFromEnv: false,
            hasPageAccessToken: false,
            pageAccessTokenMasked: '',
            pageTokenFromEnv: false,
            verifiedAt: null,
            lastEventAt: null,
            disconnected: false,
          },
          events: [],
          conversations: [],
          contacts: [],
        })
      : serverClient.get<MessengerServerState>('/api/messenger/state').then((r) => r.data),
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

async function fetchMessengerStateSafe(): Promise<MessengerServerState | null> {
  if (USE_MOCK_API && !SERVER_ORIGIN) {
    return null;
  }
  try {
    return await messengerApi.getState();
  } catch {
    return null;
  }
}

export const channelApi = {
  list: async () => {
    const base = USE_MOCK_API
      ? await mockApi.getChannels()
      : await httpClient.get<ChannelAccount[]>('/channels').then((r) => r.data);
    const ms = await fetchMessengerStateSafe();
    const withoutFakeFb = base.filter((c) => c.type !== 'facebook');
    return ms?.channel ? [ms.channel, ...withoutFakeFb] : withoutFakeFb;
  },
  create: async (payload: Parameters<typeof mockApi.createChannel>[0]) => {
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
    return USE_MOCK_API
      ? mockApi.createChannel(payload)
      : httpClient.post<ChannelAccount>('/channels', payload).then((r) => r.data);
  },
  update: async (payload: Parameters<typeof mockApi.updateChannel>[0]) => {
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
    return USE_MOCK_API
      ? mockApi.updateChannel(payload)
      : httpClient.patch<ChannelAccount>(`/channels/${payload.id}`, payload).then((r) => r.data);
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
    return USE_MOCK_API
      ? mockApi.verifyChannelWebhook(id)
      : httpClient
          .post<{ ok: boolean; channel: ChannelAccount; message: string }>(
            `/channels/${id}/verify-webhook`
          )
          .then((r) => r.data);
  },
  connectMetaSuite: async (payload: Parameters<typeof mockApi.connectMetaSuite>[0]) => {
    const results: ChannelAccount[] = [];
    if (payload.enableFacebook) {
      const ms = await messengerApi.saveConfig({
        pageId: payload.facebookPageId || '',
        pageName: payload.facebookPageName || '',
        metaAppId: payload.metaAppId,
        autoAssignTeam: payload.autoAssignTeam,
        disconnected: false,
      });
      if (ms.channel) results.push(ms.channel);
    }
    const others = USE_MOCK_API
      ? await mockApi.connectMetaSuite({ ...payload, enableFacebook: false })
      : await httpClient.post<ChannelAccount[]>('/channels/meta-suite', payload).then((r) => r.data);
    return [...results, ...others];
  },
};

export const inboxApi = {
  listConversations: async () => {
    const base = USE_MOCK_API
      ? await mockApi.getConversations()
      : await httpClient.get<Conversation[]>('/inbox/conversations').then((r) => r.data);
    const ms = await fetchMessengerStateSafe();
    const liveFb = ms?.conversations ?? [];
    return [...liveFb, ...base.filter((c) => c.channel !== 'facebook')];
  },
  sendMessage: async (
    payload: Parameters<typeof mockApi.sendMessage>[0]
  ): Promise<Conversation & { metaWarning?: string; metaDelivered?: boolean }> => {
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
    return USE_MOCK_API
      ? mockApi.sendMessage(payload)
      : httpClient
          .post<Conversation>(`/inbox/conversations/${payload.conversationId}/messages`, payload)
          .then((r) => r.data);
  },
  simulateIncomingReply: (conversationId: string) =>
    USE_MOCK_API
      ? mockApi.simulateIncomingCustomerReply(conversationId)
      : httpClient
          .post<Conversation>(`/inbox/conversations/${conversationId}/simulate`)
          .then((r) => r.data),
  updateMeta: (payload: Parameters<typeof mockApi.updateConversationMeta>[0]) => {
    if (payload.conversationId.startsWith('conv_fb_')) {
      const { conversationId, ...rest } = payload;
      return messengerApi.updateConversationMeta(conversationId, rest);
    }
    return USE_MOCK_API
      ? mockApi.updateConversationMeta(payload)
      : httpClient
          .patch<Conversation>(`/inbox/conversations/${payload.conversationId}`, payload)
          .then((r) => r.data);
  },
};

export const contactApi = {
  list: async () => {
    const base = USE_MOCK_API
      ? await mockApi.getContacts()
      : await httpClient.get<Contact[]>('/contacts').then((r) => r.data);
    const ms = await fetchMessengerStateSafe();
    const liveContacts = ms?.contacts ?? [];
    return [...liveContacts, ...base];
  },
  create: (payload: Parameters<typeof mockApi.createContact>[0]) =>
    USE_MOCK_API
      ? mockApi.createContact(payload)
      : httpClient.post<Contact>('/contacts', payload).then((r) => r.data),
  updateProfile: (payload: Parameters<typeof mockApi.updateContactProfile>[0]) =>
    USE_MOCK_API
      ? mockApi.updateContactProfile(payload)
      : httpClient
          .patch<Contact>(`/contacts/${payload.contactId}`, payload)
          .then((r) => r.data),
  addNote: (payload: Parameters<typeof mockApi.addContactNote>[0]) =>
    USE_MOCK_API
      ? mockApi.addContactNote(payload)
      : httpClient
          .post<Contact>(`/contacts/${payload.contactId}/notes`, payload)
          .then((r) => r.data),
  updateTags: (payload: Parameters<typeof mockApi.updateContactTags>[0]) =>
    USE_MOCK_API
      ? mockApi.updateContactTags(payload)
      : httpClient
          .put<Contact>(`/contacts/${payload.contactId}/tags`, { tags: payload.tags })
          .then((r) => r.data),
};

export const teamApi = {
  listAgents: () =>
    USE_MOCK_API
      ? mockApi.getAgents()
      : httpClient.get<Agent[]>('/agents').then((r) => r.data),
  inviteAgent: (payload: Parameters<typeof mockApi.inviteAgent>[0]) =>
    USE_MOCK_API
      ? mockApi.inviteAgent(payload)
      : httpClient.post<Agent>('/agents/invite', payload).then((r) => r.data),
  updateAvailability: (payload: Parameters<typeof mockApi.updateAgentAvailability>[0]) =>
    USE_MOCK_API
      ? mockApi.updateAgentAvailability(payload)
      : httpClient
          .patch<Agent>(`/agents/${payload.agentId}/availability`, payload)
          .then((r) => r.data),
  updateAgentDetails: (payload: Parameters<typeof mockApi.updateAgentDetails>[0]) =>
    USE_MOCK_API
      ? mockApi.updateAgentDetails(payload)
      : httpClient
          .patch<Agent>(`/agents/${payload.agentId}`, payload)
          .then((r) => r.data),
  listTeams: () =>
    USE_MOCK_API
      ? mockApi.getTeams()
      : httpClient.get<Team[]>('/teams').then((r) => r.data),
  createTeam: (payload: Omit<Team, 'id'>) =>
    USE_MOCK_API
      ? mockApi.createTeam(payload)
      : httpClient.post<Team>('/teams', payload).then((r) => r.data),
  updateTeam: (team: Team) =>
    USE_MOCK_API
      ? mockApi.updateTeam(team)
      : httpClient.put<Team>(`/teams/${team.id}`, team).then((r) => r.data),
};

export const aiApi = {
  getBundle: () =>
    USE_MOCK_API
      ? mockApi.getAiBundle()
      : httpClient
          .get<{ settings: AiSettings; knowledge: AiKnowledgeItem[]; usage: AiUsageMetrics }>('/ai/overview')
          .then((r) => r.data),
  updateSettings: (settings: AiSettings) =>
    USE_MOCK_API
      ? mockApi.updateAiSettings(settings)
      : httpClient.put<AiSettings>('/ai/settings', settings).then((r) => r.data),
  addKnowledge: (item: Omit<AiKnowledgeItem, 'id' | 'updatedAt'>) =>
    USE_MOCK_API
      ? mockApi.addKnowledgeItem(item)
      : httpClient.post<AiKnowledgeItem>('/ai/knowledge', item).then((r) => r.data),
  deleteKnowledge: (id: string) =>
    USE_MOCK_API
      ? mockApi.deleteKnowledgeItem(id)
      : httpClient.delete(`/ai/knowledge/${id}`).then(() => undefined),
};

export const automationApi = {
  listWorkflows: () =>
    USE_MOCK_API
      ? mockApi.getWorkflows()
      : httpClient.get<AutomationWorkflow[]>('/automations/workflows').then((r) => r.data),
  saveWorkflow: (workflow: AutomationWorkflow) =>
    USE_MOCK_API
      ? mockApi.saveWorkflow(workflow)
      : httpClient
          .put<AutomationWorkflow>(`/automations/workflows/${workflow.id}`, workflow)
          .then((r) => r.data),
  listExecutions: () =>
    USE_MOCK_API
      ? mockApi.getWorkflowExecutions()
      : httpClient.get<AutomationExecution[]>('/automations/executions').then((r) => r.data),
  logExecution: (entry: Omit<AutomationExecution, 'id' | 'executedAt'>) =>
    USE_MOCK_API
      ? mockApi.logWorkflowExecution(entry)
      : httpClient.post<AutomationExecution>('/automations/executions', entry).then((r) => r.data),
};

export const billingApi = {
  getBundle: (): Promise<{
    invoices: BillingInvoice[];
    payments: PaymentTransaction[];
    subscription: SubscriptionState;
    auditLogs: AuditLogEntry[];
  }> =>
    USE_MOCK_API
      ? mockApi.getBillingAndAudit()
      : httpClient.get('/billing/overview').then((r) => r.data),
  updateSubscription: (patch: Partial<SubscriptionState>) =>
    USE_MOCK_API
      ? mockApi.updateSubscription(patch)
      : httpClient.patch<SubscriptionState>('/billing/subscription', patch).then((r) => r.data),
  updatePaymentMethod: (payload: { cardBrand: string; cardLast4: string; cardExpiry: string }) =>
    USE_MOCK_API
      ? mockApi.updatePaymentMethod(payload)
      : httpClient.put<SubscriptionState>('/billing/payment-method', payload).then((r) => r.data),
};

export const settingsApi = {
  getBundle: (): Promise<{
    apiKeys: ApiKeyRecord[];
    webhookConfig: WebhookEndpointConfig;
  }> =>
    USE_MOCK_API
      ? mockApi.getSettingsBundle()
      : httpClient.get('/settings/developer').then((r) => r.data),
  createApiKey: (payload: { name: string; scopes: string[] }) =>
    USE_MOCK_API
      ? mockApi.createApiKey(payload)
      : httpClient.post<ApiKeyRecord>('/settings/api-keys', payload).then((r) => r.data),
  revokeApiKey: (id: string) =>
    USE_MOCK_API
      ? mockApi.revokeApiKey(id)
      : httpClient.delete(`/settings/api-keys/${id}`).then(() => undefined),
  updateWebhookConfig: (config: WebhookEndpointConfig) =>
    USE_MOCK_API
      ? mockApi.updateWebhookConfig(config)
      : httpClient.put<WebhookEndpointConfig>('/settings/webhooks', config).then((r) => r.data),
  listSessions: () =>
    USE_MOCK_API
      ? mockApi.getSessions()
      : httpClient.get<ActiveSession[]>('/auth/sessions').then((r) => r.data),
  revokeSession: (sessionId: string) =>
    USE_MOCK_API
      ? mockApi.revokeSession(sessionId)
      : httpClient.delete<ActiveSession[]>(`/auth/sessions/${sessionId}`).then((r) => r.data),
};
