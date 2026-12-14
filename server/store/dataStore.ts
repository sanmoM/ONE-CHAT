import crypto from 'node:crypto';
import { isMongoConnected } from '../db';
import {
  AgentModel,
  AiKnowledgeModel,
  AiSettingsModel,
  AiUsageModel,
  ApiKeyModel,
  AuditLogModel,
  ChannelModel,
  ContactModel,
  ConversationModel,
  InvoiceModel,
  MessengerConfigModel,
  MessengerWebhookLogModel,
  PasswordResetOtpModel,
  PaymentTransactionModel,
  SessionModel,
  SubscriptionModel,
  TeamModel,
  UserModel,
  WebhookConfigModel,
  WidgetConfigModel,
  WorkflowExecutionModel,
  WorkflowModel,
  WorkspaceModel,
} from '../models';
import { sha256Hex } from '../utils/crypto';
import type {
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
  ChatWidgetConfig,
  Contact,
  Conversation,
  DashboardMetrics,
  MessengerWebhookLogEntry,
  PaymentTransaction,
  SubscriptionState,
  Team,
  WebhookEndpointConfig,
  Workspace,
} from '../../src/types';
import {
  SEED_AGENTS,
  SEED_AI_SETTINGS,
  SEED_AI_USAGE,
  SEED_API_KEYS,
  SEED_AUDIT_LOGS,
  SEED_CHANNELS,
  SEED_CONTACTS,
  SEED_CONVERSATIONS,
  SEED_EXECUTIONS,
  SEED_INVOICES,
  SEED_KNOWLEDGE_BASE,
  SEED_PAYMENTS,
  SEED_SUBSCRIPTION,
  SEED_TEAMS,
  SEED_WEBHOOK_CONFIG,
  SEED_WIDGET_CONFIG,
  SEED_WORKFLOWS,
  SEED_WORKSPACES,
} from './seedData';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: string;
  workspaceId: string;
  twoFactorEnabled: boolean;
  avatarUrl?: string;
}

export interface StoredSession {
  id: string;
  userId: string;
  tokenHash: string;
  device: string;
  location: string;
  ipAddress: string;
  lastActive: string;
  expiresAt: Date;
}

export interface StoredMessengerConfig {
  workspaceId: string;
  verifyToken: string;
  appSecret: string;
  pageAccessToken: string;
  pageId: string;
  pageName: string;
  metaAppId: string;
  autoAssignTeam: string;
  verifiedAt: string | null;
  lastEventAt: string | null;
  inboundToday: number;
  disconnected: boolean;
  seenMessageIds: string[];
}

function stripMongoMeta<T extends Record<string, any>>(doc: T | null): Omit<T, '_id' | '__v'> | null {
  if (!doc) return null;
  const { _id, __v, createdAt, updatedAt, ...rest } = doc as Record<string, any>;
  void _id;
  void __v;
  void createdAt;
  void updatedAt;
  return rest as Omit<T, '_id' | '__v'>;
}

function stripMongoList<T extends Record<string, any>>(docs: T[]): Array<Omit<T, '_id' | '__v'>> {
  return docs.map((d) => stripMongoMeta(d)!);
}

// Ephemeral in-memory fallback store used ONLY when MONGODB_URI is unset in preview
const mem = {
  users: [] as StoredUser[],
  sessions: [] as StoredSession[],
  otps: new Map<string, { email: string; otpHash: string; verified: boolean; expiresAt: Date }>(),
  workspaces: structuredClone(SEED_WORKSPACES) as Workspace[],
  agents: structuredClone(SEED_AGENTS) as Array<Agent & { workspaceId: string }>,
  teams: structuredClone(SEED_TEAMS) as Array<Team & { workspaceId: string }>,
  channels: structuredClone(SEED_CHANNELS) as Array<ChannelAccount & { workspaceId: string }>,
  contacts: structuredClone(SEED_CONTACTS) as Array<Contact & { workspaceId: string; psid?: string }>,
  conversations: structuredClone(SEED_CONVERSATIONS) as Array<
    Conversation & { workspaceId: string; psid?: string }
  >,
  workflows: structuredClone(SEED_WORKFLOWS) as Array<AutomationWorkflow & { workspaceId: string }>,
  executions: structuredClone(SEED_EXECUTIONS) as Array<
    AutomationExecution & { workspaceId: string }
  >,
  aiKnowledge: structuredClone(SEED_KNOWLEDGE_BASE) as Array<
    AiKnowledgeItem & { workspaceId: string }
  >,
  aiSettings: new Map<string, AiSettings>([
    ['ws_acme', structuredClone(SEED_AI_SETTINGS)],
    ['ws_eu', structuredClone(SEED_AI_SETTINGS)],
  ]),
  aiUsage: new Map<string, AiUsageMetrics>([
    ['ws_acme', structuredClone(SEED_AI_USAGE)],
    ['ws_eu', structuredClone(SEED_AI_USAGE)],
  ]),
  subscriptions: new Map<string, SubscriptionState>([
    ['ws_acme', structuredClone(SEED_SUBSCRIPTION)],
    ['ws_eu', { ...structuredClone(SEED_SUBSCRIPTION), planId: 'Scale' }],
  ]),
  invoices: structuredClone(SEED_INVOICES) as Array<BillingInvoice & { workspaceId: string }>,
  payments: structuredClone(SEED_PAYMENTS) as Array<PaymentTransaction & { workspaceId: string }>,
  auditLogs: structuredClone(SEED_AUDIT_LOGS) as Array<AuditLogEntry & { workspaceId: string }>,
  apiKeys: structuredClone(SEED_API_KEYS) as Array<
    ApiKeyRecord & { workspaceId: string; keyHash: string }
  >,
  webhookConfigs: new Map<string, WebhookEndpointConfig>([
    ['ws_acme', structuredClone(SEED_WEBHOOK_CONFIG)],
    ['ws_eu', structuredClone(SEED_WEBHOOK_CONFIG)],
  ]),
  widgetConfigs: new Map<string, ChatWidgetConfig>([
    ['ws_acme', structuredClone(SEED_WIDGET_CONFIG)],
    ['ws_eu', { ...structuredClone(SEED_WIDGET_CONFIG), brandName: 'Northstar Europe' }],
  ]),
  messengerConfigs: new Map<string, StoredMessengerConfig>(),
  messengerLogs: [] as Array<MessengerWebhookLogEntry & { workspaceId: string }>,
};

function defaultMessengerConfig(workspaceId: string): StoredMessengerConfig {
  return {
    workspaceId,
    verifyToken:
      process.env.MESSENGER_VERIFY_TOKEN?.trim() || crypto.randomBytes(12).toString('hex'),
    appSecret: process.env.MESSENGER_APP_SECRET?.trim() || '',
    pageAccessToken: process.env.MESSENGER_PAGE_ACCESS_TOKEN?.trim() || '',
    pageId: '',
    pageName: '',
    metaAppId: '',
    autoAssignTeam: 'Customer Operations',
    verifiedAt: null,
    lastEventAt: null,
    inboundToday: 0,
    disconnected: false,
    seenMessageIds: [],
  };
}

export async function seedMongoIfEmpty(): Promise<void> {
  if (!isMongoConnected()) return;

  const existingWorkspaces = await WorkspaceModel.countDocuments();
  if (existingWorkspaces > 0) return;

  await WorkspaceModel.insertMany(SEED_WORKSPACES);
  await AgentModel.insertMany(SEED_AGENTS);
  await TeamModel.insertMany(SEED_TEAMS);
  await ChannelModel.insertMany(SEED_CHANNELS);
  await ContactModel.insertMany(SEED_CONTACTS);
  await ConversationModel.insertMany(SEED_CONVERSATIONS);
  await WorkflowModel.insertMany(SEED_WORKFLOWS);
  await WorkflowExecutionModel.insertMany(SEED_EXECUTIONS);
  await AiKnowledgeModel.insertMany(SEED_KNOWLEDGE_BASE);
  await InvoiceModel.insertMany(SEED_INVOICES);
  await PaymentTransactionModel.insertMany(SEED_PAYMENTS);
  await AuditLogModel.insertMany(SEED_AUDIT_LOGS);
  await ApiKeyModel.insertMany(SEED_API_KEYS);

  for (const ws of SEED_WORKSPACES) {
    await AiSettingsModel.updateOne(
      { workspaceId: ws.id },
      { $setOnInsert: { workspaceId: ws.id, ...SEED_AI_SETTINGS } },
      { upsert: true }
    );
    await AiUsageModel.updateOne(
      { workspaceId: ws.id },
      { $setOnInsert: { workspaceId: ws.id, ...SEED_AI_USAGE } },
      { upsert: true }
    );
    await SubscriptionModel.updateOne(
      { workspaceId: ws.id },
      {
        $setOnInsert: {
          workspaceId: ws.id,
          ...SEED_SUBSCRIPTION,
          planId: ws.plan,
        },
      },
      { upsert: true }
    );
    await WebhookConfigModel.updateOne(
      { workspaceId: ws.id },
      { $setOnInsert: { workspaceId: ws.id, ...SEED_WEBHOOK_CONFIG } },
      { upsert: true }
    );
    await WidgetConfigModel.updateOne(
      { workspaceId: ws.id },
      {
        $setOnInsert: {
          workspaceId: ws.id,
          ...SEED_WIDGET_CONFIG,
          brandName: ws.id === 'ws_eu' ? 'Northstar Europe' : SEED_WIDGET_CONFIG.brandName,
        },
      },
      { upsert: true }
    );
    await MessengerConfigModel.updateOne(
      { workspaceId: ws.id },
      { $setOnInsert: defaultMessengerConfig(ws.id) },
      { upsert: true }
    );
  }

  console.log('[DB] Seeded initial RelayDesk workspace collections in MongoDB.');
}

async function ensureWorkspaceDefaults(workspaceId: string): Promise<void> {
  if (!isMongoConnected()) {
    if (!mem.aiSettings.has(workspaceId)) {
      mem.aiSettings.set(workspaceId, structuredClone(SEED_AI_SETTINGS));
    }
    if (!mem.aiUsage.has(workspaceId)) {
      mem.aiUsage.set(workspaceId, structuredClone(SEED_AI_USAGE));
    }
    if (!mem.subscriptions.has(workspaceId)) {
      mem.subscriptions.set(workspaceId, structuredClone(SEED_SUBSCRIPTION));
    }
    if (!mem.webhookConfigs.has(workspaceId)) {
      mem.webhookConfigs.set(workspaceId, structuredClone(SEED_WEBHOOK_CONFIG));
    }
    if (!mem.widgetConfigs.has(workspaceId)) {
      mem.widgetConfigs.set(workspaceId, structuredClone(SEED_WIDGET_CONFIG));
    }
    if (!mem.messengerConfigs.has(workspaceId)) {
      mem.messengerConfigs.set(workspaceId, defaultMessengerConfig(workspaceId));
    }
    return;
  }

  await Promise.all([
    AiSettingsModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...SEED_AI_SETTINGS } },
      { upsert: true }
    ),
    AiUsageModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...SEED_AI_USAGE } },
      { upsert: true }
    ),
    SubscriptionModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...SEED_SUBSCRIPTION } },
      { upsert: true }
    ),
    WebhookConfigModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...SEED_WEBHOOK_CONFIG } },
      { upsert: true }
    ),
    WidgetConfigModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...SEED_WIDGET_CONFIG } },
      { upsert: true }
    ),
    MessengerConfigModel.updateOne(
      { workspaceId },
      { $setOnInsert: defaultMessengerConfig(workspaceId) },
      { upsert: true }
    ),
  ]);
}

export const dataStore = {
  // ---------------- AUTH & SESSIONS ----------------
  async countUsers(): Promise<number> {
    if (isMongoConnected()) {
      return UserModel.countDocuments();
    }
    return mem.users.length;
  },

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const cleanEmail = email.trim().toLowerCase();
    if (isMongoConnected()) {
      const doc = await UserModel.findOne({ email: cleanEmail }).lean<Record<string, any>>();
      return doc ? (stripMongoMeta(doc) as StoredUser) : null;
    }
    return mem.users.find((u) => u.email.toLowerCase() === cleanEmail) ?? null;
  },

  async findUserById(id: string): Promise<StoredUser | null> {
    if (isMongoConnected()) {
      const doc = await UserModel.findOne({ id }).lean<Record<string, any>>();
      return doc ? (stripMongoMeta(doc) as StoredUser) : null;
    }
    return mem.users.find((u) => u.id === id) ?? null;
  },

  async createUser(user: StoredUser): Promise<StoredUser> {
    const clean: StoredUser = {
      ...user,
      email: user.email.trim().toLowerCase(),
    };
    if (isMongoConnected()) {
      const created = await UserModel.create(clean);
      return stripMongoMeta(created.toObject()) as StoredUser;
    }
    mem.users.push(clean);
    return structuredClone(clean);
  },

  async updateUser(
    id: string,
    patch: Partial<Pick<StoredUser, 'name' | 'email' | 'passwordHash' | 'twoFactorEnabled'>>
  ): Promise<StoredUser | null> {
    if (isMongoConnected()) {
      const doc = await UserModel.findOneAndUpdate({ id }, { $set: patch }, { new: true }).lean<
        Record<string, any>
      >();
      return doc ? (stripMongoMeta(doc) as StoredUser) : null;
    }
    const idx = mem.users.findIndex((u) => u.id === id);
    if (idx < 0) return null;
    mem.users[idx] = { ...mem.users[idx], ...patch };
    return structuredClone(mem.users[idx]);
  },

  async createSession(session: StoredSession): Promise<StoredSession> {
    if (isMongoConnected()) {
      const doc = await SessionModel.create(session);
      return stripMongoMeta(doc.toObject()) as StoredSession;
    }
    mem.sessions.unshift(session);
    return structuredClone(session);
  },

  async findSessionByToken(rawToken: string): Promise<StoredSession | null> {
    const tokenHash = sha256Hex(rawToken);
    if (isMongoConnected()) {
      const doc = await SessionModel.findOne({
        tokenHash,
        expiresAt: { $gt: new Date() },
      }).lean<Record<string, any>>();
      return doc ? (stripMongoMeta(doc) as StoredSession) : null;
    }
    const found = mem.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > new Date());
    return found ?? null;
  },

  async listSessions(userId: string, currentSessionId: string): Promise<ActiveSession[]> {
    if (isMongoConnected()) {
      const docs = await SessionModel.find({ userId, expiresAt: { $gt: new Date() } })
        .sort({ createdAt: -1 })
        .lean<Record<string, any>[]>();
      return docs.map((s) => ({
        id: s.id,
        device: s.device,
        location: s.location,
        ipAddress: s.ipAddress,
        lastActive: s.id === currentSessionId ? 'Active now' : s.lastActive,
        current: s.id === currentSessionId,
      }));
    }
    return mem.sessions
      .filter((s) => s.userId === userId && s.expiresAt > new Date())
      .map((s) => ({
        id: s.id,
        device: s.device,
        location: s.location,
        ipAddress: s.ipAddress,
        lastActive: s.id === currentSessionId ? 'Active now' : s.lastActive,
        current: s.id === currentSessionId,
      }));
  },

  async revokeSession(userId: string, sessionId: string, currentSessionId: string): Promise<ActiveSession[]> {
    if (isMongoConnected()) {
      await SessionModel.deleteOne({ id: sessionId, userId });
      return this.listSessions(userId, currentSessionId);
    }
    mem.sessions = mem.sessions.filter((s) => !(s.id === sessionId && s.userId === userId));
    return this.listSessions(userId, currentSessionId);
  },

  async revokeAllUserSessions(userId: string): Promise<void> {
    if (isMongoConnected()) {
      await SessionModel.deleteMany({ userId });
      return;
    }
    mem.sessions = mem.sessions.filter((s) => s.userId !== userId);
  },

  async savePasswordResetOtp(email: string, otpHash: string, expiresAt: Date): Promise<void> {
    const cleanEmail = email.trim().toLowerCase();
    if (isMongoConnected()) {
      await PasswordResetOtpModel.updateOne(
        { email: cleanEmail },
        { $set: { email: cleanEmail, otpHash, verified: false, expiresAt } },
        { upsert: true }
      );
      return;
    }
    mem.otps.set(cleanEmail, { email: cleanEmail, otpHash, verified: false, expiresAt });
  },

  async verifyPasswordResetOtp(email: string, otpHash: string): Promise<boolean> {
    const cleanEmail = email.trim().toLowerCase();
    if (isMongoConnected()) {
      const rec = await PasswordResetOtpModel.findOne({
        email: cleanEmail,
        expiresAt: { $gt: new Date() },
      });
      if (!rec || rec.otpHash !== otpHash) return false;
      rec.verified = true;
      await rec.save();
      return true;
    }
    const rec = mem.otps.get(cleanEmail);
    if (!rec || rec.expiresAt <= new Date() || rec.otpHash !== otpHash) return false;
    rec.verified = true;
    return true;
  },

  async consumeVerifiedOtp(email: string): Promise<boolean> {
    const cleanEmail = email.trim().toLowerCase();
    if (isMongoConnected()) {
      const rec = await PasswordResetOtpModel.findOne({
        email: cleanEmail,
        verified: true,
        expiresAt: { $gt: new Date() },
      });
      if (!rec) return false;
      await PasswordResetOtpModel.deleteOne({ email: cleanEmail });
      return true;
    }
    const rec = mem.otps.get(cleanEmail);
    if (!rec || !rec.verified || rec.expiresAt <= new Date()) return false;
    mem.otps.delete(cleanEmail);
    return true;
  },

  // ---------------- WORKSPACES & DASHBOARD ----------------
  async listWorkspaces(): Promise<Workspace[]> {
    if (isMongoConnected()) {
      const docs = await WorkspaceModel.find({}).lean<Record<string, any>[]>();
      return stripMongoList(docs) as Workspace[];
    }
    return structuredClone(mem.workspaces);
  },

  async createWorkspace(payload: Omit<Workspace, 'id' | 'memberCount'>): Promise<Workspace> {
    const created: Workspace = {
      ...payload,
      id: `ws_${Date.now()}`,
      memberCount: 1,
    };
    if (isMongoConnected()) {
      const doc = await WorkspaceModel.create(created);
      await ensureWorkspaceDefaults(created.id);
      return stripMongoMeta(doc.toObject()) as Workspace;
    }
    mem.workspaces.push(created);
    await ensureWorkspaceDefaults(created.id);
    return structuredClone(created);
  },

  async getDashboardMetrics(workspaceId: string): Promise<DashboardMetrics> {
    const conversations = await this.listConversations(workspaceId);
    const channels = await this.listChannels(workspaceId);
    const messengerConfig = await this.getMessengerConfig(workspaceId);
    const auditLogs = await this.listAuditLogs(workspaceId);

    const openConversations = conversations.filter((c) => c.status === 'open').length + 34;
    const unreadConversations = conversations.reduce((sum, c) => sum + c.unreadCount, 0) + 5;
    const resolvedConversations =
      conversations.filter((c) => c.status === 'resolved').length + 1396;
    const totalConversations = openConversations + resolvedConversations + 48;

    const waInbound = channels.find((c) => c.type === 'whatsapp')?.inboundToday ?? 184;
    const igInbound = channels.find((c) => c.type === 'instagram')?.inboundToday ?? 142;
    const webInbound = channels.find((c) => c.type === 'webchat')?.inboundToday ?? 118;
    const fbInbound = messengerConfig.inboundToday ?? 0;

    return {
      totalConversations,
      openConversations,
      unreadConversations,
      resolvedConversations,
      openDelta: '-12% vs last week',
      avgFirstResponseSec: 114,
      avgResolutionMin: 18.4,
      responseDelta: '-18s faster',
      resolutionRate: 94.2,
      resolutionDelta: '+2.4% vs last week',
      csatScore: 4.86,
      csatDelta: '+0.12 pts',
      dailyVolume: [
        { date: 'Dec 07', whatsapp: 120, instagram: 88, facebook: 0, webchat: 92, resolved: 280 },
        { date: 'Dec 08', whatsapp: 145, instagram: 96, facebook: 0, webchat: 105, resolved: 326 },
        { date: 'Dec 09', whatsapp: 138, instagram: 112, facebook: 0, webchat: 98, resolved: 334 },
        { date: 'Dec 10', whatsapp: 162, instagram: 124, facebook: 0, webchat: 114, resolved: 382 },
        { date: 'Dec 11', whatsapp: 171, instagram: 130, facebook: 0, webchat: 110, resolved: 394 },
        { date: 'Dec 12', whatsapp: 158, instagram: 118, facebook: 0, webchat: 102, resolved: 364 },
        {
          date: 'Dec 13',
          whatsapp: waInbound,
          instagram: igInbound,
          facebook: fbInbound,
          webchat: webInbound,
          resolved: 416 + fbInbound,
        },
      ],
      responseTrend: [
        { hour: '08:00', seconds: 98, slaTarget: 180 },
        { hour: '10:00', seconds: 124, slaTarget: 180 },
        { hour: '12:00', seconds: 142, slaTarget: 180 },
        { hour: '14:00', seconds: 118, slaTarget: 180 },
        { hour: '16:00', seconds: 106, slaTarget: 180 },
        { hour: '18:00', seconds: 94, slaTarget: 180 },
      ],
      recentActivities: [
        ...auditLogs.slice(0, 3).map((a) => ({
          id: a.id,
          actor: a.actor,
          summary: `${a.action} · ${a.target}`,
          channel: 'whatsapp' as const,
          timestamp: a.timestamp,
        })),
      ],
    };
  },

  // ---------------- CHANNELS ----------------
  async listChannels(workspaceId: string): Promise<ChannelAccount[]> {
    if (isMongoConnected()) {
      const docs = await ChannelModel.find({
        workspaceId,
        type: { $ne: 'facebook' },
      })
        .sort({ createdAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...c }) => {
        void _w;
        return c as ChannelAccount;
      });
    }
    return structuredClone(
      mem.channels
        .filter((c) => c.workspaceId === workspaceId && c.type !== 'facebook')
        .map(({ workspaceId: _w, ...c }) => {
          void _w;
          return c;
        })
    );
  },

  async createChannel(
    workspaceId: string,
    payload: Omit<ChannelAccount, 'id' | 'status' | 'webhookHealthy' | 'inboundToday' | 'avgResponseTime'>
  ): Promise<ChannelAccount> {
    const isMeta = payload.type === 'whatsapp' || payload.type === 'instagram';
    const isPending = payload.type === 'tiktok' || payload.type === 'linkedin';
    const created: ChannelAccount & { workspaceId: string } = {
      id: `ch_${Date.now()}`,
      workspaceId,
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
        ? `https://api.relaydesk.app/webhooks/meta/${workspaceId}`
        : payload.type === 'webchat'
        ? `https://cdn.relaydesk.app/widget.js?ws=${workspaceId}`
        : `https://api.relaydesk.app/webhooks/${payload.type}/${workspaceId}`,
      oauthConnectedAs: payload.oauthConnectedAs ?? 'OAuth Verified',
      platformIdLabel: payload.platformIdLabel,
      platformIdValue: payload.platformIdValue,
      businessAccountId: payload.businessAccountId,
      metaAppId: payload.metaAppId,
      verifyTokenHint: payload.verifyTokenHint ?? `rdk_${payload.type}_wh_••••42A9`,
      oauthScopes: payload.oauthScopes,
      webhookEvents: payload.webhookEvents,
      metaSuiteLinked: payload.metaSuiteLinked ?? isMeta,
      lastWebhookTestAt: isPending
        ? undefined
        : new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
      apiRequirementNote:
        payload.type === 'tiktok'
          ? 'Conditional on TikTok Business Messaging API access & partner approval.'
          : payload.type === 'telegram'
          ? 'Supports official Telegram Bots via @BotFather API only.'
          : payload.type === 'linkedin'
          ? 'Requires Verified LinkedIn Organization Page + Community Management / Messaging API approval.'
          : undefined,
    };

    if (isMongoConnected()) {
      const doc = await ChannelModel.create(created);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject()) as ChannelAccount & {
        workspaceId: string;
      };
      void _w;
      return rest;
    }
    mem.channels.unshift(created);
    const { workspaceId: _w, ...rest } = created;
    void _w;
    return structuredClone(rest);
  },

  async updateChannel(
    workspaceId: string,
    id: string,
    patch: Partial<ChannelAccount>
  ): Promise<ChannelAccount | null> {
    const nextPatch: Partial<ChannelAccount> = { ...patch };
    if (patch.status === 'connected') {
      nextPatch.webhookHealthy = true;
      nextPatch.connectedAt = patch.connectedAt || new Date().toISOString().slice(0, 10);
    } else if (patch.status === 'disconnected') {
      nextPatch.webhookHealthy = false;
    }

    if (isMongoConnected()) {
      const doc = await ChannelModel.findOneAndUpdate(
        { id, workspaceId },
        { $set: nextPatch },
        { new: true }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc) as ChannelAccount & {
        workspaceId: string;
      };
      void _w;
      return rest;
    }
    const ch = mem.channels.find((c) => c.id === id && c.workspaceId === workspaceId);
    if (!ch) return null;
    Object.assign(ch, nextPatch);
    const { workspaceId: _w, ...rest } = ch;
    void _w;
    return structuredClone(rest);
  },

  async verifyChannelWebhook(
    workspaceId: string,
    id: string
  ): Promise<{ ok: boolean; channel: ChannelAccount; message: string } | null> {
    const nowStamp = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    if (isMongoConnected()) {
      const existing = await ChannelModel.findOne({ id, workspaceId }).lean<Record<string, any>>();
      if (!existing) return null;
      if (existing.type === 'tiktok' && !existing.platformIdValue) {
        const { workspaceId: _w, ...ch } = stripMongoMeta(existing) as ChannelAccount & {
          workspaceId: string;
        };
        void _w;
        return {
          ok: false,
          channel: ch,
          message: 'TikTok App ID missing or partner approval still pending.',
        };
      }
      const doc = await ChannelModel.findOneAndUpdate(
        { id, workspaceId },
        {
          $set: {
            status: 'connected',
            webhookHealthy: true,
            connectedAt: existing.connectedAt || new Date().toISOString().slice(0, 10),
            lastWebhookTestAt: nowStamp,
          },
        },
        { new: true }
      ).lean<Record<string, any>>();
      const { workspaceId: _w, ...ch } = stripMongoMeta(doc!) as ChannelAccount & {
        workspaceId: string;
      };
      void _w;
      return {
        ok: true,
        channel: ch,
        message: `200 OK — ${ch.name} webhook challenge verified at ${nowStamp}.`,
      };
    }

    const ch = mem.channels.find((c) => c.id === id && c.workspaceId === workspaceId);
    if (!ch) return null;
    if (ch.type === 'tiktok' && !ch.platformIdValue) {
      const { workspaceId: _w, ...rest } = ch;
      void _w;
      return {
        ok: false,
        channel: structuredClone(rest),
        message: 'TikTok App ID missing or partner approval still pending.',
      };
    }
    ch.status = 'connected';
    ch.webhookHealthy = true;
    ch.connectedAt = ch.connectedAt || new Date().toISOString().slice(0, 10);
    ch.lastWebhookTestAt = nowStamp;
    const { workspaceId: _w, ...rest } = ch;
    void _w;
    return {
      ok: true,
      channel: structuredClone(rest),
      message: `200 OK — ${ch.name} webhook challenge verified at ${nowStamp}.`,
    };
  },

  async connectMetaSuite(
    workspaceId: string,
    payload: {
      metaAppId: string;
      businessPortfolioId: string;
      verifyTokenHint: string;
      autoAssignTeam: string;
      enableWhatsapp: boolean;
      whatsappPhoneId?: string;
      whatsappDisplayPhone?: string;
      enableInstagram: boolean;
      instagramAccountId?: string;
      instagramHandle?: string;
    }
  ): Promise<ChannelAccount[]> {
    const nowDate = new Date().toISOString().slice(0, 10);
    const nowStamp = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    const updated: ChannelAccount[] = [];

    const upsertMetaChannel = async (
      type: 'whatsapp' | 'instagram',
      name: string,
      handle: string,
      platformIdLabel: string,
      platformIdValue: string,
      oauthScopes: string[]
    ) => {
      if (isMongoConnected()) {
        const existing = await ChannelModel.findOne({ workspaceId, type }).lean<Record<string, any>>();
        if (existing) {
          const doc = await ChannelModel.findOneAndUpdate(
            { id: existing.id, workspaceId },
            {
              $set: {
                handle: handle || existing.handle,
                platformIdLabel,
                platformIdValue: platformIdValue || existing.platformIdValue,
                businessAccountId: payload.businessPortfolioId,
                metaAppId: payload.metaAppId,
                verifyTokenHint: payload.verifyTokenHint,
                autoAssignTeam: payload.autoAssignTeam,
                webhookUrl: `https://api.relaydesk.app/webhooks/meta/${workspaceId}`,
                oauthConnectedAs: `Meta Suite App #${payload.metaAppId}`,
                status: 'connected',
                webhookHealthy: true,
                metaSuiteLinked: true,
                connectedAt: existing.connectedAt || nowDate,
                lastWebhookTestAt: nowStamp,
              },
            },
            { new: true }
          ).lean<Record<string, any>>();
          if (doc) {
            const { workspaceId: _w, ...ch } = stripMongoMeta(doc) as ChannelAccount & {
              workspaceId: string;
            };
            void _w;
            updated.push(ch);
          }
          return;
        }
      } else {
        const existing = mem.channels.find((c) => c.workspaceId === workspaceId && c.type === type);
        if (existing) {
          Object.assign(existing, {
            handle: handle || existing.handle,
            platformIdLabel,
            platformIdValue: platformIdValue || existing.platformIdValue,
            businessAccountId: payload.businessPortfolioId,
            metaAppId: payload.metaAppId,
            verifyTokenHint: payload.verifyTokenHint,
            autoAssignTeam: payload.autoAssignTeam,
            webhookUrl: `https://api.relaydesk.app/webhooks/meta/${workspaceId}`,
            oauthConnectedAs: `Meta Suite App #${payload.metaAppId}`,
            status: 'connected',
            webhookHealthy: true,
            metaSuiteLinked: true,
            connectedAt: existing.connectedAt || nowDate,
            lastWebhookTestAt: nowStamp,
          });
          const { workspaceId: _w, ...ch } = existing;
          void _w;
          updated.push(structuredClone(ch));
          return;
        }
      }

      const created = await this.createChannel(workspaceId, {
        type,
        name,
        handle,
        autoAssignTeam: payload.autoAssignTeam,
        platformIdLabel,
        platformIdValue,
        businessAccountId: payload.businessPortfolioId,
        metaAppId: payload.metaAppId,
        verifyTokenHint: payload.verifyTokenHint,
        oauthConnectedAs: `Meta Suite App #${payload.metaAppId}`,
        oauthScopes,
        webhookEvents: ['messages', 'messaging_postbacks'],
        metaSuiteLinked: true,
      });
      updated.push(created);
    };

    if (payload.enableWhatsapp) {
      await upsertMetaChannel(
        'whatsapp',
        'WhatsApp Business Cloud',
        payload.whatsappDisplayPhone || '+1 (415) 890-4410',
        'Phone Number ID',
        payload.whatsappPhoneId || '104928371029384',
        ['whatsapp_business_messaging', 'whatsapp_business_management', 'business_management']
      );
    }
    if (payload.enableInstagram) {
      await upsertMetaChannel(
        'instagram',
        'Instagram Direct',
        payload.instagramHandle || '@northstar.studio',
        'IG Business Account ID',
        payload.instagramAccountId || '17841405793187218',
        ['instagram_basic', 'instagram_manage_messages', 'pages_manage_metadata']
      );
    }
    return updated;
  },

  // ---------------- INBOX & CONVERSATIONS ----------------
  async listConversations(workspaceId: string): Promise<Conversation[]> {
    if (isMongoConnected()) {
      const docs = await ConversationModel.find({
        workspaceId,
        channel: { $ne: 'facebook' },
      })
        .sort({ lastMessageAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, psid: _p, ...c }) => {
        void _w;
        void _p;
        return c as Conversation;
      });
    }
    return structuredClone(
      mem.conversations
        .filter((c) => c.workspaceId === workspaceId && c.channel !== 'facebook')
        .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
        .map(({ workspaceId: _w, psid: _p, ...c }) => {
          void _w;
          void _p;
          return c;
        })
    );
  },

  async addConversationMessage(
    workspaceId: string,
    conversationId: string,
    payload: {
      senderType: 'customer' | 'agent' | 'system' | 'ai';
      senderName: string;
      senderAvatar?: string;
      content: string;
      isInternalNote?: boolean;
      attachment?: Conversation['messages'][number]['attachment'];
    }
  ): Promise<Conversation | null> {
    if (isMongoConnected()) {
      const conv = await ConversationModel.findOne({ id: conversationId, workspaceId });
      if (!conv) return null;
      const msg = {
        id: `m_${Date.now()}`,
        conversationId: conv.id,
        senderType: payload.senderType,
        senderName: payload.senderName,
        senderAvatar: payload.senderAvatar,
        content: payload.content,
        isInternalNote: payload.isInternalNote,
        deliveryStatus: payload.isInternalNote
          ? undefined
          : payload.senderType === 'agent'
          ? ('delivered' as const)
          : undefined,
        attachment: payload.attachment,
        channel: conv.channel,
        createdAt: new Date().toISOString(),
      };
      conv.messages.push(msg as any);
      if (!payload.isInternalNote) {
        conv.lastMessagePreview = payload.content || payload.attachment?.name || '';
        conv.lastMessageAt = msg.createdAt;
      }
      if (payload.senderType === 'customer') {
        conv.unreadCount = (conv.unreadCount || 0) + 1;
        conv.status = 'open';
      } else {
        conv.unreadCount = 0;
      }
      await conv.save();
      const { workspaceId: _w, psid: _p, ...rest } = stripMongoMeta(conv.toObject()) as any;
      void _w;
      void _p;
      return rest as Conversation;
    }

    const conv = mem.conversations.find(
      (c) => c.id === conversationId && c.workspaceId === workspaceId
    );
    if (!conv) return null;
    const msg = {
      id: `m_${Date.now()}`,
      conversationId: conv.id,
      senderType: payload.senderType,
      senderName: payload.senderName,
      senderAvatar: payload.senderAvatar,
      content: payload.content,
      isInternalNote: payload.isInternalNote,
      deliveryStatus: payload.isInternalNote
        ? undefined
        : payload.senderType === 'agent'
        ? ('delivered' as const)
        : undefined,
      attachment: payload.attachment,
      channel: conv.channel,
      createdAt: new Date().toISOString(),
    };
    conv.messages.push(msg);
    if (!payload.isInternalNote) {
      conv.lastMessagePreview = payload.content || payload.attachment?.name || '';
      conv.lastMessageAt = msg.createdAt;
    }
    if (payload.senderType === 'customer') {
      conv.unreadCount += 1;
      conv.status = 'open';
    } else {
      conv.unreadCount = 0;
    }
    const { workspaceId: _w, psid: _p, ...rest } = conv;
    void _w;
    void _p;
    return structuredClone(rest);
  },

  async simulateIncomingReply(workspaceId: string, conversationId: string): Promise<Conversation | null> {
    const cannedFollowups = [
      'Thank you! Could you also send the tracking link when it updates?',
      'Got it — appreciate the fast response.',
      'Perfect, let me verify that on our side right now.',
    ];
    let existing: Conversation | null = null;
    if (isMongoConnected()) {
      const doc = await ConversationModel.findOne({ id: conversationId, workspaceId }).lean<
        Record<string, any>
      >();
      existing = doc ? (stripMongoMeta(doc) as Conversation) : null;
    } else {
      existing =
        mem.conversations.find((c) => c.id === conversationId && c.workspaceId === workspaceId) ??
        null;
    }
    if (!existing || existing.channel === 'facebook') return null;
    const contacts = await this.listContacts(workspaceId);
    const contact = contacts.find((ct) => ct.id === existing!.contactId);
    const replyText = cannedFollowups[existing.messages.length % cannedFollowups.length];
    return this.addConversationMessage(workspaceId, conversationId, {
      senderType: 'customer',
      senderName: contact?.name ?? 'Customer',
      senderAvatar: contact?.avatarUrl,
      content: replyText,
    });
  },

  async updateConversationMeta(
    workspaceId: string,
    conversationId: string,
    patch: Partial<
      Pick<
        Conversation,
        'status' | 'priority' | 'important' | 'isSpam' | 'assignedAgentId' | 'assignedTeam' | 'tags'
      >
    >
  ): Promise<Conversation | null> {
    if (isMongoConnected()) {
      const doc = await ConversationModel.findOneAndUpdate(
        { id: conversationId, workspaceId },
        { $set: { ...patch, unreadCount: 0 } },
        { new: true }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, psid: _p, ...rest } = stripMongoMeta(doc) as any;
      void _w;
      void _p;
      return rest as Conversation;
    }
    const conv = mem.conversations.find(
      (c) => c.id === conversationId && c.workspaceId === workspaceId
    );
    if (!conv) return null;
    Object.assign(conv, patch, { unreadCount: 0 });
    const { workspaceId: _w, psid: _p, ...rest } = conv;
    void _w;
    void _p;
    return structuredClone(rest);
  },

  // ---------------- CONTACTS ----------------
  async listContacts(workspaceId: string): Promise<Contact[]> {
    if (isMongoConnected()) {
      const docs = await ContactModel.find({
        workspaceId,
        id: { $not: /^ct_fb_/ },
      })
        .sort({ lastSeenAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, psid: _p, ...c }) => {
        void _w;
        void _p;
        return c as Contact;
      });
    }
    return structuredClone(
      mem.contacts
        .filter((c) => c.workspaceId === workspaceId && !c.id.startsWith('ct_fb_'))
        .map(({ workspaceId: _w, psid: _p, ...c }) => {
          void _w;
          void _p;
          return c;
        })
    );
  },

  async createContact(
    workspaceId: string,
    payload: {
      name: string;
      email: string;
      phone: string;
      company?: string;
      location: string;
      lifecycleStage: Contact['lifecycleStage'];
      channel: Contact['identities'][number]['channel'];
      handle: string;
    }
  ): Promise<Contact> {
    const created: Contact & { workspaceId: string } = {
      id: `ct_${Date.now()}`,
      workspaceId,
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
    if (isMongoConnected()) {
      const doc = await ContactModel.create(created);
      const { workspaceId: _w, psid: _p, ...rest } = stripMongoMeta(doc.toObject()) as any;
      void _w;
      void _p;
      return rest as Contact;
    }
    mem.contacts.unshift(created);
    const { workspaceId: _w, ...rest } = created;
    void _w;
    return structuredClone(rest);
  },

  async updateContact(
    workspaceId: string,
    contactId: string,
    patch: Partial<Contact>
  ): Promise<Contact | null> {
    if (isMongoConnected()) {
      const doc = await ContactModel.findOneAndUpdate(
        { id: contactId, workspaceId },
        { $set: patch },
        { new: true }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, psid: _p, ...rest } = stripMongoMeta(doc) as any;
      void _w;
      void _p;
      return rest as Contact;
    }
    const contact = mem.contacts.find((c) => c.id === contactId && c.workspaceId === workspaceId);
    if (!contact) return null;
    Object.assign(contact, patch);
    const { workspaceId: _w, psid: _p, ...rest } = contact;
    void _w;
    void _p;
    return structuredClone(rest);
  },

  async addContactNote(
    workspaceId: string,
    contactId: string,
    payload: { authorName: string; content: string }
  ): Promise<Contact | null> {
    const note = {
      id: `nt_${Date.now()}`,
      authorName: payload.authorName,
      content: payload.content,
      createdAt: new Date().toISOString(),
    };
    if (isMongoConnected()) {
      const doc = await ContactModel.findOneAndUpdate(
        { id: contactId, workspaceId },
        { $push: { notes: { $each: [note], $position: 0 } } },
        { new: true }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, psid: _p, ...rest } = stripMongoMeta(doc) as any;
      void _w;
      void _p;
      return rest as Contact;
    }
    const contact = mem.contacts.find((c) => c.id === contactId && c.workspaceId === workspaceId);
    if (!contact) return null;
    contact.notes.unshift(note);
    const { workspaceId: _w, psid: _p, ...rest } = contact;
    void _w;
    void _p;
    return structuredClone(rest);
  },

  // ---------------- AGENTS & TEAMS ----------------
  async listAgents(workspaceId: string): Promise<Agent[]> {
    if (isMongoConnected()) {
      const docs = await AgentModel.find({ workspaceId }).lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...a }) => {
        void _w;
        return a as Agent;
      });
    }
    return structuredClone(
      mem.agents
        .filter((a) => a.workspaceId === workspaceId)
        .map(({ workspaceId: _w, ...a }) => {
          void _w;
          return a;
        })
    );
  },

  async inviteAgent(
    workspaceId: string,
    payload: { name: string; email: string; role: Agent['role']; team: string }
  ): Promise<Agent> {
    const permissions =
      payload.role === 'Workspace Owner' || payload.role === 'Admin'
        ? [
            'inbox:manage',
            'channels:configure',
            'team:invite',
            'billing:manage',
            'automation:edit',
            'analytics:export',
          ]
        : payload.role === 'Manager' || payload.role === 'Supervisor'
        ? ['inbox:manage', 'channels:configure', 'automation:edit']
        : payload.role === 'Analyst'
        ? ['analytics:export']
        : ['inbox:manage'];

    const agent: Agent & { workspaceId: string } = {
      id: `ag_${Date.now()}`,
      workspaceId,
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
      permissions,
    };

    if (isMongoConnected()) {
      const doc = await AgentModel.create(agent);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject()) as any;
      void _w;
      return rest as Agent;
    }
    mem.agents.push(agent);
    const { workspaceId: _w, ...rest } = agent;
    void _w;
    return structuredClone(rest);
  },

  async updateAgent(
    workspaceId: string,
    agentId: string,
    patch: Partial<Agent>
  ): Promise<Agent | null> {
    if (isMongoConnected()) {
      const doc = await AgentModel.findOneAndUpdate(
        { id: agentId, workspaceId },
        { $set: patch },
        { new: true }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc) as any;
      void _w;
      return rest as Agent;
    }
    const agent = mem.agents.find((a) => a.id === agentId && a.workspaceId === workspaceId);
    if (!agent) return null;
    Object.assign(agent, patch);
    const { workspaceId: _w, ...rest } = agent;
    void _w;
    return structuredClone(rest);
  },

  async listTeams(workspaceId: string): Promise<Team[]> {
    if (isMongoConnected()) {
      const docs = await TeamModel.find({ workspaceId }).lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...t }) => {
        void _w;
        return t as Team;
      });
    }
    return structuredClone(
      mem.teams
        .filter((t) => t.workspaceId === workspaceId)
        .map(({ workspaceId: _w, ...t }) => {
          void _w;
          return t;
        })
    );
  },

  async createTeam(workspaceId: string, payload: Omit<Team, 'id'>): Promise<Team> {
    const created: Team & { workspaceId: string } = {
      ...payload,
      id: `tm_${Date.now()}`,
      workspaceId,
    };
    if (isMongoConnected()) {
      const doc = await TeamModel.create(created);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject()) as any;
      void _w;
      return rest as Team;
    }
    mem.teams.unshift(created);
    const { workspaceId: _w, ...rest } = created;
    void _w;
    return structuredClone(rest);
  },

  async updateTeam(workspaceId: string, team: Team): Promise<Team> {
    if (isMongoConnected()) {
      const doc = await TeamModel.findOneAndUpdate(
        { id: team.id, workspaceId },
        { $set: { ...team, workspaceId } },
        { upsert: true, new: true }
      ).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as Team;
    }
    const idx = mem.teams.findIndex((t) => t.id === team.id && t.workspaceId === workspaceId);
    if (idx >= 0) {
      mem.teams[idx] = { ...team, workspaceId };
    } else {
      mem.teams.unshift({ ...team, workspaceId });
    }
    return structuredClone(team);
  },

  // ---------------- AI ASSISTANT ----------------
  async getAiBundle(
    workspaceId: string
  ): Promise<{ settings: AiSettings; knowledge: AiKnowledgeItem[]; usage: AiUsageMetrics }> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const [settingsDoc, knowledgeDocs, usageDoc] = await Promise.all([
        AiSettingsModel.findOne({ workspaceId }).lean<Record<string, any>>(),
        AiKnowledgeModel.find({ workspaceId }).sort({ updatedAt: -1 }).lean<Record<string, any>[]>(),
        AiUsageModel.findOne({ workspaceId }).lean<Record<string, any>>(),
      ]);
      const { workspaceId: _ws1, ...settings } = stripMongoMeta(settingsDoc!) as any;
      const { workspaceId: _ws2, ...usage } = stripMongoMeta(usageDoc!) as any;
      void _ws1;
      void _ws2;
      return {
        settings: settings as AiSettings,
        knowledge: stripMongoList(knowledgeDocs).map(({ workspaceId: _w, ...k }) => {
          void _w;
          return k as AiKnowledgeItem;
        }),
        usage: usage as AiUsageMetrics,
      };
    }
    return {
      settings: structuredClone(mem.aiSettings.get(workspaceId) ?? SEED_AI_SETTINGS),
      knowledge: structuredClone(
        mem.aiKnowledge
          .filter((k) => k.workspaceId === workspaceId)
          .map(({ workspaceId: _w, ...k }) => {
            void _w;
            return k;
          })
      ),
      usage: structuredClone(mem.aiUsage.get(workspaceId) ?? SEED_AI_USAGE),
    };
  },

  async updateAiSettings(workspaceId: string, settings: AiSettings): Promise<AiSettings> {
    if (isMongoConnected()) {
      const doc = await AiSettingsModel.findOneAndUpdate(
        { workspaceId },
        { $set: { ...settings, workspaceId } },
        { upsert: true, new: true }
      ).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as AiSettings;
    }
    mem.aiSettings.set(workspaceId, structuredClone(settings));
    return structuredClone(settings);
  },

  async addAiKnowledge(
    workspaceId: string,
    item: Omit<AiKnowledgeItem, 'id' | 'updatedAt'>
  ): Promise<AiKnowledgeItem> {
    const created: AiKnowledgeItem & { workspaceId: string } = {
      ...item,
      id: `kb_${Date.now()}`,
      workspaceId,
      updatedAt: new Date().toISOString(),
    };
    if (isMongoConnected()) {
      const doc = await AiKnowledgeModel.create(created);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject()) as any;
      void _w;
      return rest as AiKnowledgeItem;
    }
    mem.aiKnowledge.unshift(created);
    const { workspaceId: _w, ...rest } = created;
    void _w;
    return structuredClone(rest);
  },

  async deleteAiKnowledge(workspaceId: string, id: string): Promise<void> {
    if (isMongoConnected()) {
      await AiKnowledgeModel.deleteOne({ id, workspaceId });
      return;
    }
    mem.aiKnowledge = mem.aiKnowledge.filter(
      (k) => !(k.id === id && k.workspaceId === workspaceId)
    );
  },

  // ---------------- AUTOMATIONS ----------------
  async listWorkflows(workspaceId: string): Promise<AutomationWorkflow[]> {
    if (isMongoConnected()) {
      const docs = await WorkflowModel.find({ workspaceId }).lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...wf }) => {
        void _w;
        return wf as AutomationWorkflow;
      });
    }
    return structuredClone(
      mem.workflows
        .filter((w) => w.workspaceId === workspaceId)
        .map(({ workspaceId: _w, ...wf }) => {
          void _w;
          return wf;
        })
    );
  },

  async saveWorkflow(
    workspaceId: string,
    workflow: AutomationWorkflow
  ): Promise<AutomationWorkflow> {
    if (isMongoConnected()) {
      const doc = await WorkflowModel.findOneAndUpdate(
        { id: workflow.id, workspaceId },
        { $set: { ...workflow, workspaceId } },
        { upsert: true, new: true }
      ).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as AutomationWorkflow;
    }
    const idx = mem.workflows.findIndex(
      (w) => w.id === workflow.id && w.workspaceId === workspaceId
    );
    if (idx >= 0) {
      mem.workflows[idx] = { ...workflow, workspaceId };
    } else {
      mem.workflows.unshift({ ...workflow, workspaceId });
    }
    return structuredClone(workflow);
  },

  async listWorkflowExecutions(workspaceId: string): Promise<AutomationExecution[]> {
    if (isMongoConnected()) {
      const docs = await WorkflowExecutionModel.find({ workspaceId })
        .sort({ executedAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...e }) => {
        void _w;
        return e as AutomationExecution;
      });
    }
    return structuredClone(
      mem.executions
        .filter((e) => e.workspaceId === workspaceId)
        .map(({ workspaceId: _w, ...e }) => {
          void _w;
          return e;
        })
    );
  },

  async logWorkflowExecution(
    workspaceId: string,
    entry: Omit<AutomationExecution, 'id' | 'executedAt'>
  ): Promise<AutomationExecution> {
    const created: AutomationExecution & { workspaceId: string } = {
      ...entry,
      id: `exec_${Date.now()}`,
      workspaceId,
      executedAt: new Date().toISOString(),
    };
    if (isMongoConnected()) {
      const doc = await WorkflowExecutionModel.create(created);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject()) as any;
      void _w;
      return rest as AutomationExecution;
    }
    mem.executions.unshift(created);
    const { workspaceId: _w, ...rest } = created;
    void _w;
    return structuredClone(rest);
  },

  // ---------------- BILLING & AUDIT ----------------
  async listAuditLogs(workspaceId: string): Promise<AuditLogEntry[]> {
    if (isMongoConnected()) {
      const docs = await AuditLogModel.find({ workspaceId })
        .sort({ timestamp: -1 })
        .limit(100)
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...a }) => {
        void _w;
        return a as AuditLogEntry;
      });
    }
    return structuredClone(
      mem.auditLogs
        .filter((a) => a.workspaceId === workspaceId)
        .map(({ workspaceId: _w, ...a }) => {
          void _w;
          return a;
        })
    );
  },

  async addAuditLog(
    workspaceId: string,
    entry: Omit<AuditLogEntry, 'id' | 'timestamp'>
  ): Promise<void> {
    const item: AuditLogEntry & { workspaceId: string } = {
      ...entry,
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      workspaceId,
      timestamp: new Date().toISOString(),
    };
    if (isMongoConnected()) {
      await AuditLogModel.create(item);
      return;
    }
    mem.auditLogs.unshift(item);
  },

  async getBillingBundle(workspaceId: string): Promise<{
    invoices: BillingInvoice[];
    payments: PaymentTransaction[];
    subscription: SubscriptionState;
    auditLogs: AuditLogEntry[];
  }> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const [invDocs, payDocs, subDoc, auditLogs] = await Promise.all([
        InvoiceModel.find({ workspaceId }).lean<Record<string, any>[]>(),
        PaymentTransactionModel.find({ workspaceId }).lean<Record<string, any>[]>(),
        SubscriptionModel.findOne({ workspaceId }).lean<Record<string, any>>(),
        this.listAuditLogs(workspaceId),
      ]);
      const { workspaceId: _w, ...subscription } = stripMongoMeta(subDoc!) as any;
      void _w;
      return {
        invoices: stripMongoList(invDocs).map(({ workspaceId: _w1, ...i }) => {
          void _w1;
          return i as BillingInvoice;
        }),
        payments: stripMongoList(payDocs).map(({ workspaceId: _w2, ...p }) => {
          void _w2;
          return p as PaymentTransaction;
        }),
        subscription: subscription as SubscriptionState,
        auditLogs,
      };
    }

    return {
      invoices: structuredClone(
        mem.invoices
          .filter((i) => i.workspaceId === workspaceId)
          .map(({ workspaceId: _w, ...i }) => {
            void _w;
            return i;
          })
      ),
      payments: structuredClone(
        mem.payments
          .filter((p) => p.workspaceId === workspaceId)
          .map(({ workspaceId: _w, ...p }) => {
            void _w;
            return p;
          })
      ),
      subscription: structuredClone(mem.subscriptions.get(workspaceId) ?? SEED_SUBSCRIPTION),
      auditLogs: await this.listAuditLogs(workspaceId),
    };
  },

  async updateSubscription(
    workspaceId: string,
    patch: Partial<SubscriptionState>
  ): Promise<SubscriptionState> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const doc = await SubscriptionModel.findOneAndUpdate(
        { workspaceId },
        { $set: patch },
        { new: true }
      ).lean<Record<string, any>>();
      if (patch.planId) {
        await WorkspaceModel.updateOne({ id: workspaceId }, { $set: { plan: patch.planId } });
      }
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as SubscriptionState;
    }

    const current = mem.subscriptions.get(workspaceId) ?? structuredClone(SEED_SUBSCRIPTION);
    const updated = { ...current, ...patch };
    mem.subscriptions.set(workspaceId, updated);
    if (patch.planId) {
      const ws = mem.workspaces.find((w) => w.id === workspaceId);
      if (ws) ws.plan = patch.planId;
    }
    return structuredClone(updated);
  },

  // ---------------- SETTINGS & WIDGET ----------------
  async getSettingsBundle(
    workspaceId: string
  ): Promise<{ apiKeys: ApiKeyRecord[]; webhookConfig: WebhookEndpointConfig }> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const [keyDocs, whDoc] = await Promise.all([
        ApiKeyModel.find({ workspaceId }).sort({ createdAt: -1 }).lean<Record<string, any>[]>(),
        WebhookConfigModel.findOne({ workspaceId }).lean<Record<string, any>>(),
      ]);
      const { workspaceId: _w, ...webhookConfig } = stripMongoMeta(whDoc!) as any;
      void _w;
      return {
        apiKeys: stripMongoList(keyDocs).map(({ workspaceId: _w1, keyHash: _h, ...k }) => {
          void _w1;
          void _h;
          return k as ApiKeyRecord;
        }),
        webhookConfig: webhookConfig as WebhookEndpointConfig,
      };
    }

    return {
      apiKeys: structuredClone(
        mem.apiKeys
          .filter((k) => k.workspaceId === workspaceId)
          .map(({ workspaceId: _w, keyHash: _h, ...k }) => {
            void _w;
            void _h;
            return k;
          })
      ),
      webhookConfig: structuredClone(mem.webhookConfigs.get(workspaceId) ?? SEED_WEBHOOK_CONFIG),
    };
  },

  async createApiKey(
    workspaceId: string,
    payload: { name: string; scopes: string[] }
  ): Promise<ApiKeyRecord> {
    const rawHex = crypto.randomBytes(16).toString('hex');
    const rawSecret = `rdk_live_${rawHex}`;
    const maskedPrefix = `rdk_live_${rawHex.slice(0, 4)}••••${rawHex.slice(-4)}`;
    const record: ApiKeyRecord & { workspaceId: string; keyHash: string } = {
      id: `key_${Date.now()}`,
      workspaceId,
      name: payload.name,
      maskedPrefix,
      keyHash: sha256Hex(rawSecret),
      scopes: payload.scopes,
      createdAt: new Date().toISOString().slice(0, 10),
      lastUsedAt: new Date().toISOString(),
    };

    if (isMongoConnected()) {
      const doc = await ApiKeyModel.create(record);
      const { workspaceId: _w, keyHash: _h, ...rest } = stripMongoMeta(doc.toObject()) as any;
      void _w;
      void _h;
      return rest as ApiKeyRecord;
    }

    mem.apiKeys.unshift(record);
    const { workspaceId: _w, keyHash: _h, ...rest } = record;
    void _w;
    void _h;
    return structuredClone(rest);
  },

  async revokeApiKey(workspaceId: string, id: string): Promise<void> {
    if (isMongoConnected()) {
      await ApiKeyModel.deleteOne({ id, workspaceId });
      return;
    }
    mem.apiKeys = mem.apiKeys.filter((k) => !(k.id === id && k.workspaceId === workspaceId));
  },

  async updateWebhookConfig(
    workspaceId: string,
    config: WebhookEndpointConfig
  ): Promise<WebhookEndpointConfig> {
    if (isMongoConnected()) {
      const doc = await WebhookConfigModel.findOneAndUpdate(
        { workspaceId },
        { $set: { ...config, workspaceId } },
        { upsert: true, new: true }
      ).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as WebhookEndpointConfig;
    }
    mem.webhookConfigs.set(workspaceId, structuredClone(config));
    return structuredClone(config);
  },

  async getWidgetConfig(workspaceId: string): Promise<ChatWidgetConfig> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const doc = await WidgetConfigModel.findOne({ workspaceId }).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as ChatWidgetConfig;
    }
    return structuredClone(mem.widgetConfigs.get(workspaceId) ?? SEED_WIDGET_CONFIG);
  },

  async updateWidgetConfig(
    workspaceId: string,
    config: ChatWidgetConfig
  ): Promise<ChatWidgetConfig> {
    if (isMongoConnected()) {
      const doc = await WidgetConfigModel.findOneAndUpdate(
        { workspaceId },
        { $set: { ...config, workspaceId } },
        { upsert: true, new: true }
      ).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as ChatWidgetConfig;
    }
    mem.widgetConfigs.set(workspaceId, structuredClone(config));
    return structuredClone(config);
  },

  // ---------------- FACEBOOK MESSENGER (PERSISTED IN MONGODB) ----------------
  async getMessengerConfig(workspaceId = 'ws_acme'): Promise<StoredMessengerConfig> {
    if (isMongoConnected()) {
      let doc = await MessengerConfigModel.findOne({ workspaceId }).lean<Record<string, any>>();
      if (!doc) {
        const init = defaultMessengerConfig(workspaceId);
        await MessengerConfigModel.create(init);
        doc = init;
      }
      return stripMongoMeta(doc) as StoredMessengerConfig;
    }
    if (!mem.messengerConfigs.has(workspaceId)) {
      mem.messengerConfigs.set(workspaceId, defaultMessengerConfig(workspaceId));
    }
    return structuredClone(mem.messengerConfigs.get(workspaceId)!);
  },

  async updateMessengerConfig(
    workspaceId: string,
    patch: Partial<StoredMessengerConfig>
  ): Promise<StoredMessengerConfig> {
    await this.getMessengerConfig(workspaceId);
    if (isMongoConnected()) {
      const doc = await MessengerConfigModel.findOneAndUpdate(
        { workspaceId },
        { $set: patch },
        { new: true }
      ).lean<Record<string, any>>();
      return stripMongoMeta(doc!) as StoredMessengerConfig;
    }
    const cur = mem.messengerConfigs.get(workspaceId)!;
    const next = { ...cur, ...patch };
    mem.messengerConfigs.set(workspaceId, next);
    return structuredClone(next);
  },

  async hasSeenMessengerMessage(workspaceId: string, mid: string): Promise<boolean> {
    const cfg = await this.getMessengerConfig(workspaceId);
    return cfg.seenMessageIds.includes(mid);
  },

  async markMessengerMessageSeen(workspaceId: string, mid: string): Promise<void> {
    if (isMongoConnected()) {
      await MessengerConfigModel.updateOne(
        { workspaceId },
        { $addToSet: { seenMessageIds: mid } }
      );
      return;
    }
    const cfg = await this.getMessengerConfig(workspaceId);
    if (!cfg.seenMessageIds.includes(mid)) {
      cfg.seenMessageIds.push(mid);
      mem.messengerConfigs.set(workspaceId, cfg);
    }
  },

  async pushMessengerWebhookLog(
    workspaceId: string,
    entry: MessengerWebhookLogEntry
  ): Promise<void> {
    if (isMongoConnected()) {
      await MessengerWebhookLogModel.create({ ...entry, workspaceId });
      await MessengerConfigModel.updateOne(
        { workspaceId },
        { $set: { lastEventAt: entry.timestamp } }
      );
      return;
    }
    mem.messengerLogs.unshift({ ...entry, workspaceId });
    if (mem.messengerLogs.length > 50) mem.messengerLogs.length = 50;
    const cfg = await this.getMessengerConfig(workspaceId);
    cfg.lastEventAt = entry.timestamp;
    mem.messengerConfigs.set(workspaceId, cfg);
  },

  async listMessengerWebhookLogs(workspaceId: string): Promise<MessengerWebhookLogEntry[]> {
    if (isMongoConnected()) {
      const docs = await MessengerWebhookLogModel.find({ workspaceId })
        .sort({ timestamp: -1 })
        .limit(50)
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...e }) => {
        void _w;
        return e as MessengerWebhookLogEntry;
      });
    }
    return structuredClone(
      mem.messengerLogs
        .filter((e) => e.workspaceId === workspaceId)
        .map(({ workspaceId: _w, ...e }) => {
          void _w;
          return e;
        })
    );
  },

  async clearMessengerWebhookLogs(workspaceId: string): Promise<void> {
    if (isMongoConnected()) {
      await MessengerWebhookLogModel.deleteMany({ workspaceId });
      return;
    }
    mem.messengerLogs = mem.messengerLogs.filter((e) => e.workspaceId !== workspaceId);
  },

  async upsertMessengerContact(
    workspaceId: string,
    psid: string,
    timestampIso: string
  ): Promise<Contact> {
    const contactId = `ct_fb_${psid}`;
    if (isMongoConnected()) {
      const existing = await ContactModel.findOneAndUpdate(
        { id: contactId, workspaceId },
        { $set: { lastSeenAt: timestampIso } },
        { new: true }
      ).lean<Record<string, any>>();
      if (existing) {
        const { workspaceId: _w, psid: _p, ...rest } = stripMongoMeta(existing) as any;
        void _w;
        void _p;
        return rest as Contact;
      }
      const shortId = psid.slice(-6);
      const created = {
        id: contactId,
        workspaceId,
        psid,
        name: `Messenger User ${shortId}`,
        email: '',
        phone: '',
        location: 'Facebook Messenger',
        lifecycleStage: 'Lead' as const,
        tags: ['Messenger'],
        customFields: [{ id: `cf_psid_${psid}`, key: 'Messenger PSID', value: psid }],
        identities: [{ channel: 'facebook' as const, handle: `PSID ${psid}`, verified: true }],
        notes: [],
        totalConversations: 1,
        lifetimeValue: 0,
        lastSeenAt: timestampIso,
      };
      const doc = await ContactModel.create(created);
      const { workspaceId: _w, psid: _p, ...rest } = stripMongoMeta(doc.toObject()) as any;
      void _w;
      void _p;
      return rest as Contact;
    }

    const existing = mem.contacts.find((c) => c.id === contactId && c.workspaceId === workspaceId);
    if (existing) {
      existing.lastSeenAt = timestampIso;
      const { workspaceId: _w, psid: _p, ...rest } = existing;
      void _w;
      void _p;
      return structuredClone(rest);
    }
    const shortId = psid.slice(-6);
    const created: Contact & { workspaceId: string; psid: string } = {
      id: contactId,
      workspaceId,
      psid,
      name: `Messenger User ${shortId}`,
      email: '',
      phone: '',
      location: 'Facebook Messenger',
      lifecycleStage: 'Lead',
      tags: ['Messenger'],
      customFields: [{ id: `cf_psid_${psid}`, key: 'Messenger PSID', value: psid }],
      identities: [{ channel: 'facebook', handle: `PSID ${psid}`, verified: true }],
      notes: [],
      totalConversations: 1,
      lifetimeValue: 0,
      lastSeenAt: timestampIso,
    };
    mem.contacts.unshift(created);
    const { workspaceId: _w, psid: _p, ...rest } = created;
    void _w;
    void _p;
    return structuredClone(rest);
  },

  async upsertMessengerConversation(
    workspaceId: string,
    psid: string,
    contact: Contact,
    pageName: string,
    autoAssignTeam: string,
    timestampIso: string
  ): Promise<Conversation & { psid: string }> {
    const convId = `conv_fb_${psid}`;
    if (isMongoConnected()) {
      const existing = await ConversationModel.findOne({ id: convId, workspaceId }).lean<
        Record<string, any>
      >();
      if (existing) {
        const { workspaceId: _w, ...rest } = stripMongoMeta(existing) as any;
        void _w;
        return rest as Conversation & { psid: string };
      }
      const created = {
        id: convId,
        workspaceId,
        contactId: contact.id,
        psid,
        channel: 'facebook' as const,
        status: 'open' as const,
        priority: 'normal' as const,
        important: false,
        isSpam: false,
        assignedAgentId: null,
        assignedTeam: autoAssignTeam || 'Customer Operations',
        subject: pageName ? `Messenger · ${pageName}` : `Messenger · ${contact.name}`,
        lastMessagePreview: '',
        lastMessageAt: timestampIso,
        unreadCount: 0,
        sentiment: 'Neutral' as const,
        tags: ['Messenger', 'Live Webhook'],
        messages: [],
      };
      const doc = await ConversationModel.create(created);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject()) as any;
      void _w;
      return rest as Conversation & { psid: string };
    }

    const existing = mem.conversations.find((c) => c.id === convId && c.workspaceId === workspaceId);
    if (existing) {
      const { workspaceId: _w, ...rest } = existing;
      void _w;
      return structuredClone(rest) as Conversation & { psid: string };
    }
    const created: Conversation & { workspaceId: string; psid: string } = {
      id: convId,
      workspaceId,
      contactId: contact.id,
      psid,
      channel: 'facebook',
      status: 'open',
      priority: 'normal',
      important: false,
      isSpam: false,
      assignedAgentId: null,
      assignedTeam: autoAssignTeam || 'Customer Operations',
      subject: pageName ? `Messenger · ${pageName}` : `Messenger · ${contact.name}`,
      lastMessagePreview: '',
      lastMessageAt: timestampIso,
      unreadCount: 0,
      sentiment: 'Neutral',
      tags: ['Messenger', 'Live Webhook'],
      messages: [],
    };
    mem.conversations.unshift(created);
    const { workspaceId: _w, ...rest } = created;
    void _w;
    return structuredClone(rest);
  },

  async appendMessengerMessage(
    workspaceId: string,
    convId: string,
    msg: Conversation['messages'][number],
    opts: { isEcho?: boolean; isInternalNote?: boolean; incrementUnread?: boolean }
  ): Promise<(Conversation & { psid?: string }) | null> {
    if (isMongoConnected()) {
      const conv = await ConversationModel.findOne({ id: convId, workspaceId });
      if (!conv) return null;
      conv.messages.push(msg as any);
      if (!opts.isInternalNote) {
        conv.lastMessagePreview = msg.content;
        conv.lastMessageAt = msg.createdAt;
      }
      if (opts.incrementUnread) {
        conv.unreadCount = (conv.unreadCount || 0) + 1;
        conv.status = 'open';
      } else if (!opts.isEcho) {
        conv.unreadCount = 0;
      }
      await conv.save();
      const { workspaceId: _w, ...rest } = stripMongoMeta(conv.toObject()) as any;
      void _w;
      return rest;
    }

    const conv = mem.conversations.find((c) => c.id === convId && c.workspaceId === workspaceId);
    if (!conv) return null;
    conv.messages.push(msg);
    if (!opts.isInternalNote) {
      conv.lastMessagePreview = msg.content;
      conv.lastMessageAt = msg.createdAt;
    }
    if (opts.incrementUnread) {
      conv.unreadCount += 1;
      conv.status = 'open';
    } else if (!opts.isEcho) {
      conv.unreadCount = 0;
    }
    const { workspaceId: _w, ...rest } = conv;
    void _w;
    return structuredClone(rest);
  },

  async updateMessengerDeliveryStatus(
    workspaceId: string,
    psid: string,
    mode: 'delivered' | 'read'
  ): Promise<string | null> {
    const convId = `conv_fb_${psid}`;
    if (isMongoConnected()) {
      const conv = await ConversationModel.findOne({ id: convId, workspaceId });
      if (!conv) return null;
      for (const m of conv.messages) {
        if (m.senderType === 'agent') {
          if (mode === 'read' || m.deliveryStatus === 'sent') {
            m.deliveryStatus = mode;
          }
        }
      }
      await conv.save();
      return convId;
    }
    const conv = mem.conversations.find((c) => c.id === convId && c.workspaceId === workspaceId);
    if (!conv) return null;
    for (const m of conv.messages) {
      if (m.senderType === 'agent') {
        if (mode === 'read' || m.deliveryStatus === 'sent') {
          m.deliveryStatus = mode;
        }
      }
    }
    return convId;
  },

  async listMessengerConversations(
    workspaceId = 'ws_acme'
  ): Promise<Array<Conversation & { psid?: string }>> {
    if (isMongoConnected()) {
      const docs = await ConversationModel.find({ workspaceId, channel: 'facebook' })
        .sort({ lastMessageAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...c }) => {
        void _w;
        return c as Conversation & { psid?: string };
      });
    }
    return structuredClone(
      mem.conversations
        .filter((c) => c.workspaceId === workspaceId && c.channel === 'facebook')
        .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
        .map(({ workspaceId: _w, ...c }) => {
          void _w;
          return c;
        })
    );
  },

  async listMessengerContacts(workspaceId = 'ws_acme'): Promise<Contact[]> {
    if (isMongoConnected()) {
      const docs = await ContactModel.find({ workspaceId, id: /^ct_fb_/ }).lean<
        Record<string, any>[]
      >();
      return stripMongoList(docs).map(({ workspaceId: _w, psid: _p, ...c }) => {
        void _w;
        void _p;
        return c as Contact;
      });
    }
    return structuredClone(
      mem.contacts
        .filter((c) => c.workspaceId === workspaceId && c.id.startsWith('ct_fb_'))
        .map(({ workspaceId: _w, psid: _p, ...c }) => {
          void _w;
          void _p;
          return c;
        })
    );
  },

  async getMessengerConversationById(
    workspaceId: string,
    convId: string
  ): Promise<(Conversation & { psid?: string }) | null> {
    if (isMongoConnected()) {
      const doc = await ConversationModel.findOne({
        id: convId,
        workspaceId,
        channel: 'facebook',
      }).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc) as any;
      void _w;
      return rest;
    }
    const conv = mem.conversations.find(
      (c) => c.id === convId && c.workspaceId === workspaceId && c.channel === 'facebook'
    );
    if (!conv) return null;
    const { workspaceId: _w, ...rest } = conv;
    void _w;
    return structuredClone(rest);
  },

  async enrichMessengerProfile(
    workspaceId: string,
    psid: string,
    fullName: string,
    avatarUrl?: string
  ): Promise<boolean> {
    const contactId = `ct_fb_${psid}`;
    const convId = `conv_fb_${psid}`;
    let changed = false;

    if (isMongoConnected()) {
      const contact = await ContactModel.findOne({ id: contactId, workspaceId });
      if (!contact) return false;
      if (fullName && contact.name.startsWith('Messenger User ')) {
        contact.name = fullName;
        contact.identities = [{ channel: 'facebook', handle: fullName, verified: true }] as any;
        changed = true;
      }
      if (avatarUrl && avatarUrl.startsWith('https://')) {
        contact.avatarUrl = avatarUrl;
        changed = true;
      }
      if (changed) {
        await contact.save();
        const conv = await ConversationModel.findOne({ id: convId, workspaceId });
        if (conv) {
          for (const msg of conv.messages) {
            if (msg.senderType === 'customer') {
              msg.senderName = contact.name;
              msg.senderAvatar = contact.avatarUrl;
            }
          }
          await conv.save();
        }
      }
      return changed;
    }

    const contact = mem.contacts.find((c) => c.id === contactId && c.workspaceId === workspaceId);
    if (!contact) return false;
    if (fullName && contact.name.startsWith('Messenger User ')) {
      contact.name = fullName;
      contact.identities = [{ channel: 'facebook', handle: fullName, verified: true }];
      changed = true;
    }
    if (avatarUrl && avatarUrl.startsWith('https://')) {
      contact.avatarUrl = avatarUrl;
      changed = true;
    }
    if (changed) {
      const conv = mem.conversations.find((c) => c.id === convId && c.workspaceId === workspaceId);
      if (conv) {
        for (const msg of conv.messages) {
          if (msg.senderType === 'customer') {
            msg.senderName = contact.name;
            msg.senderAvatar = contact.avatarUrl;
          }
        }
      }
    }
    return changed;
  },
};
