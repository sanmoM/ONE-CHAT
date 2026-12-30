import crypto from 'node:crypto';
import { isMongoConnected } from '../db';
import {
  ALL_SOCIAL_CHANNELS,
  type ChannelEntitlements,
  computeRenewalDate,
  getChannelEntitlements,
  getPlanDefinition,
  isSubscriptionActive,
  PLAN_CATALOG,
  type PlanId,
} from '../lib/plans';
import {
  ALL_PERMISSION_KEYS,
  ALL_PLATFORM_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  isOwnerRole,
  normalizeRole,
  type PermissionKey,
  type PlatformRole,
  sanitizePermissionList,
} from '../lib/rbac';
import {
  AgentModel,
  AiBrainEntryModel,
  AiKnowledgeModel,
  AiProviderModel,
  AiSettingsModel,
  AiUsageModel,
  AiUserProfileModel,
  ApiKeyModel,
  AuditLogModel,
  ChannelModel,
  ContactModel,
  ConversationModel,
  EcommerceConfigModel,
  EcommerceOrderModel,
  EcommercePaymentLinkModel,
  EcommercePaymentRecordModel,
  EcommerceProductModel,
  InvoiceModel,
  MessengerConfigModel,
  MessengerWebhookLogModel,
  PasswordResetOtpModel,
  PaymentTransactionModel,
  RolePermissionModel,
  SessionModel,
  SmtpConfigModel,
  SubscriptionModel,
  TeamModel,
  TelegramConfigModel,
  TelegramWebhookLogModel,
  UserModel,
  WebhookConfigModel,
  WidgetConfigModel,
  WorkflowExecutionModel,
  WorkflowModel,
  WorkspaceModel,
} from '../models';
import {
  decryptSecret,
  encryptSecret,
  maskSecret as maskCryptoSecret,
  sha256Hex,
} from '../utils/crypto';
import type {
  ActiveSession,
  Agent,
  AiBrainEntry,
  AiKnowledgeItem,
  AiProviderConfigInternal,
  AiProviderConfigPublic,
  AiProviderKind,
  AiSettings,
  AiUsageMetrics,
  AiUserProfile,
  ApiKeyRecord,
  AuditLogEntry,
  AutomationExecution,
  AutomationWorkflow,
  BillingInvoice,
  ChannelAccount,
  ChannelType,
  ChatWidgetConfig,
  Contact,
  Conversation,
  DashboardMetrics,
  EcommerceConfig,
  EcommerceOrder,
  EcommerceOrderItem,
  EcommerceOrderPaymentStatus,
  EcommerceOrderStatus,
  EcommercePaymentApiEntry,
  EcommercePaymentLink,
  EcommercePaymentMethod,
  EcommercePaymentProvider,
  EcommercePaymentRecord,
  EcommercePaymentRecordStatus,
  EcommerceProduct,
  EcommercePublicConfig,
  EcommercePublicPaymentApiEntry,
  MessengerWebhookLogEntry,
  PaymentTransaction,
  SmtpConfig,
  SmtpPublicConfig,
  SubscriptionState,
  Team,
  TelegramWebhookLogEntry,
  WebhookEndpointConfig,
  Workspace,
} from '../types';
const DEFAULT_AI_SETTINGS: AiSettings = {
  enabled: true,
  tone: 'Professional',
  replySuggestions: true,
  autoReplyEnabled: false,
  autoSummary: true,
  autoTranslate: false,
  targetLanguage: 'English',
  sentimentAlerts: true,
  intentDetection: true,
  humanHandoffEnabled: true,
  handoffKeywords: [],
  handoffTeam: 'Customer Operations',
  confidenceThreshold: 0.85,
  collectLeadInfo: true,
};

const DEFAULT_AI_USAGE: AiUsageMetrics = {
  creditsUsed: 0,
  creditsLimit: PLAN_CATALOG.Starter.aiCreditsLimit,
  repliesGenerated: 0,
  autoResolvedCount: 0,
  summariesGenerated: 0,
  avgTimeSavedSec: 0,
  dailyCredits: [],
  intentBreakdown: [],
};

function createDefaultSubscription(): SubscriptionState {
  return {
    planId: 'Starter',
    cadence: 'monthly',
    status: 'Active',
    currency: 'BDT',
    renewsAt: computeRenewalDate('monthly'),
    autoRenew: true,
    cardBrand: '',
    cardLast4: '',
    cardExpiry: '',
    lastPaidAt: '',
  };
}

const DEFAULT_SUBSCRIPTION: SubscriptionState = createDefaultSubscription();

const DEFAULT_WEBHOOK_CONFIG: WebhookEndpointConfig = {
  url: '',
  events: [],
  enabled: false,
};

const DEFAULT_WIDGET_CONFIG: ChatWidgetConfig = {
  brandName: 'Support Chat',
  logoMark: 'bubble',
  welcomeHeading: 'How can we help?',
  welcomeSubtext: 'Send us a message and our team will reply shortly.',
  accentColor: '#2563EB',
  position: 'bottom-right',
  requirePreChatEmail: false,
  preChatFields: {
    name: true,
    email: true,
    department: false,
  },
  showAgentAvatars: true,
  offlineHeading: 'We are currently offline',
  offlineMessage: 'Leave your details and we will get back to you by email.',
  language: 'English',
  allowedDomains: [],
};

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: string;
  workspaceId: string;
  status?: 'active' | 'disabled';
  useCustomPermissions?: boolean;
  permissions?: string[];
  lastLoginAt?: string;
  twoFactorEnabled: boolean;
  twoFactorSecret?: string;
  twoFactorPendingSecret?: string;
  twoFactorVerifiedAt?: string;
  twoFactorLastStep?: number;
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

export interface StoredTelegramConfig {
  workspaceId: string;
  botToken: string;
  botUsername: string;
  botDisplayName: string;
  botId: string;
  webhookSecret: string;
  autoAssignTeam: string;
  mode: 'polling' | 'webhook';
  webhookUrl: string;
  lastUpdateId: number;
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
  workspaces: [] as Workspace[],
  agents: [] as Array<Agent & { workspaceId: string }>,
  teams: [] as Array<Team & { workspaceId: string }>,
  channels: [] as Array<ChannelAccount & { workspaceId: string }>,
  contacts: [] as Array<Contact & { workspaceId: string; psid?: string }>,
  conversations: [] as Array<Conversation & { workspaceId: string; psid?: string }>,
  workflows: [] as Array<AutomationWorkflow & { workspaceId: string }>,
  executions: [] as Array<AutomationExecution & { workspaceId: string }>,
  aiKnowledge: [] as Array<AiKnowledgeItem & { workspaceId: string }>,
  aiProviders: [] as Array<AiProviderConfigInternal & { workspaceId: string }>,
  aiBrainEntries: [] as Array<AiBrainEntry & { workspaceId: string }>,
  aiUserProfiles: [] as Array<AiUserProfile & { workspaceId: string }>,
  aiSettings: new Map<string, AiSettings>(),
  aiUsage: new Map<string, AiUsageMetrics>(),
  subscriptions: new Map<string, SubscriptionState>(),
  invoices: [] as Array<BillingInvoice & { workspaceId: string }>,
  payments: [] as Array<PaymentTransaction & { workspaceId: string }>,
  auditLogs: [] as Array<AuditLogEntry & { workspaceId: string }>,
  apiKeys: [] as Array<ApiKeyRecord & { workspaceId: string; keyHash: string }>,
  webhookConfigs: new Map<string, WebhookEndpointConfig>(),
  smtpConfigs: new Map<string, Omit<SmtpConfig, 'password'> & { passwordEncrypted: string }>(),
  rolePermissions: new Map<string, PermissionKey[]>(),
  widgetConfigs: new Map<string, ChatWidgetConfig>(),
  messengerConfigs: new Map<string, StoredMessengerConfig>(),
  messengerLogs: [] as Array<MessengerWebhookLogEntry & { workspaceId: string }>,
  telegramConfigs: new Map<string, StoredTelegramConfig>(),
  telegramLogs: [] as Array<TelegramWebhookLogEntry & { workspaceId: string }>,
  ecommerceConfigs: new Map<string, EcommerceConfig>(),
  ecommerceProducts: [] as Array<EcommerceProduct & { workspaceId: string }>,
  ecommerceOrders: [] as Array<EcommerceOrder & { workspaceId: string }>,
  ecommercePayments: [] as Array<EcommercePaymentRecord & { workspaceId: string }>,
  ecommercePaymentLinks: [] as EcommercePaymentLink[],
  ecommerceSeededWorkspaces: new Set<string>(),
};

function createDefaultEcommerceConfig(): EcommerceConfig {
  return {
    enabled: true,
    storeName: '',
    storeUrl: '',
    platform: 'manual',
    apiBaseUrl: '',
    apiKey: '',
    apiSecret: '',
    currency: 'BDT',
    deliveryChargeInside: 60,
    deliveryChargeOutside: 120,
    cashOnDelivery: true,
    autoConfirmOrders: true,
    autoReduceStock: true,
    advancePaymentNumber: '',
    paymentApiUrl: '',
    paymentApiKey: '',
    paymentApis: [],
    lastPaymentSyncAt: '',
    lastPaymentSyncStatus: '',
    lastSyncedAt: '',
    lastSyncStatus: '',
    updatedAt: new Date().toISOString(),
  };
}

function maskSecret(val?: string): string {
  const clean = (val || '').trim();
  if (!clean) return '';
  if (clean.length <= 6) return '••••••';
  return `${clean.slice(0, 3)}••••${clean.slice(-3)}`;
}

function normalizeStoredPaymentApis(raw: unknown): EcommercePaymentApiEntry[] {
  if (!Array.isArray(raw)) return [];
  const validProviders = new Set<string>(['ssl', 'bkash', 'nagad', 'bank']);
  const out: EcommercePaymentApiEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const apiUrl = String(obj.apiUrl || '').trim();
    const id = String(obj.id || '').trim();
    if (!id || !apiUrl) continue;
    const prov = String(obj.provider || 'bkash').toLowerCase();
    const provider: EcommercePaymentProvider = validProviders.has(prov)
      ? (prov as EcommercePaymentProvider)
      : 'bkash';
    out.push({
      id,
      provider,
      label: String(obj.label || '').trim(),
      apiUrl,
      apiKey: decryptSecret(String(obj.apiKey || '')),
      apiSecret: decryptSecret(String(obj.apiSecret || '')),
      enabled: obj.enabled !== false,
      lastSyncedAt: String(obj.lastSyncedAt || ''),
      lastSyncStatus: String(obj.lastSyncStatus || ''),
    });
  }
  return out;
}

function serializePaymentApisForStorage(
  list: EcommercePaymentApiEntry[]
): EcommercePaymentApiEntry[] {
  return list.map((entry) => ({
    ...entry,
    apiKey: entry.apiKey ? encryptSecret(entry.apiKey) : '',
    apiSecret: entry.apiSecret ? encryptSecret(entry.apiSecret) : '',
  }));
}

function toPublicPaymentApiEntry(
  entry: EcommercePaymentApiEntry
): EcommercePublicPaymentApiEntry {
  return {
    id: entry.id,
    provider: entry.provider,
    label: entry.label,
    apiUrl: entry.apiUrl,
    hasApiKey: Boolean(entry.apiKey && entry.apiKey.trim()),
    maskedApiKey: maskSecret(entry.apiKey),
    hasApiSecret: Boolean(entry.apiSecret && entry.apiSecret.trim()),
    maskedApiSecret: maskSecret(entry.apiSecret),
    enabled: entry.enabled !== false,
    lastSyncedAt: entry.lastSyncedAt || '',
    lastSyncStatus: entry.lastSyncStatus || '',
  };
}

export function toPublicEcommerceConfig(cfg: EcommerceConfig): EcommercePublicConfig {
  const paymentApis = (cfg.paymentApis || []).map(toPublicPaymentApiEntry);
  return {
    enabled: cfg.enabled,
    storeName: cfg.storeName,
    storeUrl: cfg.storeUrl,
    platform: cfg.platform,
    apiBaseUrl: cfg.apiBaseUrl,
    hasApiKey: Boolean(cfg.apiKey && cfg.apiKey.trim()),
    maskedApiKey: maskSecret(cfg.apiKey),
    hasApiSecret: Boolean(cfg.apiSecret && cfg.apiSecret.trim()),
    currency: cfg.currency || 'BDT',
    deliveryChargeInside: Number(cfg.deliveryChargeInside ?? 60),
    deliveryChargeOutside: Number(cfg.deliveryChargeOutside ?? 120),
    cashOnDelivery: cfg.cashOnDelivery !== false,
    autoConfirmOrders: cfg.autoConfirmOrders !== false,
    autoReduceStock: cfg.autoReduceStock !== false,
    advancePaymentNumber: (cfg.advancePaymentNumber || '').trim(),
    paymentApiUrl: cfg.paymentApiUrl || '',
    hasPaymentApiKey: Boolean(cfg.paymentApiKey && cfg.paymentApiKey.trim()),
    maskedPaymentApiKey: maskSecret(cfg.paymentApiKey),
    paymentApis,
    lastPaymentSyncAt: cfg.lastPaymentSyncAt || '',
    lastPaymentSyncStatus: cfg.lastPaymentSyncStatus || '',
    lastSyncedAt: cfg.lastSyncedAt || '',
    lastSyncStatus: cfg.lastSyncStatus || '',
    updatedAt: cfg.updatedAt,
  };
}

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

function defaultTelegramConfig(workspaceId: string): StoredTelegramConfig {
  const rawUsername = process.env.TELEGRAM_BOT_USERNAME?.trim() || '';
  const cleanUsername = rawUsername ? (rawUsername.startsWith('@') ? rawUsername : `@${rawUsername}`) : '';
  return {
    workspaceId,
    botToken: process.env.TELEGRAM_BOT_TOKEN?.trim() || '',
    botUsername: cleanUsername,
    botDisplayName: '',
    botId: '',
    webhookSecret:
      process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || crypto.randomBytes(16).toString('hex'),
    autoAssignTeam: 'Customer Operations',
    mode: 'polling',
    webhookUrl: '',
    lastUpdateId: 0,
    verifiedAt: null,
    lastEventAt: null,
    inboundToday: 0,
    disconnected: false,
    seenMessageIds: [],
  };
}

function isPlaceholderContactValue(value?: string): boolean {
  const v = (value || '').trim().toLowerCase();
  if (!v) return true;
  if (v === 'not provided' || v === 'n/a' || v === '—' || v === '-' || v === 'unknown') return true;
  if (v.endsWith('@telegram.local') || v.endsWith('@messenger.local') || v.endsWith('@facebook.local')) return true;
  if (v.startsWith('telegram user') || v.startsWith('messenger user') || v === 'customer') return true;
  return false;
}

async function syncLeadInfoToContact(
  workspaceId: string,
  contactId: string,
  profile: AiUserProfile
): Promise<void> {
  const hasAny = profile.collectedPhone || profile.collectedEmail;
  if (!hasAny) return;

  // Permanent social media name rule: never overwrite contact.name from chat/AI lead capture.
  if (isMongoConnected()) {
    const contact = await ContactModel.findOne({ id: contactId, workspaceId });
    if (!contact) return;
    let changed = false;
    if (profile.collectedPhone && contact.phone !== profile.collectedPhone) {
      contact.phone = profile.collectedPhone;
      changed = true;
    }
    if (profile.collectedEmail && contact.email !== profile.collectedEmail) {
      contact.email = profile.collectedEmail;
      changed = true;
    }
    if (changed) {
      await contact.save();
    }
    return;
  }

  const contact = mem.contacts.find((c) => c.id === contactId && c.workspaceId === workspaceId);
  if (!contact) return;
  if (profile.collectedPhone) {
    contact.phone = profile.collectedPhone;
  }
  if (profile.collectedEmail) {
    contact.email = profile.collectedEmail;
  }
}

async function ensureWorkspaceDefaults(workspaceId: string): Promise<void> {
  if (!workspaceId) return;
  if (!isMongoConnected()) {
    if (!mem.aiSettings.has(workspaceId)) {
      mem.aiSettings.set(workspaceId, structuredClone(DEFAULT_AI_SETTINGS));
    }
    if (!mem.aiUsage.has(workspaceId)) {
      mem.aiUsage.set(workspaceId, structuredClone(DEFAULT_AI_USAGE));
    }
    if (!mem.subscriptions.has(workspaceId)) {
      mem.subscriptions.set(workspaceId, structuredClone(DEFAULT_SUBSCRIPTION));
    }
    if (!mem.webhookConfigs.has(workspaceId)) {
      mem.webhookConfigs.set(workspaceId, structuredClone(DEFAULT_WEBHOOK_CONFIG));
    }
    if (!mem.widgetConfigs.has(workspaceId)) {
      mem.widgetConfigs.set(workspaceId, structuredClone(DEFAULT_WIDGET_CONFIG));
    }
    if (!mem.messengerConfigs.has(workspaceId)) {
      mem.messengerConfigs.set(workspaceId, defaultMessengerConfig(workspaceId));
    }
    if (!mem.telegramConfigs.has(workspaceId)) {
      mem.telegramConfigs.set(workspaceId, defaultTelegramConfig(workspaceId));
    }
    if (!mem.ecommerceSeededWorkspaces.has(workspaceId)) {
      mem.ecommerceSeededWorkspaces.add(workspaceId);
      if (!mem.ecommerceConfigs.has(workspaceId)) {
        mem.ecommerceConfigs.set(workspaceId, createDefaultEcommerceConfig());
      }
    }
    return;
  }

  await Promise.all([
    AiSettingsModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...DEFAULT_AI_SETTINGS } },
      { upsert: true }
    ),
    AiUsageModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...DEFAULT_AI_USAGE } },
      { upsert: true }
    ),
    SubscriptionModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...DEFAULT_SUBSCRIPTION } },
      { upsert: true }
    ),
    WebhookConfigModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...DEFAULT_WEBHOOK_CONFIG } },
      { upsert: true }
    ),
    WidgetConfigModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...DEFAULT_WIDGET_CONFIG } },
      { upsert: true }
    ),
    MessengerConfigModel.updateOne(
      { workspaceId },
      { $setOnInsert: defaultMessengerConfig(workspaceId) },
      { upsert: true }
    ),
    TelegramConfigModel.updateOne(
      { workspaceId },
      { $setOnInsert: defaultTelegramConfig(workspaceId) },
      { upsert: true }
    ),
  ]);

  const existingEcomConfigCount = await EcommerceConfigModel.countDocuments({ workspaceId });
  if (existingEcomConfigCount === 0) {
    const nowIso = new Date().toISOString();
    await EcommerceConfigModel.updateOne(
      { workspaceId },
      { $setOnInsert: { workspaceId, ...createDefaultEcommerceConfig(), updatedAt: nowIso } },
      { upsert: true }
    );
  }
  await EcommercePaymentRecordModel.deleteMany({ workspaceId, source: 'demo' }).catch(() => {});

  await AiBrainEntryModel.deleteMany({
    workspaceId,
    $or: [
      {
        id: `br_hum_greet_${workspaceId}`,
        title: 'Warm Human Greeting (Bengali / Banglish)',
      },
      {
        id: `br_hum_followup_${workspaceId}`,
        title: 'Polite Lead Info Request (Bengali)',
      },
      {
        id: `br_hum_en_${workspaceId}`,
        title: 'Friendly Human Check-in & Info Ask (English)',
      },
    ],
  }).catch(() => {});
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

  async listUsersByWorkspace(workspaceId: string): Promise<StoredUser[]> {
    if (isMongoConnected()) {
      const docs = await UserModel.find({ workspaceId })
        .sort({ createdAt: 1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs) as StoredUser[];
    }
    return structuredClone(mem.users.filter((u) => u.workspaceId === workspaceId));
  },

  async updateUser(
    id: string,
    patch: Partial<
      Pick<
        StoredUser,
        | 'name'
        | 'email'
        | 'passwordHash'
        | 'twoFactorEnabled'
        | 'twoFactorSecret'
        | 'twoFactorPendingSecret'
        | 'twoFactorVerifiedAt'
        | 'twoFactorLastStep'
        | 'role'
        | 'status'
        | 'useCustomPermissions'
        | 'permissions'
        | 'lastLoginAt'
      >
    >
  ): Promise<StoredUser | null> {
    if (isMongoConnected()) {
      const doc = await UserModel.findOneAndUpdate({ id }, { $set: patch }, { returnDocument: 'after' }).lean<
        Record<string, any>
      >();
      return doc ? (stripMongoMeta(doc) as StoredUser) : null;
    }
    const idx = mem.users.findIndex((u) => u.id === id);
    if (idx < 0) return null;
    mem.users[idx] = { ...mem.users[idx], ...patch };
    return structuredClone(mem.users[idx]);
  },

  async deleteUser(workspaceId: string, id: string): Promise<boolean> {
    if (isMongoConnected()) {
      const deleted = await UserModel.findOneAndDelete({ id, workspaceId });
      if (!deleted) return false;
      await SessionModel.deleteMany({ userId: id });
      return true;
    }
    const before = mem.users.length;
    mem.users = mem.users.filter((u) => !(u.id === id && u.workspaceId === workspaceId));
    if (mem.users.length === before) return false;
    mem.sessions = mem.sessions.filter((s) => s.userId !== id);
    return true;
  },

  async revokeAllSessionsForUser(userId: string): Promise<void> {
    if (isMongoConnected()) {
      await SessionModel.deleteMany({ userId });
      return;
    }
    mem.sessions = mem.sessions.filter((s) => s.userId !== userId);
  },

  async getRolePermissions(workspaceId: string): Promise<Record<PlatformRole, PermissionKey[]>> {
    const result: Record<PlatformRole, PermissionKey[]> = {
      'Workspace Owner': [...ALL_PERMISSION_KEYS],
      Admin: [...DEFAULT_ROLE_PERMISSIONS.Admin],
      Manager: [...DEFAULT_ROLE_PERMISSIONS.Manager],
      Supervisor: [...DEFAULT_ROLE_PERMISSIONS.Supervisor],
      Agent: [...DEFAULT_ROLE_PERMISSIONS.Agent],
      Analyst: [...DEFAULT_ROLE_PERMISSIONS.Analyst],
    };
    if (!workspaceId) return result;
    if (isMongoConnected()) {
      const docs = await RolePermissionModel.find({ workspaceId }).lean<Record<string, any>[]>();
      for (const doc of docs) {
        const role = normalizeRole(String(doc.role || ''));
        if (role === 'Workspace Owner') continue;
        if (Array.isArray(doc.permissions)) {
          result[role] = sanitizePermissionList(doc.permissions);
        }
      }
      return result;
    }
    for (const role of ALL_PLATFORM_ROLES) {
      if (role === 'Workspace Owner') continue;
      const saved = mem.rolePermissions.get(`${workspaceId}:${role}`);
      if (saved) {
        result[role] = [...saved];
      }
    }
    return result;
  },

  async updateRolePermissions(
    workspaceId: string,
    roleInput: PlatformRole,
    permissionsInput: string[]
  ): Promise<Record<PlatformRole, PermissionKey[]>> {
    const role = normalizeRole(roleInput);
    if (role === 'Workspace Owner') {
      return dataStore.getRolePermissions(workspaceId);
    }
    const cleanPerms = sanitizePermissionList(permissionsInput);
    if (isMongoConnected()) {
      await RolePermissionModel.findOneAndUpdate(
        { workspaceId, role },
        { $set: { workspaceId, role, permissions: cleanPerms, updatedAt: new Date().toISOString() } },
        { upsert: true, returnDocument: 'after' }
      );
    } else {
      mem.rolePermissions.set(`${workspaceId}:${role}`, [...cleanPerms]);
    }
    return dataStore.getRolePermissions(workspaceId);
  },

  async resolveUserPermissions(
    workspaceId: string,
    user: Pick<StoredUser, 'role' | 'useCustomPermissions' | 'permissions'>
  ): Promise<PermissionKey[]> {
    if (isOwnerRole(user.role)) {
      return [...ALL_PERMISSION_KEYS];
    }
    if (user.useCustomPermissions && Array.isArray(user.permissions)) {
      return sanitizePermissionList(user.permissions);
    }
    const matrix = await dataStore.getRolePermissions(workspaceId);
    const normalized = normalizeRole(user.role);
    return [...(matrix[normalized] ?? DEFAULT_ROLE_PERMISSIONS[normalized])];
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

  async savePasswordResetToken(email: string, tokenHash: string, expiresAt: Date): Promise<void> {
    const cleanEmail = email.trim().toLowerCase();
    if (isMongoConnected()) {
      await PasswordResetOtpModel.updateOne(
        { email: cleanEmail },
        { $set: { email: cleanEmail, otpHash: tokenHash, verified: false, expiresAt } },
        { upsert: true }
      );
      return;
    }
    mem.otps.set(cleanEmail, { email: cleanEmail, otpHash: tokenHash, verified: false, expiresAt });
  },

  async findValidPasswordResetToken(tokenHash: string): Promise<{ email: string } | null> {
    const now = new Date();
    if (isMongoConnected()) {
      const rec = await PasswordResetOtpModel.findOne({
        otpHash: tokenHash,
        expiresAt: { $gt: now },
      }).lean<Record<string, any>>();
      if (!rec?.email) return null;
      return { email: String(rec.email).toLowerCase() };
    }
    for (const rec of mem.otps.values()) {
      if (rec.otpHash === tokenHash && rec.expiresAt > now) {
        return { email: rec.email };
      }
    }
    return null;
  },

  async consumePasswordResetToken(tokenHash: string): Promise<{ email: string } | null> {
    const now = new Date();
    if (isMongoConnected()) {
      const rec = await PasswordResetOtpModel.findOneAndDelete({
        otpHash: tokenHash,
        expiresAt: { $gt: now },
      }).lean<Record<string, any>>();
      if (!rec?.email) return null;
      return { email: String(rec.email).toLowerCase() };
    }
    for (const [key, rec] of mem.otps.entries()) {
      if (rec.otpHash === tokenHash && rec.expiresAt > now) {
        mem.otps.delete(key);
        return { email: rec.email };
      }
    }
    return null;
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
      await this.updateSubscription(created.id, { planId: created.plan });
      return stripMongoMeta(doc.toObject()) as Workspace;
    }
    mem.workspaces.push(created);
    await ensureWorkspaceDefaults(created.id);
    await this.updateSubscription(created.id, { planId: created.plan });
    return structuredClone(created);
  },

  async getDashboardMetrics(workspaceId: string): Promise<DashboardMetrics> {
    const [otherConversations, fbConversations, auditLogs] = await Promise.all([
      this.listConversations(workspaceId),
      this.listMessengerConversations(workspaceId),
      this.listAuditLogs(workspaceId),
    ]);
    const allConversations = [...fbConversations, ...otherConversations];

    const openConversations = allConversations.filter((c) => c.status === 'open').length;
    const unreadConversations = allConversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
    const resolvedConversations = allConversations.filter((c) => c.status === 'resolved').length;
    const totalConversations = allConversations.length;
    const resolutionRate =
      totalConversations > 0 ? Number(((resolvedConversations / totalConversations) * 100).toFixed(1)) : 0;

    const dailyMap = new Map<
      string,
      { date: string; whatsapp: number; instagram: number; facebook: number; webchat: number; resolved: number }
    >();
    for (const conv of allConversations) {
      const isoDay = (conv.lastMessageAt || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
      const entry = dailyMap.get(isoDay) ?? {
        date: isoDay,
        whatsapp: 0,
        instagram: 0,
        facebook: 0,
        webchat: 0,
        resolved: 0,
      };
      if (conv.channel === 'whatsapp') entry.whatsapp += 1;
      else if (conv.channel === 'instagram') entry.instagram += 1;
      else if (conv.channel === 'facebook') entry.facebook += 1;
      else if (conv.channel === 'webchat') entry.webchat += 1;
      if (conv.status === 'resolved') entry.resolved += 1;
      dailyMap.set(isoDay, entry);
    }
    const dailyVolume = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    return {
      totalConversations,
      openConversations,
      unreadConversations,
      resolvedConversations,
      openDelta: totalConversations === 0 ? 'No activity yet' : 'Live queue count',
      avgFirstResponseSec: 0,
      avgResolutionMin: 0,
      responseDelta: totalConversations === 0 ? 'No messages yet' : 'Live SLA tracking',
      resolutionRate,
      resolutionDelta: `${resolvedConversations} resolved`,
      csatScore: 0,
      csatDelta: 'Awaiting ratings',
      dailyVolume,
      responseTrend: [],
      recentActivities: auditLogs.slice(0, 5).map((a) => ({
        id: a.id,
        actor: a.actor,
        summary: `${a.action} · ${a.target}`,
        channel: 'facebook' as const,
        timestamp: a.timestamp,
      })),
    };
  },

  // ---------------- CHANNELS ----------------
  async listChannels(workspaceId: string, includeHidden = false): Promise<ChannelAccount[]> {
    if (isMongoConnected()) {
      const query: Record<string, any> = { workspaceId };
      if (!includeHidden) {
        query.type = { $nin: ['facebook', 'telegram'] };
      }
      const docs = await ChannelModel.find(query)
        .sort({ createdAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...c }) => {
        void _w;
        return c as ChannelAccount;
      });
    }
    return structuredClone(
      mem.channels
        .filter(
          (c) =>
            c.workspaceId === workspaceId &&
            (includeHidden || (c.type !== 'facebook' && c.type !== 'telegram'))
        )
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
      id: `ch_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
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
        ? `/api/webhooks/meta/${workspaceId}`
        : payload.type === 'webchat'
        ? `/widget.js?ws=${workspaceId}`
        : `/api/webhooks/${payload.type}/${workspaceId}`,
      oauthConnectedAs: payload.oauthConnectedAs ?? 'OAuth Verified',
      platformIdLabel: payload.platformIdLabel,
      platformIdValue: payload.platformIdValue,
      businessAccountId: payload.businessAccountId,
      metaAppId: payload.metaAppId,
      verifyTokenHint: payload.verifyTokenHint ?? '',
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
        { returnDocument: 'after' }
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
        { returnDocument: 'after' }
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
      const connectedLabel = payload.metaAppId
        ? `Meta Suite App #${payload.metaAppId}`
        : 'Meta Suite Linked';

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
                businessAccountId: payload.businessPortfolioId || existing.businessAccountId,
                metaAppId: payload.metaAppId || existing.metaAppId,
                verifyTokenHint: payload.verifyTokenHint || existing.verifyTokenHint,
                autoAssignTeam: payload.autoAssignTeam,
                webhookUrl: `/api/webhooks/meta/${workspaceId}`,
                oauthConnectedAs: payload.metaAppId
                  ? connectedLabel
                  : existing.oauthConnectedAs || connectedLabel,
                status: 'connected',
                webhookHealthy: true,
                metaSuiteLinked: true,
                connectedAt: existing.connectedAt || nowDate,
                lastWebhookTestAt: nowStamp,
              },
            },
            { returnDocument: 'after' }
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
            businessAccountId: payload.businessPortfolioId || existing.businessAccountId,
            metaAppId: payload.metaAppId || existing.metaAppId,
            verifyTokenHint: payload.verifyTokenHint || existing.verifyTokenHint,
            autoAssignTeam: payload.autoAssignTeam,
            webhookUrl: `/api/webhooks/meta/${workspaceId}`,
            oauthConnectedAs: payload.metaAppId
              ? connectedLabel
              : existing.oauthConnectedAs || connectedLabel,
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
        businessAccountId: payload.businessPortfolioId || undefined,
        metaAppId: payload.metaAppId || undefined,
        verifyTokenHint: payload.verifyTokenHint || undefined,
        oauthConnectedAs: connectedLabel,
        oauthScopes,
        webhookEvents: ['messages', 'messaging_postbacks'],
        metaSuiteLinked: true,
      });
      updated.push(created);
    };

    if (payload.enableWhatsapp && (payload.whatsappPhoneId || payload.whatsappDisplayPhone)) {
      await upsertMetaChannel(
        'whatsapp',
        'WhatsApp Business Cloud',
        payload.whatsappDisplayPhone || payload.whatsappPhoneId || '',
        'Phone Number ID',
        payload.whatsappPhoneId || '',
        ['whatsapp_business_messaging', 'whatsapp_business_management', 'business_management']
      );
    }
    if (payload.enableInstagram && (payload.instagramAccountId || payload.instagramHandle)) {
      await upsertMetaChannel(
        'instagram',
        'Instagram Direct',
        payload.instagramHandle || payload.instagramAccountId || '',
        'IG Business Account ID',
        payload.instagramAccountId || '',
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
        .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime())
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
          : payload.senderType === 'agent' || payload.senderType === 'ai'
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
        : payload.senderType === 'agent' || payload.senderType === 'ai'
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
        { returnDocument: 'after' }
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

  async updateConversationAiMeta(
    workspaceId: string,
    conversationId: string,
    patch: Partial<
      Pick<
        Conversation,
        'status' | 'priority' | 'assignedTeam' | 'sentiment' | 'tags'
      >
    >
  ): Promise<Conversation | null> {
    if (isMongoConnected()) {
      const doc = await ConversationModel.findOneAndUpdate(
        { id: conversationId, workspaceId },
        { $set: patch },
        { returnDocument: 'after' }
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
    Object.assign(conv, patch);
    const { workspaceId: _w, psid: _p, ...rest } = conv;
    void _w;
    void _p;
    return structuredClone(rest);
  },

  async setMessageTranslation(
    workspaceId: string,
    conversationId: string,
    messageId: string,
    translatedText: string
  ): Promise<boolean> {
    const clean = translatedText.trim();
    if (!clean) return false;
    if (isMongoConnected()) {
      const res = await ConversationModel.updateOne(
        { id: conversationId, workspaceId, 'messages.id': messageId },
        { $set: { 'messages.$.translatedText': clean } }
      );
      return (res.modifiedCount ?? 0) > 0;
    }
    const conv = mem.conversations.find(
      (c) => c.id === conversationId && c.workspaceId === workspaceId
    );
    const msg = conv?.messages.find((m) => m.id === messageId);
    if (!msg) return false;
    msg.translatedText = clean;
    return true;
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
      const existing = await ContactModel.findOne({ id: contactId, workspaceId }).lean<
        Record<string, any>
      >();
      if (!existing) return null;
      const safePatch: Partial<Contact> = { ...patch };
      if (!isPlaceholderContactValue(existing.name)) {
        delete safePatch.name;
      }
      const doc = await ContactModel.findOneAndUpdate(
        { id: contactId, workspaceId },
        { $set: safePatch },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, psid: _p, ...rest } = stripMongoMeta(doc) as any;
      void _w;
      void _p;
      return rest as Contact;
    }
    const contact = mem.contacts.find((c) => c.id === contactId && c.workspaceId === workspaceId);
    if (!contact) return null;
    const safePatch: Partial<Contact> = { ...patch };
    if (!isPlaceholderContactValue(contact.name)) {
      delete safePatch.name;
    }
    Object.assign(contact, safePatch);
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
        { returnDocument: 'after' }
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
            'analytics:export',
          ]
        : payload.role === 'Manager' || payload.role === 'Supervisor'
        ? ['inbox:manage', 'channels:configure']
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
        { returnDocument: 'after' }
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
        { upsert: true, returnDocument: 'after' }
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
        settings: {
          ...DEFAULT_AI_SETTINGS,
          ...(settings as AiSettings),
          handoffTeam: (settings as AiSettings).handoffTeam?.trim() || 'Customer Operations',
          targetLanguage: (settings as AiSettings).targetLanguage?.trim() || 'English',
          handoffKeywords: Array.isArray((settings as AiSettings).handoffKeywords)
            ? (settings as AiSettings).handoffKeywords
            : [],
        },
        knowledge: stripMongoList(knowledgeDocs).map(({ workspaceId: _w, ...k }) => {
          void _w;
          return k as AiKnowledgeItem;
        }),
        usage: usage as AiUsageMetrics,
      };
    }
    const memSettings = mem.aiSettings.get(workspaceId) ?? DEFAULT_AI_SETTINGS;
    return {
      settings: structuredClone({
        ...DEFAULT_AI_SETTINGS,
        ...memSettings,
        handoffTeam: memSettings.handoffTeam?.trim() || 'Customer Operations',
        targetLanguage: memSettings.targetLanguage?.trim() || 'English',
        handoffKeywords: Array.isArray(memSettings.handoffKeywords)
          ? memSettings.handoffKeywords
          : [],
      }),
      knowledge: structuredClone(
        mem.aiKnowledge
          .filter((k) => k.workspaceId === workspaceId)
          .map(({ workspaceId: _w, ...k }) => {
            void _w;
            return k;
          })
      ),
      usage: structuredClone(mem.aiUsage.get(workspaceId) ?? DEFAULT_AI_USAGE),
    };
  },

  async updateAiSettings(workspaceId: string, settings: AiSettings): Promise<AiSettings> {
    const normalized: AiSettings = {
      ...DEFAULT_AI_SETTINGS,
      ...settings,
      handoffTeam: settings.handoffTeam?.trim() || 'Customer Operations',
      targetLanguage: settings.targetLanguage?.trim() || 'English',
      handoffKeywords: Array.isArray(settings.handoffKeywords)
        ? Array.from(new Set(settings.handoffKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean)))
        : [],
    };
    if (isMongoConnected()) {
      const doc = await AiSettingsModel.findOneAndUpdate(
        { workspaceId },
        { $set: { ...normalized, workspaceId } },
        { upsert: true, returnDocument: 'after' }
      ).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as AiSettings;
    }
    mem.aiSettings.set(workspaceId, structuredClone(normalized));
    return structuredClone(normalized);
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

  // ---------------- AI BRAIN & USER LEAD DATABASE ----------------
  async listAiBrainEntries(
    workspaceId: string,
    opts?: { contactId?: string; onlyActive?: boolean }
  ): Promise<AiBrainEntry[]> {
    await ensureWorkspaceDefaults(workspaceId);
    const contactId = opts?.contactId?.trim();
    const onlyActive = Boolean(opts?.onlyActive);

    if (isMongoConnected()) {
      const filter: Record<string, any> = { workspaceId };
      if (onlyActive) filter.active = true;
      if (contactId) {
        filter.$or = [{ scope: 'global' }, { scope: 'user', contactId }];
      }
      const docs = await AiBrainEntryModel.find(filter)
        .sort({ updatedAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...item }) => {
        void _w;
        return item as AiBrainEntry;
      });
    }

    return structuredClone(
      mem.aiBrainEntries
        .filter((item) => {
          if (item.workspaceId !== workspaceId) return false;
          if (onlyActive && !item.active) return false;
          if (contactId && item.scope === 'user' && item.contactId !== contactId) return false;
          return true;
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(({ workspaceId: _w, ...item }) => {
          void _w;
          return item;
        })
    );
  },

  async createAiBrainEntry(
    workspaceId: string,
    payload: Omit<AiBrainEntry, 'id' | 'updatedAt'>
  ): Promise<AiBrainEntry> {
    const created: AiBrainEntry & { workspaceId: string } = {
      ...payload,
      id: `br_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      workspaceId,
      contactId: payload.scope === 'user' ? payload.contactId?.trim() || '' : '',
      contactName: payload.scope === 'user' ? payload.contactName?.trim() || '' : '',
      updatedAt: new Date().toISOString(),
    };
    if (isMongoConnected()) {
      const doc = await AiBrainEntryModel.create(created);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject()) as any;
      void _w;
      return rest as AiBrainEntry;
    }
    mem.aiBrainEntries.unshift(created);
    const { workspaceId: _w, ...rest } = created;
    void _w;
    return structuredClone(rest);
  },

  async updateAiBrainEntry(
    workspaceId: string,
    id: string,
    patch: Partial<Omit<AiBrainEntry, 'id' | 'updatedAt'>>
  ): Promise<AiBrainEntry | null> {
    const nextPatch: Record<string, any> = {
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    if (patch.scope === 'global') {
      nextPatch.contactId = '';
      nextPatch.contactName = '';
    }
    if (isMongoConnected()) {
      const doc = await AiBrainEntryModel.findOneAndUpdate(
        { id, workspaceId },
        { $set: nextPatch },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc) as any;
      void _w;
      return rest as AiBrainEntry;
    }
    const existing = mem.aiBrainEntries.find((b) => b.id === id && b.workspaceId === workspaceId);
    if (!existing) return null;
    Object.assign(existing, nextPatch);
    const { workspaceId: _w, ...rest } = existing;
    void _w;
    return structuredClone(rest);
  },

  async deleteAiBrainEntry(workspaceId: string, id: string): Promise<void> {
    if (isMongoConnected()) {
      await AiBrainEntryModel.deleteOne({ id, workspaceId });
      return;
    }
    mem.aiBrainEntries = mem.aiBrainEntries.filter(
      (b) => !(b.id === id && b.workspaceId === workspaceId)
    );
  },

  async listAiProviders(workspaceId: string): Promise<AiProviderConfigPublic[]> {
    const toPublic = (raw: Record<string, any>): AiProviderConfigPublic => {
      const { workspaceId: _w, apiKeyEncrypted: _k, ...pub } = raw;
      void _w;
      void _k;
      return pub as AiProviderConfigPublic;
    };
    if (isMongoConnected()) {
      const docs = await AiProviderModel.find({ workspaceId })
        .sort({ priority: 1, createdAt: 1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(toPublic);
    }
    return structuredClone(
      mem.aiProviders
        .filter((p) => p.workspaceId === workspaceId)
        .sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt))
        .map(toPublic)
    );
  },

  async listAiProvidersWithSecrets(
    workspaceId: string
  ): Promise<Array<AiProviderConfigPublic & { apiKey: string }>> {
    const mapSecret = (raw: Record<string, any>): AiProviderConfigPublic & { apiKey: string } => {
      const { workspaceId: _w, apiKeyEncrypted, ...pub } = raw;
      void _w;
      let apiKey = '';
      if (apiKeyEncrypted && typeof apiKeyEncrypted === 'string') {
        try {
          apiKey = decryptSecret(apiKeyEncrypted);
        } catch {
          apiKey = '';
        }
      }
      return { ...(pub as AiProviderConfigPublic), apiKey };
    };
    if (isMongoConnected()) {
      const docs = await AiProviderModel.find({ workspaceId, enabled: true })
        .sort({ priority: 1, createdAt: 1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(mapSecret);
    }
    return mem.aiProviders
      .filter((p) => p.workspaceId === workspaceId && p.enabled)
      .sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt))
      .map((p) => mapSecret(p as unknown as Record<string, any>));
  },

  async getAiProviderByIdWithSecret(
    workspaceId: string,
    id: string
  ): Promise<(AiProviderConfigPublic & { apiKey: string }) | null> {
    let raw: Record<string, any> | null = null;
    if (isMongoConnected()) {
      const doc = await AiProviderModel.findOne({ id, workspaceId }).lean<Record<string, any>>();
      if (doc) raw = stripMongoMeta(doc) as Record<string, any>;
    } else {
      const found = mem.aiProviders.find((p) => p.id === id && p.workspaceId === workspaceId);
      if (found) raw = structuredClone(found) as unknown as Record<string, any>;
    }
    if (!raw) return null;
    const { workspaceId: _w, apiKeyEncrypted, ...pub } = raw;
    void _w;
    let apiKey = '';
    if (apiKeyEncrypted && typeof apiKeyEncrypted === 'string') {
      try {
        apiKey = decryptSecret(apiKeyEncrypted);
      } catch {
        apiKey = '';
      }
    }
    return { ...(pub as AiProviderConfigPublic), apiKey };
  },

  async createAiProvider(
    workspaceId: string,
    input: {
      label: string;
      provider: AiProviderKind;
      model: string;
      baseUrl: string;
      apiKey?: string;
      enabled: boolean;
      priority: number;
      isFreeTier: boolean;
    }
  ): Promise<AiProviderConfigPublic> {
    const now = new Date().toISOString();
    const rawKey = (input.apiKey || '').trim();
    const internal: AiProviderConfigInternal & { workspaceId: string } = {
      id: `aip_${crypto.randomBytes(6).toString('hex')}`,
      workspaceId,
      label: input.label.trim(),
      provider: input.provider,
      model: input.model.trim(),
      baseUrl: input.baseUrl.trim(),
      apiKeyEncrypted: rawKey ? encryptSecret(rawKey) : '',
      hasApiKey: Boolean(rawKey),
      maskedApiKey: rawKey ? maskCryptoSecret(rawKey) : '',
      enabled: input.enabled,
      priority: Number.isFinite(input.priority) ? Math.max(1, Math.min(999, Math.round(input.priority))) : 10,
      isFreeTier: input.isFreeTier,
      lastStatus: 'idle',
      lastError: '',
      lastUsedAt: '',
      successCount: 0,
      errorCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    if (isMongoConnected()) {
      await AiProviderModel.create(internal);
    } else {
      mem.aiProviders.push(internal);
    }
    const { workspaceId: _w, apiKeyEncrypted: _k, ...pub } = internal;
    void _w;
    void _k;
    return pub;
  },

  async updateAiProvider(
    workspaceId: string,
    id: string,
    patch: {
      label?: string;
      provider?: AiProviderKind;
      model?: string;
      baseUrl?: string;
      apiKey?: string;
      clearApiKey?: boolean;
      enabled?: boolean;
      priority?: number;
      isFreeTier?: boolean;
    }
  ): Promise<AiProviderConfigPublic | null> {
    const nextPatch: Record<string, any> = { updatedAt: new Date().toISOString() };
    if (patch.label !== undefined) nextPatch.label = patch.label.trim();
    if (patch.provider !== undefined) nextPatch.provider = patch.provider;
    if (patch.model !== undefined) nextPatch.model = patch.model.trim();
    if (patch.baseUrl !== undefined) nextPatch.baseUrl = patch.baseUrl.trim();
    if (patch.enabled !== undefined) nextPatch.enabled = patch.enabled;
    if (patch.isFreeTier !== undefined) nextPatch.isFreeTier = patch.isFreeTier;
    if (patch.priority !== undefined && Number.isFinite(patch.priority)) {
      nextPatch.priority = Math.max(1, Math.min(999, Math.round(patch.priority)));
    }
    if (patch.clearApiKey) {
      nextPatch.apiKeyEncrypted = '';
      nextPatch.hasApiKey = false;
      nextPatch.maskedApiKey = '';
    } else if (patch.apiKey !== undefined && patch.apiKey.trim()) {
      const trimmed = patch.apiKey.trim();
      nextPatch.apiKeyEncrypted = encryptSecret(trimmed);
      nextPatch.hasApiKey = true;
      nextPatch.maskedApiKey = maskCryptoSecret(trimmed);
    }

    if (isMongoConnected()) {
      const doc = await AiProviderModel.findOneAndUpdate(
        { id, workspaceId },
        { $set: nextPatch },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, apiKeyEncrypted: _k, ...pub } = stripMongoMeta(doc) as any;
      void _w;
      void _k;
      return pub as AiProviderConfigPublic;
    }

    const existing = mem.aiProviders.find((p) => p.id === id && p.workspaceId === workspaceId);
    if (!existing) return null;
    Object.assign(existing, nextPatch);
    const { workspaceId: _w, apiKeyEncrypted: _k, ...pub } = existing;
    void _w;
    void _k;
    return structuredClone(pub);
  },

  async deleteAiProvider(workspaceId: string, id: string): Promise<void> {
    if (isMongoConnected()) {
      await AiProviderModel.deleteOne({ id, workspaceId });
      return;
    }
    mem.aiProviders = mem.aiProviders.filter(
      (p) => !(p.id === id && p.workspaceId === workspaceId)
    );
  },

  async recordAiProviderResult(
    workspaceId: string,
    id: string,
    result: { ok: boolean; error?: string }
  ): Promise<void> {
    const now = new Date().toISOString();
    const safeError = result.ok ? '' : String(result.error || 'Provider request failed.').slice(0, 300);
    if (isMongoConnected()) {
      await AiProviderModel.updateOne(
        { id, workspaceId },
        {
          $set: {
            lastStatus: result.ok ? 'ok' : 'error',
            lastError: safeError,
            lastUsedAt: now,
            updatedAt: now,
          },
          $inc: result.ok ? { successCount: 1 } : { errorCount: 1 },
        }
      );
      return;
    }
    const existing = mem.aiProviders.find((p) => p.id === id && p.workspaceId === workspaceId);
    if (!existing) return;
    existing.lastStatus = result.ok ? 'ok' : 'error';
    existing.lastError = safeError;
    existing.lastUsedAt = now;
    existing.updatedAt = now;
    if (result.ok) {
      existing.successCount += 1;
    } else {
      existing.errorCount += 1;
    }
  },

  async listAiUserProfiles(workspaceId: string): Promise<AiUserProfile[]> {
    if (isMongoConnected()) {
      const docs = await AiUserProfileModel.find({ workspaceId })
        .sort({ updatedAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...p }) => {
        void _w;
        return p as AiUserProfile;
      });
    }
    return structuredClone(
      mem.aiUserProfiles
        .filter((p) => p.workspaceId === workspaceId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(({ workspaceId: _w, ...p }) => {
          void _w;
          return p;
        })
    );
  },

  async getAiUserProfile(workspaceId: string, contactId: string): Promise<AiUserProfile | null> {
    if (isMongoConnected()) {
      const doc = await AiUserProfileModel.findOne({ workspaceId, contactId }).lean<
        Record<string, any>
      >();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc) as any;
      void _w;
      return rest as AiUserProfile;
    }
    const found = mem.aiUserProfiles.find(
      (p) => p.workspaceId === workspaceId && p.contactId === contactId
    );
    if (!found) return null;
    const { workspaceId: _w, ...rest } = found;
    void _w;
    return structuredClone(rest);
  },

  async upsertAiUserProfile(
    workspaceId: string,
    contactId: string,
    patch: Partial<
      Pick<
        AiUserProfile,
        | 'conversationId'
        | 'channel'
        | 'collectedName'
        | 'collectedPhone'
        | 'collectedEmail'
        | 'summaryNotes'
        | 'sourceMessage'
      >
    > & { overwrite?: boolean }
  ): Promise<AiUserProfile> {
    const now = new Date().toISOString();
    const existing = await this.getAiUserProfile(workspaceId, contactId);
    const overwrite = Boolean(patch.overwrite);

    const pickStr = (nextVal: string | undefined, prevVal: string): string => {
      if (overwrite && nextVal !== undefined) return nextVal.trim();
      const cleaned = (nextVal || '').trim();
      return cleaned || prevVal || '';
    };

    let mergedNotes = existing?.summaryNotes || '';
    if (overwrite && patch.summaryNotes !== undefined) {
      mergedNotes = patch.summaryNotes.trim();
    } else if (patch.summaryNotes?.trim()) {
      const note = patch.summaryNotes.trim();
      if (!mergedNotes) {
        mergedNotes = note;
      } else if (!mergedNotes.toLowerCase().includes(note.toLowerCase())) {
        mergedNotes = `${mergedNotes}\n${note}`.slice(0, 2000);
      }
    }

    let lockedName = '';
    if (isMongoConnected()) {
      const cDoc = await ContactModel.findOne({ id: contactId, workspaceId })
        .select('name')
        .lean<{ name?: string }>();
      if (cDoc?.name && !isPlaceholderContactValue(cDoc.name)) {
        lockedName = cDoc.name.trim();
      }
    } else {
      const c = mem.contacts.find((item) => item.id === contactId && item.workspaceId === workspaceId);
      if (c?.name && !isPlaceholderContactValue(c.name)) {
        lockedName = c.name.trim();
      }
    }
    if (!lockedName && existing?.collectedName && !isPlaceholderContactValue(existing.collectedName)) {
      lockedName = existing.collectedName.trim();
    }

    const record: AiUserProfile & { workspaceId: string } = {
      id: existing?.id || `aup_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      workspaceId,
      contactId,
      conversationId: patch.conversationId || existing?.conversationId || '',
      channel: patch.channel || existing?.channel || 'webchat',
      collectedName: lockedName || pickStr(patch.collectedName, existing?.collectedName || ''),
      collectedPhone: pickStr(patch.collectedPhone, existing?.collectedPhone || ''),
      collectedEmail: pickStr(patch.collectedEmail, existing?.collectedEmail || ''),
      summaryNotes: mergedNotes,
      sourceMessage: patch.sourceMessage?.trim() || existing?.sourceMessage || '',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    if (isMongoConnected()) {
      const doc = await AiUserProfileModel.findOneAndUpdate(
        { workspaceId, contactId },
        { $set: record },
        { upsert: true, returnDocument: 'after' }
      ).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      await syncLeadInfoToContact(workspaceId, contactId, rest as AiUserProfile);
      return rest as AiUserProfile;
    }

    const idx = mem.aiUserProfiles.findIndex(
      (p) => p.workspaceId === workspaceId && p.contactId === contactId
    );
    if (idx >= 0) {
      mem.aiUserProfiles[idx] = record;
    } else {
      mem.aiUserProfiles.unshift(record);
    }
    const { workspaceId: _w, ...rest } = record;
    void _w;
    await syncLeadInfoToContact(workspaceId, contactId, rest);
    return structuredClone(rest);
  },

  async deleteAiUserProfile(workspaceId: string, contactId: string): Promise<void> {
    if (isMongoConnected()) {
      await AiUserProfileModel.deleteOne({ workspaceId, contactId });
      return;
    }
    mem.aiUserProfiles = mem.aiUserProfiles.filter(
      (p) => !(p.workspaceId === workspaceId && p.contactId === contactId)
    );
  },

  async recordAiUsage(
    workspaceId: string,
    opts: { isAutoReply?: boolean; kind?: 'reply' | 'summary' | 'suggestion' } = {}
  ): Promise<void> {
    await ensureWorkspaceDefaults(workspaceId);
    const today = new Date().toISOString().slice(0, 10);
    const kind = opts.kind || 'reply';
    const creditsDelta = 1;
    const repliesDelta = kind === 'reply' || kind === 'suggestion' ? 1 : 0;
    const summariesDelta = kind === 'summary' ? 1 : 0;
    const autoDelta = opts.isAutoReply ? 1 : 0;

    if (isMongoConnected()) {
      const doc = await AiUsageModel.findOne({ workspaceId });
      if (!doc) return;
      doc.creditsUsed = (doc.creditsUsed || 0) + creditsDelta;
      doc.repliesGenerated = (doc.repliesGenerated || 0) + repliesDelta;
      doc.summariesGenerated = (doc.summariesGenerated || 0) + summariesDelta;
      const daily = Array.isArray(doc.dailyCredits) ? doc.dailyCredits : [];
      const existing = daily.find((d: { date?: string }) => d.date === today);
      if (existing) {
        existing.credits = (existing.credits || 0) + creditsDelta;
        existing.autoReplies = (existing.autoReplies || 0) + autoDelta;
      } else {
        daily.push({ date: today, credits: creditsDelta, autoReplies: autoDelta });
        doc.dailyCredits = daily.slice(-14) as any;
      }
      await doc.save();
      return;
    }

    const usage = mem.aiUsage.get(workspaceId) ?? structuredClone(DEFAULT_AI_USAGE);
    usage.creditsUsed += creditsDelta;
    usage.repliesGenerated += repliesDelta;
    usage.summariesGenerated += summariesDelta;
    const existing = usage.dailyCredits.find((d) => d.date === today);
    if (existing) {
      existing.credits += creditsDelta;
      existing.autoReplies += autoDelta;
    } else {
      usage.dailyCredits.push({ date: today, credits: creditsDelta, autoReplies: autoDelta });
      usage.dailyCredits = usage.dailyCredits.slice(-14);
    }
    mem.aiUsage.set(workspaceId, usage);
  },

  async recordAiIntent(workspaceId: string, intentLabel: string): Promise<void> {
    const clean = intentLabel.trim().slice(0, 48);
    if (!clean) return;
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const doc = await AiUsageModel.findOne({ workspaceId });
      if (!doc) return;
      const list = Array.isArray(doc.intentBreakdown) ? [...doc.intentBreakdown] : [];
      const existing = list.find(
        (item: { intent?: string; count?: number }) =>
          String(item.intent || '').toLowerCase() === clean.toLowerCase()
      );
      if (existing) {
        existing.count = (existing.count || 0) + 1;
      } else {
        list.push({ intent: clean, count: 1 });
      }
      list.sort((a: { count?: number }, b: { count?: number }) => (b.count || 0) - (a.count || 0));
      doc.intentBreakdown = list.slice(0, 10) as any;
      await doc.save();
      return;
    }
    const usage = mem.aiUsage.get(workspaceId) ?? structuredClone(DEFAULT_AI_USAGE);
    const existing = usage.intentBreakdown.find(
      (item) => item.intent.toLowerCase() === clean.toLowerCase()
    );
    if (existing) {
      existing.count += 1;
    } else {
      usage.intentBreakdown.push({ intent: clean, count: 1 });
    }
    usage.intentBreakdown.sort((a, b) => b.count - a.count);
    usage.intentBreakdown = usage.intentBreakdown.slice(0, 10);
    mem.aiUsage.set(workspaceId, usage);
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
        { upsert: true, returnDocument: 'after' }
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

  async getWorkspaceSubscription(workspaceId: string): Promise<SubscriptionState> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const subDoc = await SubscriptionModel.findOne({ workspaceId }).lean<Record<string, any>>();
      if (subDoc) {
        const { workspaceId: _w, ...rawSub } = stripMongoMeta(subDoc) as any;
        void _w;
        return {
          ...createDefaultSubscription(),
          ...rawSub,
          currency: 'BDT',
          renewsAt: rawSub.renewsAt || computeRenewalDate(rawSub.cadence || 'monthly'),
        };
      }
      const wsDoc = await WorkspaceModel.findOne({ id: workspaceId }).lean<Record<string, any>>();
      return {
        ...createDefaultSubscription(),
        planId:
          wsDoc?.plan === 'Growth' || wsDoc?.plan === 'Scale' || wsDoc?.plan === 'Starter'
            ? wsDoc.plan
            : 'Starter',
      };
    }
    const rawSub = mem.subscriptions.get(workspaceId);
    if (rawSub) {
      return {
        ...createDefaultSubscription(),
        ...rawSub,
        currency: 'BDT',
        renewsAt: rawSub.renewsAt || computeRenewalDate(rawSub.cadence || 'monthly'),
      };
    }
    const ws = mem.workspaces.find((w) => w.id === workspaceId);
    return {
      ...createDefaultSubscription(),
      planId: ws?.plan ?? 'Starter',
    };
  },

  async getWorkspacePlan(workspaceId: string): Promise<PlanId> {
    const sub = await this.getWorkspaceSubscription(workspaceId);
    return sub.planId;
  },

  async getWorkspaceChannelEntitlements(workspaceId: string): Promise<ChannelEntitlements> {
    const sub = await this.getWorkspaceSubscription(workspaceId);
    return getChannelEntitlements(sub);
  },

  async getActiveSocialChannelTypes(workspaceId: string): Promise<Set<ChannelType>> {
    const [channels, msCfg, tgCfg] = await Promise.all([
      this.listChannels(workspaceId, true),
      this.getMessengerConfig(workspaceId),
      this.getTelegramConfig(workspaceId),
    ]);
    const active = new Set<ChannelType>();
    for (const ch of channels) {
      if (ch.status !== 'disconnected' && ALL_SOCIAL_CHANNELS.includes(ch.type)) {
        active.add(ch.type);
      }
    }
    const msConfigured = Boolean(
      msCfg.pageId ||
        msCfg.pageName ||
        msCfg.pageAccessToken ||
        msCfg.verifiedAt ||
        process.env.MESSENGER_PAGE_ACCESS_TOKEN?.trim()
    );
    if (msConfigured && !msCfg.disconnected) {
      active.add('facebook');
    }
    const tgConfigured = Boolean(
      tgCfg.botToken ||
        tgCfg.botUsername ||
        tgCfg.verifiedAt ||
        process.env.TELEGRAM_BOT_TOKEN?.trim()
    );
    if (tgConfigured && !tgCfg.disconnected) {
      active.add('telegram');
    }
    return active;
  },

  async syncChannelsWithPackage(
    workspaceId: string,
    sub: SubscriptionState,
    opts: { reactivateAllowed?: boolean } = {}
  ): Promise<void> {
    const ent = getChannelEntitlements(sub);
    const [channels, msCfg, tgCfg] = await Promise.all([
      this.listChannels(workspaceId, true),
      this.getMessengerConfig(workspaceId),
      this.getTelegramConfig(workspaceId),
    ]);

    const msConfigured = Boolean(
      msCfg.pageId ||
        msCfg.pageName ||
        msCfg.pageAccessToken ||
        msCfg.verifiedAt ||
        process.env.MESSENGER_PAGE_ACCESS_TOKEN?.trim()
    );
    const tgConfigured = Boolean(
      tgCfg.botToken ||
        tgCfg.botUsername ||
        tgCfg.verifiedAt ||
        process.env.TELEGRAM_BOT_TOKEN?.trim()
    );

    if (!ent.packageActive) {
      // No active package: deactivate all channels while preserving credentials/tokens
      if (isMongoConnected()) {
        await ChannelModel.updateMany({ workspaceId }, { $set: { status: 'disconnected' } });
      } else {
        for (const ch of mem.channels) {
          if (ch.workspaceId === workspaceId) ch.status = 'disconnected';
        }
      }
      if (!msCfg.disconnected) {
        await this.updateMessengerConfig(workspaceId, { disconnected: true });
      }
      if (!tgCfg.disconnected) {
        await this.updateTelegramConfig(workspaceId, { disconnected: true });
      }
      return;
    }

    const allowedSet = new Set<ChannelType>(ent.allowedChannelTypes);
    const usedSocial = new Set<ChannelType>();

    // Helper: check if a social channel fits in the package limit
    const canKeepSocial = (type: ChannelType): boolean => {
      if (!allowedSet.has(type)) return false;
      if (usedSocial.has(type)) return true;
      if (ent.maxSocialChannels === null || usedSocial.size < ent.maxSocialChannels) {
        usedSocial.add(type);
        return true;
      }
      return false;
    };

    // Prioritize configured Messenger & Telegram when reactivating or enforcing limits
    if (tgConfigured && (opts.reactivateAllowed || !tgCfg.disconnected)) {
      const keepTg = canKeepSocial('telegram');
      if (keepTg && tgCfg.disconnected && opts.reactivateAllowed) {
        await this.updateTelegramConfig(workspaceId, { disconnected: false });
      } else if (!keepTg && !tgCfg.disconnected) {
        await this.updateTelegramConfig(workspaceId, { disconnected: true });
      }
    }

    if (msConfigured && (opts.reactivateAllowed || !msCfg.disconnected)) {
      const keepMs = canKeepSocial('facebook');
      if (keepMs && msCfg.disconnected && opts.reactivateAllowed) {
        await this.updateMessengerConfig(workspaceId, { disconnected: false });
      } else if (!keepMs && !msCfg.disconnected) {
        await this.updateMessengerConfig(workspaceId, { disconnected: true });
      }
    }

    // Reconcile stored channel accounts
    for (const ch of channels) {
      const isActive = ch.status !== 'disconnected';
      if (!isActive && !opts.reactivateAllowed) continue;

      let shouldStayActive = false;
      if (ch.type === 'webchat') {
        shouldStayActive = ent.widgetAccess;
      } else if (ALL_SOCIAL_CHANNELS.includes(ch.type)) {
        shouldStayActive = canKeepSocial(ch.type);
      } else {
        shouldStayActive = allowedSet.has(ch.type);
      }

      if (shouldStayActive && !isActive && opts.reactivateAllowed) {
        const nextStatus = ch.type === 'tiktok' || ch.type === 'linkedin' ? 'attention' : 'connected';
        await this.updateChannel(workspaceId, ch.id, { status: nextStatus });
      } else if (!shouldStayActive && isActive) {
        await this.updateChannel(workspaceId, ch.id, { status: 'disconnected' });
      }
    }
  },

  async createBillingInvoice(
    workspaceId: string,
    invoice: BillingInvoice
  ): Promise<BillingInvoice> {
    await ensureWorkspaceDefaults(workspaceId);
    const record = { ...invoice, currency: 'BDT' as const };
    if (isMongoConnected()) {
      await InvoiceModel.create({ ...record, workspaceId });
      return record;
    }
    mem.invoices.unshift({ ...record, workspaceId });
    return structuredClone(record);
  },

  async createPaymentTransaction(
    workspaceId: string,
    payment: PaymentTransaction
  ): Promise<PaymentTransaction> {
    await ensureWorkspaceDefaults(workspaceId);
    const record = { ...payment, currency: 'BDT' as const };
    if (isMongoConnected()) {
      await PaymentTransactionModel.create({ ...record, workspaceId });
      return record;
    }
    mem.payments.unshift({ ...record, workspaceId });
    return structuredClone(record);
  },

  async getBillingInvoiceById(
    workspaceId: string,
    invoiceId: string
  ): Promise<BillingInvoice | null> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const doc = await InvoiceModel.findOne({ workspaceId, id: invoiceId }).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc)!;
      void _w;
      return { ...rest, currency: 'BDT' as const } as BillingInvoice;
    }
    const found = mem.invoices.find((i) => i.workspaceId === workspaceId && i.id === invoiceId);
    if (!found) return null;
    const { workspaceId: _w, ...rest } = found;
    void _w;
    return structuredClone({ ...rest, currency: 'BDT' as const });
  },

  async markBillingInvoicePaid(
    workspaceId: string,
    invoiceId: string,
    paymentInfo: { paymentMethod?: string; transactionRef?: string }
  ): Promise<{ invoice: BillingInvoice; payment: PaymentTransaction } | null> {
    await ensureWorkspaceDefaults(workspaceId);
    const existing = await this.getBillingInvoiceById(workspaceId, invoiceId);
    if (!existing) return null;
    if (existing.status === 'Paid') {
      const existingPay = isMongoConnected()
        ? await PaymentTransactionModel.findOne({ workspaceId, invoiceId }).lean<Record<string, any>>()
        : mem.payments.find((p) => p.workspaceId === workspaceId && p.invoiceId === invoiceId);
      if (existingPay) {
        const cleanPay = isMongoConnected()
          ? (({ workspaceId: _w, ...rest }) => {
              void _w;
              return rest;
            })(stripMongoMeta(existingPay) as any)
          : (({ workspaceId: _w, ...rest }) => {
              void _w;
              return rest;
            })(existingPay as any);
        return { invoice: existing, payment: cleanPay as PaymentTransaction };
      }
    }

    const updatedMethod = paymentInfo.paymentMethod?.trim() || existing.paymentMethod || 'Manual Payment';
    const updatedRef = paymentInfo.transactionRef?.trim() || existing.transactionRef || '';
    const today = new Date().toISOString().slice(0, 10);
    const payment: PaymentTransaction = {
      id: `PAY-${today.replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      date: today,
      amount: existing.amount,
      currency: 'BDT',
      method: updatedMethod,
      reference: updatedRef,
      status: 'Succeeded',
      invoiceId: existing.id,
    };

    const updatedInvoice: BillingInvoice = {
      ...existing,
      status: 'Paid',
      paymentMethod: updatedMethod,
      transactionRef: updatedRef,
    };

    if (isMongoConnected()) {
      await Promise.all([
        InvoiceModel.updateOne(
          { workspaceId, id: invoiceId },
          {
            $set: {
              status: 'Paid',
              paymentMethod: updatedMethod,
              transactionRef: updatedRef,
            },
          }
        ),
        PaymentTransactionModel.create({ ...payment, workspaceId }),
      ]);
      return { invoice: updatedInvoice, payment };
    }

    const idx = mem.invoices.findIndex((i) => i.workspaceId === workspaceId && i.id === invoiceId);
    if (idx !== -1) {
      mem.invoices[idx] = { ...updatedInvoice, workspaceId };
    }
    mem.payments.unshift({ ...payment, workspaceId });
    return {
      invoice: structuredClone(updatedInvoice),
      payment: structuredClone(payment),
    };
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
        InvoiceModel.find({ workspaceId }).sort({ createdAt: -1 }).lean<Record<string, any>[]>(),
        PaymentTransactionModel.find({ workspaceId })
          .sort({ createdAt: -1 })
          .lean<Record<string, any>[]>(),
        SubscriptionModel.findOne({ workspaceId }).lean<Record<string, any>>(),
        this.listAuditLogs(workspaceId),
      ]);
      const { workspaceId: _w, ...rawSub } = stripMongoMeta(subDoc!) as any;
      void _w;
      const subscription: SubscriptionState = {
        ...createDefaultSubscription(),
        ...rawSub,
        currency: 'BDT',
        renewsAt: rawSub.renewsAt || computeRenewalDate(rawSub.cadence || 'monthly'),
      };
      return {
        invoices: stripMongoList(invDocs).map(({ workspaceId: _w1, ...i }) => {
          void _w1;
          return { ...i, currency: 'BDT' } as BillingInvoice;
        }),
        payments: stripMongoList(payDocs).map(({ workspaceId: _w2, ...p }) => {
          void _w2;
          return { ...p, currency: 'BDT' } as PaymentTransaction;
        }),
        subscription,
        auditLogs,
      };
    }

    const rawSub = mem.subscriptions.get(workspaceId) ?? createDefaultSubscription();
    const subscription: SubscriptionState = {
      ...createDefaultSubscription(),
      ...rawSub,
      currency: 'BDT',
      renewsAt: rawSub.renewsAt || computeRenewalDate(rawSub.cadence || 'monthly'),
    };
    return {
      invoices: structuredClone(
        mem.invoices
          .filter((i) => i.workspaceId === workspaceId)
          .map(({ workspaceId: _w, ...i }) => {
            void _w;
            return { ...i, currency: 'BDT' as const };
          })
      ),
      payments: structuredClone(
        mem.payments
          .filter((p) => p.workspaceId === workspaceId)
          .map(({ workspaceId: _w, ...p }) => {
            void _w;
            return { ...p, currency: 'BDT' as const };
          })
      ),
      subscription: structuredClone(subscription),
      auditLogs: await this.listAuditLogs(workspaceId),
    };
  },

  async updateSubscription(
    workspaceId: string,
    patch: Partial<SubscriptionState>
  ): Promise<SubscriptionState> {
    await ensureWorkspaceDefaults(workspaceId);
    const prevSub = await this.getWorkspaceSubscription(workspaceId);
    const wasActive = isSubscriptionActive(prevSub);

    const normalizedPatch: Partial<SubscriptionState> = {
      ...patch,
      currency: 'BDT',
    };
    const nextPlanDef = patch.planId ? getPlanDefinition(patch.planId) : null;

    if (isMongoConnected()) {
      const doc = await SubscriptionModel.findOneAndUpdate(
        { workspaceId },
        { $set: normalizedPatch },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      if (patch.planId && nextPlanDef) {
        await Promise.all([
          WorkspaceModel.updateOne({ id: workspaceId }, { $set: { plan: patch.planId } }),
          AiUsageModel.updateOne(
            { workspaceId },
            { $set: { creditsLimit: nextPlanDef.aiCreditsLimit } }
          ),
        ]);
      }
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      const updated: SubscriptionState = {
        ...createDefaultSubscription(),
        ...rest,
        currency: 'BDT',
        renewsAt: rest.renewsAt || computeRenewalDate(rest.cadence || 'monthly'),
      };
      const isNowActive = isSubscriptionActive(updated);
      const reactivateAllowed = (!wasActive && isNowActive) || (patch.planId !== undefined && patch.planId !== prevSub.planId && isNowActive);
      await this.syncChannelsWithPackage(workspaceId, updated, { reactivateAllowed });
      return updated;
    }

    const current = mem.subscriptions.get(workspaceId) ?? createDefaultSubscription();
    const updated: SubscriptionState = {
      ...current,
      ...normalizedPatch,
      renewsAt:
        normalizedPatch.renewsAt ||
        current.renewsAt ||
        computeRenewalDate(normalizedPatch.cadence || current.cadence || 'monthly'),
    };
    mem.subscriptions.set(workspaceId, updated);
    if (patch.planId && nextPlanDef) {
      const ws = mem.workspaces.find((w) => w.id === workspaceId);
      if (ws) ws.plan = patch.planId;
      const usage = mem.aiUsage.get(workspaceId);
      if (usage) usage.creditsLimit = nextPlanDef.aiCreditsLimit;
    }
    const isNowActive = isSubscriptionActive(updated);
    const reactivateAllowed = (!wasActive && isNowActive) || (patch.planId !== undefined && patch.planId !== prevSub.planId && isNowActive);
    await this.syncChannelsWithPackage(workspaceId, updated, { reactivateAllowed });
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
      webhookConfig: structuredClone(mem.webhookConfigs.get(workspaceId) ?? DEFAULT_WEBHOOK_CONFIG),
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
        { upsert: true, returnDocument: 'after' }
      ).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as WebhookEndpointConfig;
    }
    mem.webhookConfigs.set(workspaceId, structuredClone(config));
    return structuredClone(config);
  },

  async getSmtpConfig(workspaceId: string): Promise<SmtpConfig> {
    const empty: SmtpConfig = {
      enabled: false,
      host: '',
      port: 587,
      secure: false,
      user: '',
      password: '',
      fromName: 'RelayDesk',
      fromEmail: '',
      appPublicUrl: '',
      lastTestedAt: '',
      lastTestStatus: '',
      lastTestError: '',
      updatedAt: '',
    };
    if (!workspaceId) return empty;
    if (isMongoConnected()) {
      const doc = await SmtpConfigModel.findOne({ workspaceId }).lean<Record<string, any>>();
      if (!doc) return empty;
      return {
        enabled: Boolean(doc.enabled),
        host: String(doc.host || ''),
        port: Number(doc.port) || 587,
        secure: Boolean(doc.secure),
        user: String(doc.user || ''),
        password: decryptSecret(String(doc.passwordEncrypted || '')),
        fromName: String(doc.fromName || 'RelayDesk'),
        fromEmail: String(doc.fromEmail || ''),
        appPublicUrl: String(doc.appPublicUrl || ''),
        lastTestedAt: String(doc.lastTestedAt || ''),
        lastTestStatus: (doc.lastTestStatus === 'success' || doc.lastTestStatus === 'error'
          ? doc.lastTestStatus
          : '') as SmtpConfig['lastTestStatus'],
        lastTestError: String(doc.lastTestError || ''),
        updatedAt: String(doc.updatedAt || ''),
      };
    }
    const stored = mem.smtpConfigs.get(workspaceId);
    if (!stored) return empty;
    const { passwordEncrypted, ...rest } = stored;
    return {
      ...structuredClone(rest),
      password: decryptSecret(passwordEncrypted),
    };
  },

  async getAnyActiveSmtpConfig(): Promise<SmtpConfig | null> {
    if (isMongoConnected()) {
      const docs = await SmtpConfigModel.find({ enabled: true })
        .sort({ updatedAt: -1 })
        .lean<Record<string, any>[]>();
      for (const doc of docs) {
        const password = decryptSecret(String(doc.passwordEncrypted || ''));
        if (doc.host && doc.user && password) {
          return {
            enabled: true,
            host: String(doc.host),
            port: Number(doc.port) || 587,
            secure: Boolean(doc.secure),
            user: String(doc.user),
            password,
            fromName: String(doc.fromName || 'RelayDesk'),
            fromEmail: String(doc.fromEmail || ''),
            appPublicUrl: String(doc.appPublicUrl || ''),
            lastTestedAt: String(doc.lastTestedAt || ''),
            lastTestStatus: (doc.lastTestStatus === 'success' || doc.lastTestStatus === 'error'
              ? doc.lastTestStatus
              : '') as SmtpConfig['lastTestStatus'],
            lastTestError: String(doc.lastTestError || ''),
            updatedAt: String(doc.updatedAt || ''),
          };
        }
      }
      return null;
    }
    const entries = Array.from(mem.smtpConfigs.values()).sort((a, b) =>
      String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
    );
    for (const entry of entries) {
      if (!entry.enabled) continue;
      const password = decryptSecret(entry.passwordEncrypted);
      if (entry.host && entry.user && password) {
        const { passwordEncrypted: _p, ...rest } = entry;
        void _p;
        return { ...structuredClone(rest), password };
      }
    }
    return null;
  },

  async getSmtpPublicConfig(workspaceId: string): Promise<SmtpPublicConfig> {
    const cfg = await dataStore.getSmtpConfig(workspaceId);
    const panelConfigured = Boolean(cfg.enabled && cfg.host && cfg.user && cfg.password);
    const envHasEmail = Boolean(
      process.env.RESEND_API_KEY?.trim() ||
        (process.env.SMTP_HOST?.trim() &&
          process.env.SMTP_USER?.trim() &&
          process.env.SMTP_PASS?.trim())
    );
    const source: SmtpPublicConfig['source'] = panelConfigured
      ? 'panel'
      : envHasEmail
      ? 'env'
      : 'none';
    const { password, ...publicFields } = cfg;
    return {
      ...publicFields,
      hasPassword: Boolean(password),
      maskedPassword: maskCryptoSecret(password),
      source,
      configured: panelConfigured || envHasEmail,
    };
  },

  async updateSmtpConfig(
    workspaceId: string,
    patch: {
      enabled: boolean;
      host: string;
      port: number;
      secure: boolean;
      user: string;
      password?: string;
      clearPassword?: boolean;
      fromName: string;
      fromEmail: string;
      appPublicUrl: string;
    }
  ): Promise<SmtpPublicConfig> {
    const existing = await dataStore.getSmtpConfig(workspaceId);
    let nextPassword = existing.password;
    if (patch.clearPassword) {
      nextPassword = '';
    } else if (typeof patch.password === 'string' && patch.password.trim().length > 0) {
      nextPassword = patch.password;
    }
    const storedRecord: Omit<SmtpConfig, 'password'> & { passwordEncrypted: string } = {
      enabled: Boolean(patch.enabled),
      host: patch.host.trim(),
      port: patch.port,
      secure: Boolean(patch.secure),
      user: patch.user.trim(),
      passwordEncrypted: encryptSecret(nextPassword),
      fromName: patch.fromName.trim() || 'RelayDesk',
      fromEmail: patch.fromEmail.trim(),
      appPublicUrl: patch.appPublicUrl.trim(),
      lastTestedAt: existing.lastTestedAt,
      lastTestStatus: existing.lastTestStatus,
      lastTestError: existing.lastTestError,
      updatedAt: new Date().toISOString(),
    };

    if (isMongoConnected()) {
      await SmtpConfigModel.findOneAndUpdate(
        { workspaceId },
        { $set: { ...storedRecord, workspaceId } },
        { upsert: true, returnDocument: 'after' }
      );
    } else {
      mem.smtpConfigs.set(workspaceId, structuredClone(storedRecord));
    }
    return dataStore.getSmtpPublicConfig(workspaceId);
  },

  async recordSmtpTestResult(
    workspaceId: string,
    result: { ok: boolean; error?: string }
  ): Promise<SmtpPublicConfig> {
    const lastTestedAt = new Date().toISOString();
    const lastTestStatus: SmtpConfig['lastTestStatus'] = result.ok ? 'success' : 'error';
    const lastTestError = result.ok ? '' : String(result.error || '').slice(0, 300);

    if (isMongoConnected()) {
      await SmtpConfigModel.findOneAndUpdate(
        { workspaceId },
        { $set: { lastTestedAt, lastTestStatus, lastTestError, workspaceId } },
        { upsert: true }
      );
    } else {
      const existing = mem.smtpConfigs.get(workspaceId) ?? {
        enabled: false,
        host: '',
        port: 587,
        secure: false,
        user: '',
        passwordEncrypted: '',
        fromName: 'RelayDesk',
        fromEmail: '',
        appPublicUrl: '',
        lastTestedAt: '',
        lastTestStatus: '' as const,
        lastTestError: '',
        updatedAt: '',
      };
      mem.smtpConfigs.set(workspaceId, {
        ...existing,
        lastTestedAt,
        lastTestStatus,
        lastTestError,
      });
    }
    return dataStore.getSmtpPublicConfig(workspaceId);
  },

  async getWidgetConfig(workspaceId: string): Promise<ChatWidgetConfig> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const doc = await WidgetConfigModel.findOne({ workspaceId }).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as ChatWidgetConfig;
    }
    return structuredClone(mem.widgetConfigs.get(workspaceId) ?? DEFAULT_WIDGET_CONFIG);
  },

  async updateWidgetConfig(
    workspaceId: string,
    config: ChatWidgetConfig
  ): Promise<ChatWidgetConfig> {
    if (isMongoConnected()) {
      const doc = await WidgetConfigModel.findOneAndUpdate(
        { workspaceId },
        { $set: { ...config, workspaceId } },
        { upsert: true, returnDocument: 'after' }
      ).lean<Record<string, any>>();
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc!) as any;
      void _w;
      return rest as ChatWidgetConfig;
    }
    mem.widgetConfigs.set(workspaceId, structuredClone(config));
    return structuredClone(config);
  },

  // ---------------- FACEBOOK MESSENGER (PERSISTED IN MONGODB) ----------------
  async listMessengerWorkspaceIds(): Promise<string[]> {
    const ids = new Set<string>();
    if (isMongoConnected()) {
      const cfgs = await MessengerConfigModel.find({}).select('workspaceId').lean<Array<{ workspaceId?: string }>>();
      for (const c of cfgs) {
        if (c.workspaceId) ids.add(String(c.workspaceId));
      }
      const workspaces = await WorkspaceModel.find({}).select('id').lean<Array<{ id?: string }>>();
      for (const w of workspaces) {
        if (w.id) ids.add(String(w.id));
      }
      return [...ids];
    }
    for (const wsId of mem.messengerConfigs.keys()) {
      ids.add(wsId);
    }
    for (const w of mem.workspaces) {
      ids.add(w.id);
    }
    return [...ids];
  },

  async resolveMessengerWorkspaceId(pageId?: string, verifyToken?: string): Promise<string> {
    if (isMongoConnected()) {
      if (pageId) {
        const byPage = await MessengerConfigModel.findOne({ pageId }).lean<Record<string, any>>();
        if (byPage?.workspaceId) return String(byPage.workspaceId);
      }
      if (verifyToken) {
        const byToken = await MessengerConfigModel.findOne({ verifyToken }).lean<Record<string, any>>();
        if (byToken?.workspaceId) return String(byToken.workspaceId);
      }
      const anyCfg = await MessengerConfigModel.findOne({}).lean<Record<string, any>>();
      if (anyCfg?.workspaceId) return String(anyCfg.workspaceId);
      const anyWs = await WorkspaceModel.findOne({}).lean<Record<string, any>>();
      if (anyWs?.id) return String(anyWs.id);
      return 'default';
    }
    if (pageId) {
      for (const [wsId, cfg] of mem.messengerConfigs.entries()) {
        if (cfg.pageId === pageId) return wsId;
      }
    }
    if (verifyToken) {
      for (const [wsId, cfg] of mem.messengerConfigs.entries()) {
        if (cfg.verifyToken === verifyToken) return wsId;
      }
    }
    const firstCfg = mem.messengerConfigs.keys().next().value;
    if (firstCfg) return firstCfg;
    if (mem.workspaces[0]?.id) return mem.workspaces[0].id;
    return 'default';
  },

  async getMessengerConfig(workspaceId: string): Promise<StoredMessengerConfig> {
    const resolvedWs = workspaceId || (await this.resolveMessengerWorkspaceId());
    if (isMongoConnected()) {
      let doc = await MessengerConfigModel.findOne({ workspaceId: resolvedWs }).lean<Record<string, any>>();
      if (!doc) {
        const init = defaultMessengerConfig(resolvedWs);
        await MessengerConfigModel.create(init);
        doc = init;
      }
      return stripMongoMeta(doc) as StoredMessengerConfig;
    }
    if (!mem.messengerConfigs.has(resolvedWs)) {
      mem.messengerConfigs.set(resolvedWs, defaultMessengerConfig(resolvedWs));
    }
    return structuredClone(mem.messengerConfigs.get(resolvedWs)!);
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
        { returnDocument: 'after' }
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
    timestampIso: string,
    displayName?: string,
    avatarUrl?: string
  ): Promise<Contact> {
    const contactId = `ct_fb_${psid}`;
    const cleanName = displayName?.trim() || '';
    const cleanAvatar =
      avatarUrl &&
      (avatarUrl.startsWith('https://') || avatarUrl.startsWith('/api/messenger/avatar/'))
        ? avatarUrl
        : undefined;
    if (isMongoConnected()) {
      const existing = await ContactModel.findOne({ id: contactId, workspaceId });
      if (existing) {
        let dirty = false;
        if (!existing.lastSeenAt || timestampIso > existing.lastSeenAt) {
          existing.lastSeenAt = timestampIso;
          dirty = true;
        }
        if (cleanName && existing.name.startsWith('Messenger User ')) {
          existing.name = cleanName;
          existing.identities = [{ channel: 'facebook', handle: cleanName, verified: true }] as any;
          dirty = true;
        }
        if (cleanAvatar && existing.avatarUrl !== cleanAvatar) {
          existing.avatarUrl = cleanAvatar;
          dirty = true;
        }
        if (dirty) {
          await existing.save();
        }
        const { workspaceId: _w, psid: _p, ...rest } = stripMongoMeta(existing.toObject()) as any;
        void _w;
        void _p;
        return rest as Contact;
      }
      const shortId = psid.slice(-6);
      const created = {
        id: contactId,
        workspaceId,
        psid,
        name: cleanName || `Messenger User ${shortId}`,
        email: '',
        phone: '',
        location: 'Facebook Messenger',
        lifecycleStage: 'Lead' as const,
        avatarUrl: cleanAvatar,
        tags: ['Messenger'],
        customFields: [{ id: `cf_psid_${psid}`, key: 'Messenger PSID', value: psid }],
        identities: [
          {
            channel: 'facebook' as const,
            handle: cleanName || `PSID ${psid}`,
            verified: true,
          },
        ],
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
      if (!existing.lastSeenAt || timestampIso > existing.lastSeenAt) {
        existing.lastSeenAt = timestampIso;
      }
      if (cleanName && existing.name.startsWith('Messenger User ')) {
        existing.name = cleanName;
        existing.identities = [{ channel: 'facebook', handle: cleanName, verified: true }];
      }
      if (cleanAvatar && existing.avatarUrl !== cleanAvatar) {
        existing.avatarUrl = cleanAvatar;
      }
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
      name: cleanName || `Messenger User ${shortId}`,
      email: '',
      phone: '',
      location: 'Facebook Messenger',
      lifecycleStage: 'Lead',
      avatarUrl: cleanAvatar,
      tags: ['Messenger'],
      customFields: [{ id: `cf_psid_${psid}`, key: 'Messenger PSID', value: psid }],
      identities: [
        {
          channel: 'facebook',
          handle: cleanName || `PSID ${psid}`,
          verified: true,
        },
      ],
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
    const desiredSubject = pageName ? `Messenger · ${pageName}` : `Messenger · ${contact.name}`;
    if (isMongoConnected()) {
      const existing = await ConversationModel.findOne({ id: convId, workspaceId });
      if (existing) {
        if (
          pageName &&
          existing.subject.startsWith('Messenger · Messenger User ')
        ) {
          existing.subject = desiredSubject;
          await existing.save();
        }
        const { workspaceId: _w, ...rest } = stripMongoMeta(existing.toObject()) as any;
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
        subject: desiredSubject,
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
      if (pageName && existing.subject.startsWith('Messenger · Messenger User ')) {
        existing.subject = desiredSubject;
      }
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
      subject: desiredSubject,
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
      if (!conv.messages.some((m: { id?: string }) => m.id === msg.id)) {
        conv.messages.push(msg as any);
        conv.messages.sort((a: { createdAt?: string }, b: { createdAt?: string }) =>
          String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
        );
      }
      if (!opts.isInternalNote) {
        const latestPublic = [...conv.messages]
          .reverse()
          .find((m: { isInternalNote?: boolean }) => !m.isInternalNote) as
          | { content: string; createdAt: string }
          | undefined;
        if (latestPublic) {
          conv.lastMessagePreview = latestPublic.content;
          conv.lastMessageAt = latestPublic.createdAt;
        }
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
    if (!conv.messages.some((m) => m.id === msg.id)) {
      conv.messages.push(msg);
      conv.messages.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    if (!opts.isInternalNote) {
      const latestPublic = [...conv.messages].reverse().find((m) => !m.isInternalNote);
      if (latestPublic) {
        conv.lastMessagePreview = latestPublic.content;
        conv.lastMessageAt = latestPublic.createdAt;
      }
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
    workspaceId: string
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

  async listMessengerContacts(workspaceId: string): Promise<Contact[]> {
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
      if (
        avatarUrl &&
        (avatarUrl.startsWith('https://') || avatarUrl.startsWith('/api/messenger/avatar/'))
      ) {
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
    if (
      avatarUrl &&
      (avatarUrl.startsWith('https://') || avatarUrl.startsWith('/api/messenger/avatar/'))
    ) {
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

  // ---------------- TELEGRAM BOT API (PERSISTED IN MONGODB) ----------------
  async listTelegramWorkspaceIds(): Promise<string[]> {
    const ids = new Set<string>();
    if (isMongoConnected()) {
      const cfgs = await TelegramConfigModel.find({}).select('workspaceId').lean<Array<{ workspaceId?: string }>>();
      for (const c of cfgs) {
        if (c.workspaceId) ids.add(String(c.workspaceId));
      }
      const workspaces = await WorkspaceModel.find({}).select('id').lean<Array<{ id?: string }>>();
      for (const w of workspaces) {
        if (w.id) ids.add(String(w.id));
      }
      return [...ids];
    }
    for (const wsId of mem.telegramConfigs.keys()) {
      ids.add(wsId);
    }
    for (const w of mem.workspaces) {
      ids.add(w.id);
    }
    return [...ids];
  },

  async resolveTelegramWorkspaceId(secretToken?: string): Promise<string> {
    if (isMongoConnected()) {
      if (secretToken) {
        const bySecret = await TelegramConfigModel.findOne({ webhookSecret: secretToken }).lean<
          Record<string, any>
        >();
        if (bySecret?.workspaceId) return String(bySecret.workspaceId);
      }
      const anyCfg = await TelegramConfigModel.findOne({}).lean<Record<string, any>>();
      if (anyCfg?.workspaceId) return String(anyCfg.workspaceId);
      const anyWs = await WorkspaceModel.findOne({}).lean<Record<string, any>>();
      if (anyWs?.id) return String(anyWs.id);
      return 'default';
    }
    if (secretToken) {
      for (const [wsId, cfg] of mem.telegramConfigs.entries()) {
        if (cfg.webhookSecret === secretToken) return wsId;
      }
    }
    const firstCfg = mem.telegramConfigs.keys().next().value;
    if (firstCfg) return firstCfg;
    if (mem.workspaces[0]?.id) return mem.workspaces[0].id;
    return 'default';
  },

  async getTelegramConfig(workspaceId: string): Promise<StoredTelegramConfig> {
    const resolvedWs = workspaceId || (await this.resolveTelegramWorkspaceId());
    if (isMongoConnected()) {
      let doc = await TelegramConfigModel.findOne({ workspaceId: resolvedWs }).lean<Record<string, any>>();
      if (!doc) {
        const init = defaultTelegramConfig(resolvedWs);
        await TelegramConfigModel.create(init);
        doc = init;
      }
      return stripMongoMeta(doc) as StoredTelegramConfig;
    }
    if (!mem.telegramConfigs.has(resolvedWs)) {
      mem.telegramConfigs.set(resolvedWs, defaultTelegramConfig(resolvedWs));
    }
    return structuredClone(mem.telegramConfigs.get(resolvedWs)!);
  },

  async updateTelegramConfig(
    workspaceId: string,
    patch: Partial<StoredTelegramConfig>
  ): Promise<StoredTelegramConfig> {
    await this.getTelegramConfig(workspaceId);
    if (isMongoConnected()) {
      const doc = await TelegramConfigModel.findOneAndUpdate(
        { workspaceId },
        { $set: patch },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      return stripMongoMeta(doc!) as StoredTelegramConfig;
    }
    const cur = mem.telegramConfigs.get(workspaceId)!;
    const next = { ...cur, ...patch };
    mem.telegramConfigs.set(workspaceId, next);
    return structuredClone(next);
  },

  async hasSeenTelegramMessage(workspaceId: string, mid: string): Promise<boolean> {
    const cfg = await this.getTelegramConfig(workspaceId);
    return cfg.seenMessageIds.includes(mid);
  },

  async markTelegramMessageSeen(workspaceId: string, mid: string): Promise<void> {
    if (isMongoConnected()) {
      await TelegramConfigModel.updateOne(
        { workspaceId },
        { $addToSet: { seenMessageIds: mid } }
      );
      return;
    }
    const cfg = await this.getTelegramConfig(workspaceId);
    if (!cfg.seenMessageIds.includes(mid)) {
      cfg.seenMessageIds.push(mid);
      mem.telegramConfigs.set(workspaceId, cfg);
    }
  },

  async pushTelegramWebhookLog(
    workspaceId: string,
    entry: TelegramWebhookLogEntry
  ): Promise<void> {
    if (isMongoConnected()) {
      await TelegramWebhookLogModel.create({ ...entry, workspaceId });
      await TelegramConfigModel.updateOne(
        { workspaceId },
        { $set: { lastEventAt: entry.timestamp } }
      );
      return;
    }
    mem.telegramLogs.unshift({ ...entry, workspaceId });
    if (mem.telegramLogs.length > 50) mem.telegramLogs.length = 50;
    const cfg = await this.getTelegramConfig(workspaceId);
    cfg.lastEventAt = entry.timestamp;
    mem.telegramConfigs.set(workspaceId, cfg);
  },

  async listTelegramWebhookLogs(workspaceId: string): Promise<TelegramWebhookLogEntry[]> {
    if (isMongoConnected()) {
      const docs = await TelegramWebhookLogModel.find({ workspaceId })
        .sort({ timestamp: -1 })
        .limit(50)
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...e }) => {
        void _w;
        return e as TelegramWebhookLogEntry;
      });
    }
    return structuredClone(
      mem.telegramLogs
        .filter((e) => e.workspaceId === workspaceId)
        .map(({ workspaceId: _w, ...e }) => {
          void _w;
          return e;
        })
    );
  },

  async clearTelegramWebhookLogs(workspaceId: string): Promise<void> {
    if (isMongoConnected()) {
      await TelegramWebhookLogModel.deleteMany({ workspaceId });
      return;
    }
    mem.telegramLogs = mem.telegramLogs.filter((e) => e.workspaceId !== workspaceId);
  },

  async upsertTelegramContact(
    workspaceId: string,
    chatId: string,
    timestampIso: string,
    info: {
      firstName?: string;
      lastName?: string;
      username?: string;
      avatarUrl?: string;
    }
  ): Promise<Contact> {
    const contactId = `ct_tg_${chatId}`;
    const fullName = [info.firstName, info.lastName].filter(Boolean).join(' ').trim();
    const cleanHandle = info.username
      ? info.username.startsWith('@')
        ? info.username
        : `@${info.username}`
      : `TG ${chatId}`;
    const displayName = fullName || cleanHandle || `Telegram User ${chatId.slice(-6)}`;
    const cleanAvatar =
      info.avatarUrl &&
      (info.avatarUrl.startsWith('https://') || info.avatarUrl.startsWith('/api/telegram/media/'))
        ? info.avatarUrl
        : undefined;

    if (isMongoConnected()) {
      const existing = await ContactModel.findOne({ id: contactId, workspaceId });
      if (existing) {
        let dirty = false;
        if (!existing.lastSeenAt || timestampIso > existing.lastSeenAt) {
          existing.lastSeenAt = timestampIso;
          dirty = true;
        }
        if (fullName && isPlaceholderContactValue(existing.name)) {
          existing.name = fullName;
          dirty = true;
        }
        if (info.username) {
          existing.identities = [{ channel: 'telegram', handle: cleanHandle, verified: true }] as any;
          dirty = true;
        }
        if (cleanAvatar && existing.avatarUrl !== cleanAvatar) {
          existing.avatarUrl = cleanAvatar;
          dirty = true;
        }
        if (dirty) {
          await existing.save();
        }
        const { workspaceId: _w, psid: _p, ...rest } = stripMongoMeta(existing.toObject()) as any;
        void _w;
        void _p;
        return rest as Contact;
      }

      const created = {
        id: contactId,
        workspaceId,
        psid: chatId,
        name: displayName,
        email: '',
        phone: '',
        location: 'Telegram',
        lifecycleStage: 'Lead' as const,
        avatarUrl: cleanAvatar,
        tags: ['Telegram'],
        customFields: [
          { id: `cf_tg_chat_${chatId}`, key: 'Telegram Chat ID', value: chatId },
          ...(info.username
            ? [{ id: `cf_tg_user_${chatId}`, key: 'Telegram Username', value: cleanHandle }]
            : []),
        ],
        identities: [
          {
            channel: 'telegram' as const,
            handle: cleanHandle,
            verified: true,
          },
        ],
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
      if (!existing.lastSeenAt || timestampIso > existing.lastSeenAt) {
        existing.lastSeenAt = timestampIso;
      }
      if (fullName && isPlaceholderContactValue(existing.name)) {
        existing.name = fullName;
      }
      if (info.username) {
        existing.identities = [{ channel: 'telegram', handle: cleanHandle, verified: true }];
      }
      if (cleanAvatar && existing.avatarUrl !== cleanAvatar) {
        existing.avatarUrl = cleanAvatar;
      }
      const { workspaceId: _w, psid: _p, ...rest } = existing;
      void _w;
      void _p;
      return structuredClone(rest);
    }

    const created: Contact & { workspaceId: string; psid: string } = {
      id: contactId,
      workspaceId,
      psid: chatId,
      name: displayName,
      email: '',
      phone: '',
      location: 'Telegram',
      lifecycleStage: 'Lead',
      avatarUrl: cleanAvatar,
      tags: ['Telegram'],
      customFields: [
        { id: `cf_tg_chat_${chatId}`, key: 'Telegram Chat ID', value: chatId },
        ...(info.username
          ? [{ id: `cf_tg_user_${chatId}`, key: 'Telegram Username', value: cleanHandle }]
          : []),
      ],
      identities: [
        {
          channel: 'telegram',
          handle: cleanHandle,
          verified: true,
        },
      ],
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

  async upsertTelegramConversation(
    workspaceId: string,
    chatId: string,
    contact: Contact,
    botUsername: string,
    autoAssignTeam: string,
    timestampIso: string
  ): Promise<Conversation & { psid: string }> {
    const convId = `conv_tg_${chatId}`;
    const botLabel = botUsername
      ? botUsername.startsWith('@')
        ? botUsername
        : `@${botUsername}`
      : 'Telegram Bot';
    const desiredSubject = `Telegram · ${botLabel}`;

    if (isMongoConnected()) {
      const existing = await ConversationModel.findOne({ id: convId, workspaceId });
      if (existing) {
        if (botUsername && existing.subject !== desiredSubject) {
          existing.subject = desiredSubject;
          await existing.save();
        }
        const { workspaceId: _w, ...rest } = stripMongoMeta(existing.toObject()) as any;
        void _w;
        return rest as Conversation & { psid: string };
      }
      const created = {
        id: convId,
        workspaceId,
        contactId: contact.id,
        psid: chatId,
        channel: 'telegram' as const,
        status: 'open' as const,
        priority: 'normal' as const,
        important: false,
        isSpam: false,
        assignedAgentId: null,
        assignedTeam: autoAssignTeam || 'Customer Operations',
        subject: desiredSubject,
        lastMessagePreview: '',
        lastMessageAt: timestampIso,
        unreadCount: 0,
        sentiment: 'Neutral' as const,
        tags: ['Telegram', 'Bot API'],
        messages: [],
      };
      const doc = await ConversationModel.create(created);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject()) as any;
      void _w;
      return rest as Conversation & { psid: string };
    }

    const existing = mem.conversations.find((c) => c.id === convId && c.workspaceId === workspaceId);
    if (existing) {
      if (botUsername && existing.subject !== desiredSubject) {
        existing.subject = desiredSubject;
      }
      const { workspaceId: _w, ...rest } = existing;
      void _w;
      return structuredClone(rest) as Conversation & { psid: string };
    }
    const created: Conversation & { workspaceId: string; psid: string } = {
      id: convId,
      workspaceId,
      contactId: contact.id,
      psid: chatId,
      channel: 'telegram',
      status: 'open',
      priority: 'normal',
      important: false,
      isSpam: false,
      assignedAgentId: null,
      assignedTeam: autoAssignTeam || 'Customer Operations',
      subject: desiredSubject,
      lastMessagePreview: '',
      lastMessageAt: timestampIso,
      unreadCount: 0,
      sentiment: 'Neutral',
      tags: ['Telegram', 'Bot API'],
      messages: [],
    };
    mem.conversations.unshift(created);
    const { workspaceId: _w, ...rest } = created;
    void _w;
    return structuredClone(rest);
  },

  async appendTelegramMessage(
    workspaceId: string,
    convId: string,
    msg: Conversation['messages'][number],
    opts: { isInternalNote?: boolean; incrementUnread?: boolean }
  ): Promise<(Conversation & { psid?: string }) | null> {
    if (isMongoConnected()) {
      const conv = await ConversationModel.findOne({ id: convId, workspaceId });
      if (!conv) return null;
      if (!conv.messages.some((m: { id?: string }) => m.id === msg.id)) {
        conv.messages.push(msg as any);
        conv.messages.sort((a: { createdAt?: string }, b: { createdAt?: string }) =>
          String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
        );
      }
      if (!opts.isInternalNote) {
        const latestPublic = [...conv.messages]
          .reverse()
          .find((m: { isInternalNote?: boolean }) => !m.isInternalNote) as
          | { content: string; createdAt: string }
          | undefined;
        if (latestPublic) {
          conv.lastMessagePreview = latestPublic.content;
          conv.lastMessageAt = latestPublic.createdAt;
        }
      }
      if (opts.incrementUnread) {
        conv.unreadCount = (conv.unreadCount || 0) + 1;
        conv.status = 'open';
      } else if (!opts.isInternalNote) {
        conv.unreadCount = 0;
      }
      await conv.save();
      const { workspaceId: _w, ...rest } = stripMongoMeta(conv.toObject()) as any;
      void _w;
      return rest;
    }

    const conv = mem.conversations.find((c) => c.id === convId && c.workspaceId === workspaceId);
    if (!conv) return null;
    if (!conv.messages.some((m) => m.id === msg.id)) {
      conv.messages.push(msg);
      conv.messages.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    if (!opts.isInternalNote) {
      const latestPublic = [...conv.messages].reverse().find((m) => !m.isInternalNote);
      if (latestPublic) {
        conv.lastMessagePreview = latestPublic.content;
        conv.lastMessageAt = latestPublic.createdAt;
      }
    }
    if (opts.incrementUnread) {
      conv.unreadCount += 1;
      conv.status = 'open';
    } else if (!opts.isInternalNote) {
      conv.unreadCount = 0;
    }
    const { workspaceId: _w, ...rest } = conv;
    void _w;
    return structuredClone(rest);
  },

  async listTelegramConversations(
    workspaceId: string
  ): Promise<Array<Conversation & { psid?: string }>> {
    if (isMongoConnected()) {
      const docs = await ConversationModel.find({ workspaceId, channel: 'telegram' })
        .sort({ lastMessageAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...c }) => {
        void _w;
        return c as Conversation & { psid?: string };
      });
    }
    return structuredClone(
      mem.conversations
        .filter((c) => c.workspaceId === workspaceId && c.channel === 'telegram')
        .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
        .map(({ workspaceId: _w, ...c }) => {
          void _w;
          return c;
        })
    );
  },

  async listTelegramContacts(workspaceId: string): Promise<Contact[]> {
    if (isMongoConnected()) {
      const docs = await ContactModel.find({ workspaceId, id: /^ct_tg_/ }).lean<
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
        .filter((c) => c.workspaceId === workspaceId && c.id.startsWith('ct_tg_'))
        .map(({ workspaceId: _w, psid: _p, ...c }) => {
          void _w;
          void _p;
          return c;
        })
    );
  },

  async getTelegramConversationById(
    workspaceId: string,
    convId: string
  ): Promise<(Conversation & { psid?: string }) | null> {
    if (isMongoConnected()) {
      const doc = await ConversationModel.findOne({
        id: convId,
        workspaceId,
        channel: 'telegram',
      }).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc) as any;
      void _w;
      return rest;
    }
    const conv = mem.conversations.find(
      (c) => c.id === convId && c.workspaceId === workspaceId && c.channel === 'telegram'
    );
    if (!conv) return null;
    const { workspaceId: _w, ...rest } = conv;
    void _w;
    return structuredClone(rest);
  },

  async enrichTelegramProfile(
    workspaceId: string,
    chatId: string,
    avatarUrl?: string
  ): Promise<boolean> {
    const contactId = `ct_tg_${chatId}`;
    const convId = `conv_tg_${chatId}`;
    if (!avatarUrl || (!avatarUrl.startsWith('https://') && !avatarUrl.startsWith('/api/telegram/media/'))) {
      return false;
    }
    if (isMongoConnected()) {
      const contact = await ContactModel.findOne({ id: contactId, workspaceId });
      if (!contact || contact.avatarUrl === avatarUrl) return false;
      contact.avatarUrl = avatarUrl;
      await contact.save();
      const conv = await ConversationModel.findOne({ id: convId, workspaceId });
      if (conv) {
        for (const msg of conv.messages) {
          if (msg.senderType === 'customer') {
            msg.senderAvatar = avatarUrl;
          }
        }
        await conv.save();
      }
      return true;
    }
    const contact = mem.contacts.find((c) => c.id === contactId && c.workspaceId === workspaceId);
    if (!contact || contact.avatarUrl === avatarUrl) return false;
    contact.avatarUrl = avatarUrl;
    const conv = mem.conversations.find((c) => c.id === convId && c.workspaceId === workspaceId);
    if (conv) {
      for (const msg of conv.messages) {
        if (msg.senderType === 'customer') {
          msg.senderAvatar = avatarUrl;
        }
      }
    }
    return true;
  },

  // ---------------- ECOMMERCE STORE, PRODUCTS & ORDERS ----------------
  async getEcommerceConfig(workspaceId: string): Promise<EcommerceConfig> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const doc = await EcommerceConfigModel.findOne({ workspaceId }).lean<Record<string, any>>();
      if (!doc) {
        return createDefaultEcommerceConfig();
      }
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc)!;
      void _w;
      const merged = {
        ...createDefaultEcommerceConfig(),
        ...(rest as Partial<EcommerceConfig>),
      };
      return {
        ...merged,
        advancePaymentNumber: (merged.advancePaymentNumber || '').trim(),
        paymentApiKey: decryptSecret(merged.paymentApiKey || ''),
        paymentApis: normalizeStoredPaymentApis(merged.paymentApis),
      };
    }
    const existing = mem.ecommerceConfigs.get(workspaceId);
    if (!existing) {
      return createDefaultEcommerceConfig();
    }
    return {
      ...structuredClone(existing),
      advancePaymentNumber: (existing.advancePaymentNumber || '').trim(),
      paymentApiKey: decryptSecret(existing.paymentApiKey || ''),
      paymentApis: normalizeStoredPaymentApis(existing.paymentApis),
    };
  },

  async updateEcommerceConfig(
    workspaceId: string,
    patch: Partial<Omit<EcommerceConfig, 'updatedAt'>> & {
      clearApiKey?: boolean;
      clearApiSecret?: boolean;
      clearPaymentApiKey?: boolean;
    }
  ): Promise<EcommerceConfig> {
    const current = await this.getEcommerceConfig(workspaceId);
    const next: EcommerceConfig = {
      ...current,
      enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
      storeName: patch.storeName !== undefined ? patch.storeName : current.storeName,
      storeUrl: patch.storeUrl !== undefined ? patch.storeUrl : current.storeUrl,
      platform: patch.platform !== undefined ? patch.platform : current.platform,
      apiBaseUrl: patch.apiBaseUrl !== undefined ? patch.apiBaseUrl : current.apiBaseUrl,
      apiKey: patch.clearApiKey
        ? ''
        : patch.apiKey !== undefined && patch.apiKey.trim() !== ''
        ? patch.apiKey.trim()
        : current.apiKey,
      apiSecret: patch.clearApiSecret
        ? ''
        : patch.apiSecret !== undefined && patch.apiSecret.trim() !== ''
        ? patch.apiSecret.trim()
        : current.apiSecret,
      currency: patch.currency !== undefined ? patch.currency : current.currency,
      deliveryChargeInside:
        patch.deliveryChargeInside !== undefined
          ? Math.max(0, Number(patch.deliveryChargeInside))
          : current.deliveryChargeInside,
      deliveryChargeOutside:
        patch.deliveryChargeOutside !== undefined
          ? Math.max(0, Number(patch.deliveryChargeOutside))
          : current.deliveryChargeOutside,
      cashOnDelivery:
        patch.cashOnDelivery !== undefined ? patch.cashOnDelivery : current.cashOnDelivery,
      autoConfirmOrders:
        patch.autoConfirmOrders !== undefined
          ? patch.autoConfirmOrders
          : current.autoConfirmOrders,
      autoReduceStock:
        patch.autoReduceStock !== undefined ? patch.autoReduceStock : current.autoReduceStock,
      advancePaymentNumber:
        patch.advancePaymentNumber !== undefined
          ? patch.advancePaymentNumber.trim()
          : (current.advancePaymentNumber || '').trim(),
      paymentApiUrl:
        patch.paymentApiUrl !== undefined ? patch.paymentApiUrl : current.paymentApiUrl || '',
      paymentApiKey: patch.clearPaymentApiKey
        ? ''
        : patch.paymentApiKey !== undefined && patch.paymentApiKey.trim() !== ''
        ? patch.paymentApiKey.trim()
        : current.paymentApiKey || '',
      paymentApis:
        patch.paymentApis !== undefined ? patch.paymentApis : current.paymentApis || [],
      lastPaymentSyncAt:
        patch.lastPaymentSyncAt !== undefined
          ? patch.lastPaymentSyncAt
          : current.lastPaymentSyncAt,
      lastPaymentSyncStatus:
        patch.lastPaymentSyncStatus !== undefined
          ? patch.lastPaymentSyncStatus
          : current.lastPaymentSyncStatus,
      lastSyncedAt:
        patch.lastSyncedAt !== undefined ? patch.lastSyncedAt : current.lastSyncedAt,
      lastSyncStatus:
        patch.lastSyncStatus !== undefined ? patch.lastSyncStatus : current.lastSyncStatus,
      updatedAt: new Date().toISOString(),
    };
    const stored: EcommerceConfig = {
      ...next,
      paymentApiKey: next.paymentApiKey ? encryptSecret(next.paymentApiKey) : '',
      paymentApis: serializePaymentApisForStorage(next.paymentApis),
    };
    if (isMongoConnected()) {
      await EcommerceConfigModel.findOneAndUpdate(
        { workspaceId },
        { $set: { workspaceId, ...stored } },
        { upsert: true, returnDocument: 'after' }
      );
      return next;
    }
    mem.ecommerceConfigs.set(workspaceId, structuredClone(stored));
    return structuredClone(next);
  },

  async upsertEcommercePaymentApi(
    workspaceId: string,
    input: {
      id?: string;
      provider: EcommercePaymentProvider;
      label: string;
      apiUrl: string;
      apiKey?: string;
      apiSecret?: string;
      clearApiKey?: boolean;
      clearApiSecret?: boolean;
      enabled?: boolean;
    }
  ): Promise<{ config: EcommerceConfig; entry: EcommercePaymentApiEntry; created: boolean }> {
    const current = await this.getEcommerceConfig(workspaceId);
    const list = [...(current.paymentApis || [])];
    const existingIdx = input.id ? list.findIndex((p) => p.id === input.id) : -1;

    if (existingIdx >= 0) {
      const prev = list[existingIdx];
      const updatedEntry: EcommercePaymentApiEntry = {
        ...prev,
        provider: input.provider,
        label: input.label.trim(),
        apiUrl: input.apiUrl.trim(),
        apiKey: input.clearApiKey
          ? ''
          : input.apiKey !== undefined && input.apiKey.trim() !== ''
          ? input.apiKey.trim()
          : prev.apiKey || '',
        apiSecret: input.clearApiSecret
          ? ''
          : input.apiSecret !== undefined && input.apiSecret.trim() !== ''
          ? input.apiSecret.trim()
          : prev.apiSecret || '',
        enabled: input.enabled !== undefined ? input.enabled : prev.enabled,
      };
      list[existingIdx] = updatedEntry;
      const config = await this.updateEcommerceConfig(workspaceId, { paymentApis: list });
      return { config, entry: updatedEntry, created: false };
    }

    const newEntry: EcommercePaymentApiEntry = {
      id: `papi_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      provider: input.provider,
      label: input.label.trim(),
      apiUrl: input.apiUrl.trim(),
      apiKey: input.apiKey?.trim() || '',
      apiSecret: input.apiSecret?.trim() || '',
      enabled: input.enabled !== false,
      lastSyncedAt: '',
      lastSyncStatus: '',
    };
    list.push(newEntry);
    const config = await this.updateEcommerceConfig(workspaceId, { paymentApis: list });
    return { config, entry: newEntry, created: true };
  },

  async deleteEcommercePaymentApi(
    workspaceId: string,
    apiId: string
  ): Promise<{ config: EcommerceConfig; removed: EcommercePaymentApiEntry | null }> {
    const current = await this.getEcommerceConfig(workspaceId);
    const list = [...(current.paymentApis || [])];
    const idx = list.findIndex((p) => p.id === apiId);
    if (idx < 0) {
      return { config: current, removed: null };
    }
    const [removed] = list.splice(idx, 1);
    const config = await this.updateEcommerceConfig(workspaceId, { paymentApis: list });
    return { config, removed };
  },

  async updateEcommercePaymentApiSyncStatuses(
    workspaceId: string,
    updates: Array<{ id: string; lastSyncedAt: string; lastSyncStatus: string }>,
    overallStatus?: string
  ): Promise<EcommerceConfig> {
    const current = await this.getEcommerceConfig(workspaceId);
    const updateMap = new Map(updates.map((u) => [u.id, u]));
    const nextList = (current.paymentApis || []).map((entry) => {
      const upd = updateMap.get(entry.id);
      if (!upd) return entry;
      return {
        ...entry,
        lastSyncedAt: upd.lastSyncedAt,
        lastSyncStatus: upd.lastSyncStatus,
      };
    });
    const nowIso = new Date().toISOString();
    return this.updateEcommerceConfig(workspaceId, {
      paymentApis: nextList,
      lastPaymentSyncAt: nowIso,
      ...(overallStatus !== undefined ? { lastPaymentSyncStatus: overallStatus } : {}),
    });
  },

  async listEcommerceProducts(
    workspaceId: string,
    opts?: { onlyActive?: boolean }
  ): Promise<EcommerceProduct[]> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const filter: Record<string, any> = { workspaceId };
      if (opts?.onlyActive) filter.active = true;
      const docs = await EcommerceProductModel.find(filter)
        .sort({ updatedAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...rest }) => {
        void _w;
        return rest as EcommerceProduct;
      });
    }
    return structuredClone(
      mem.ecommerceProducts
        .filter((p) => p.workspaceId === workspaceId && (!opts?.onlyActive || p.active))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .map(({ workspaceId: _w, ...rest }) => {
          void _w;
          return rest as EcommerceProduct;
        })
    );
  },

  async getEcommerceProductById(
    workspaceId: string,
    productId: string
  ): Promise<EcommerceProduct | null> {
    if (isMongoConnected()) {
      const doc = await EcommerceProductModel.findOne({ workspaceId, id: productId }).lean<
        Record<string, any>
      >();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc)!;
      void _w;
      return rest as EcommerceProduct;
    }
    const found = mem.ecommerceProducts.find(
      (p) => p.workspaceId === workspaceId && p.id === productId
    );
    if (!found) return null;
    const { workspaceId: _w, ...rest } = found;
    void _w;
    return structuredClone(rest as EcommerceProduct);
  },

  async createEcommerceProduct(
    workspaceId: string,
    payload: Omit<EcommerceProduct, 'id' | 'updatedAt'>
  ): Promise<EcommerceProduct> {
    const created: EcommerceProduct & { workspaceId: string } = {
      ...payload,
      id: `prod_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      workspaceId,
      salePrice:
        payload.salePrice !== undefined && payload.salePrice !== null && payload.salePrice > 0
          ? Number(payload.salePrice)
          : null,
      price: Math.max(0, Number(payload.price)),
      stock: Math.max(0, Math.floor(Number(payload.stock))),
      updatedAt: new Date().toISOString(),
    };
    if (isMongoConnected()) {
      const doc = await EcommerceProductModel.create(created);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject())!;
      void _w;
      return rest as EcommerceProduct;
    }
    mem.ecommerceProducts.unshift(created);
    const { workspaceId: _w, ...rest } = created;
    void _w;
    return structuredClone(rest as EcommerceProduct);
  },

  async updateEcommerceProduct(
    workspaceId: string,
    id: string,
    patch: Partial<Omit<EcommerceProduct, 'id' | 'updatedAt'>>
  ): Promise<EcommerceProduct | null> {
    const nowIso = new Date().toISOString();
    if (isMongoConnected()) {
      const updateDoc: Record<string, any> = { ...patch, updatedAt: nowIso };
      if (patch.price !== undefined) updateDoc.price = Math.max(0, Number(patch.price));
      if (patch.stock !== undefined) updateDoc.stock = Math.max(0, Math.floor(Number(patch.stock)));
      if (patch.salePrice !== undefined) {
        updateDoc.salePrice =
          patch.salePrice !== null && Number(patch.salePrice) > 0
            ? Number(patch.salePrice)
            : null;
      }
      const doc = await EcommerceProductModel.findOneAndUpdate(
        { workspaceId, id },
        { $set: updateDoc },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc)!;
      void _w;
      return rest as EcommerceProduct;
    }
    const existing = mem.ecommerceProducts.find((p) => p.workspaceId === workspaceId && p.id === id);
    if (!existing) return null;
    Object.assign(existing, {
      ...patch,
      ...(patch.price !== undefined ? { price: Math.max(0, Number(patch.price)) } : {}),
      ...(patch.stock !== undefined ? { stock: Math.max(0, Math.floor(Number(patch.stock))) } : {}),
      ...(patch.salePrice !== undefined
        ? {
            salePrice:
              patch.salePrice !== null && Number(patch.salePrice) > 0
                ? Number(patch.salePrice)
                : null,
          }
        : {}),
      updatedAt: nowIso,
    });
    const { workspaceId: _w, ...rest } = existing;
    void _w;
    return structuredClone(rest as EcommerceProduct);
  },

  async deleteEcommerceProduct(workspaceId: string, id: string): Promise<void> {
    if (isMongoConnected()) {
      await EcommerceProductModel.deleteOne({ workspaceId, id });
      return;
    }
    mem.ecommerceProducts = mem.ecommerceProducts.filter(
      (p) => !(p.workspaceId === workspaceId && p.id === id)
    );
  },

  async bulkUpsertEcommerceProducts(
    workspaceId: string,
    items: Array<Omit<EcommerceProduct, 'id' | 'updatedAt'>>
  ): Promise<{ created: number; updated: number }> {
    let created = 0;
    let updated = 0;
    const existing = await this.listEcommerceProducts(workspaceId);
    for (const item of items) {
      const match = existing.find(
        (p) =>
          (item.externalId && p.externalId && p.externalId === item.externalId) ||
          (item.sku && p.sku && p.sku.toLowerCase() === item.sku.toLowerCase()) ||
          p.name.toLowerCase() === item.name.toLowerCase()
      );
      if (match) {
        await this.updateEcommerceProduct(workspaceId, match.id, item);
        updated += 1;
      } else {
        const added = await this.createEcommerceProduct(workspaceId, item);
        existing.push(added);
        created += 1;
      }
    }
    return { created, updated };
  },



  async listEcommerceOrders(workspaceId: string): Promise<EcommerceOrder[]> {
    if (isMongoConnected()) {
      const docs = await EcommerceOrderModel.find({ workspaceId })
        .sort({ createdAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...rest }) => {
        void _w;
        return rest as EcommerceOrder;
      });
    }
    return structuredClone(
      mem.ecommerceOrders
        .filter((o) => o.workspaceId === workspaceId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map(({ workspaceId: _w, ...rest }) => {
          void _w;
          return rest as EcommerceOrder;
        })
    );
  },

  async createEcommerceOrder(
    workspaceId: string,
    input: {
      conversationId?: string;
      contactId?: string;
      channel: ChannelType;
      source: 'ai' | 'manual';
      customerName: string;
      customerPhone: string;
      customerEmail?: string;
      deliveryAddress: string;
      city?: string;
      paymentMethod?: EcommercePaymentMethod;
      paymentStatusOverride?: EcommerceOrderPaymentStatus;
      paymentReference?: string;
      note?: string;
      deliveryChargeOverride?: number;
      statusOverride?: EcommerceOrderStatus;
      items: Array<{ productId: string; quantity: number; variant?: string }>;
    }
  ): Promise<
    | { ok: true; order: EcommerceOrder; paymentRecord: EcommercePaymentRecord; stockUpdated: boolean }
    | { ok: false; error: string }
  > {
    if (!input.items.length) {
      return { ok: false, error: 'Order must contain at least one product.' };
    }
    const cfg = await this.getEcommerceConfig(workspaceId);
    const resolvedItems: EcommerceOrderItem[] = [];
    const remainingStockByProduct = new Map<string, number>();

    for (const reqItem of input.items) {
      const qty = Math.floor(Number(reqItem.quantity));
      if (!Number.isFinite(qty) || qty <= 0) {
        return { ok: false, error: 'Item quantity must be at least 1.' };
      }
      const product = await this.getEcommerceProductById(workspaceId, reqItem.productId);
      if (!product || !product.active) {
        return { ok: false, error: `Selected product (${reqItem.productId}) is not available.` };
      }
      const availableStock = remainingStockByProduct.has(product.id)
        ? remainingStockByProduct.get(product.id)!
        : product.stock;
      if (availableStock < qty) {
        return {
          ok: false,
          error:
            availableStock <= 0
              ? `"${product.name}" is currently out of stock.`
              : `Only ${availableStock} ${product.unit || 'pcs'} of "${product.name}" left in stock.`,
        };
      }
      const unitPrice =
        product.salePrice !== undefined &&
        product.salePrice !== null &&
        product.salePrice > 0 &&
        product.salePrice < product.price
          ? product.salePrice
          : product.price;
      resolvedItems.push({
        productId: product.id,
        productName: product.name,
        sku: product.sku || '',
        quantity: qty,
        unitPrice,
        variant: (reqItem.variant || '').trim(),
        lineTotal: unitPrice * qty,
      });
      remainingStockByProduct.set(product.id, Math.max(0, availableStock - qty));
    }

    const subtotal = resolvedItems.reduce((sum, i) => sum + i.lineTotal, 0);
    const locationHint = `${input.city || ''} ${input.deliveryAddress || ''}`.toLowerCase();
    const isInsideDhaka =
      locationHint.includes('dhaka') ||
      locationHint.includes('ঢাকা') ||
      locationHint.includes('mirpur') ||
      locationHint.includes('dhanmondi') ||
      locationHint.includes('uttara') ||
      locationHint.includes('gulshan') ||
      locationHint.includes('banani') ||
      locationHint.includes('mohammadpur') ||
      locationHint.includes('motijheel') ||
      locationHint.includes('bashundhara');
    const deliveryCharge =
      input.deliveryChargeOverride !== undefined && Number.isFinite(input.deliveryChargeOverride)
        ? Math.max(0, Number(input.deliveryChargeOverride))
        : isInsideDhaka
        ? Math.max(0, Number(cfg.deliveryChargeInside ?? 60))
        : Math.max(0, Number(cfg.deliveryChargeOutside ?? 120));
    const total = subtotal + deliveryCharge;

    const paymentMethod: EcommercePaymentMethod = input.paymentMethod || 'COD';
    const paymentStatus: EcommerceOrderPaymentStatus =
      input.paymentStatusOverride || (paymentMethod === 'COD' ? 'COD' : 'Pending');
    const paymentReference = (input.paymentReference || '').trim();

    const nowIso = new Date().toISOString();
    const dateStamp = nowIso.slice(0, 10).replace(/-/g, '');
    const orderNumber = `ORD-${dateStamp}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const paymentId = `PAY-${dateStamp}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const order: EcommerceOrder & { workspaceId: string } = {
      id: `ord_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      workspaceId,
      orderNumber,
      conversationId: input.conversationId || '',
      contactId: input.contactId || '',
      channel: input.channel,
      source: input.source,
      customerName: input.customerName.trim(),
      customerPhone: input.customerPhone.trim(),
      customerEmail: (input.customerEmail || '').trim(),
      deliveryAddress: input.deliveryAddress.trim(),
      city: (input.city || '').trim(),
      items: resolvedItems,
      subtotal,
      deliveryCharge,
      total,
      currency: cfg.currency || 'BDT',
      paymentMethod,
      paymentStatus,
      paymentId,
      paymentReference,
      status: input.statusOverride || (cfg.autoConfirmOrders ? 'Confirmed' : 'Pending'),
      note: (input.note || '').trim(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // Decrement product stock reliably when enabled
    let stockUpdated = false;
    if (cfg.autoReduceStock) {
      for (const [productId, nextStock] of remainingStockByProduct.entries()) {
        await this.updateEcommerceProduct(workspaceId, productId, { stock: nextStock });
        stockUpdated = true;
      }
    }

    let savedOrder: EcommerceOrder;
    if (isMongoConnected()) {
      const doc = await EcommerceOrderModel.create(order);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject())!;
      void _w;
      savedOrder = rest as EcommerceOrder;
    } else {
      mem.ecommerceOrders.unshift(order);
      const { workspaceId: _w, ...rest } = order;
      void _w;
      savedOrder = structuredClone(rest as EcommerceOrder);
    }

    // Automatically log linked Payment History entry (Paid / Pending / Cash on Delivery)
    const payRecordStatus: EcommercePaymentRecordStatus =
      paymentStatus === 'Paid'
        ? 'Paid'
        : paymentStatus === 'Refunded'
        ? 'Refunded'
        : 'Pending';
    const paymentNote =
      paymentStatus === 'COD'
        ? `Cash on Delivery for ${orderNumber}`
        : paymentStatus === 'Paid'
        ? `Paid via ${paymentMethod} for ${orderNumber}`
        : paymentStatus === 'Refunded'
        ? `Refunded for ${orderNumber}`
        : `Awaiting ${paymentMethod} payment for ${orderNumber}`;

    const paymentRecord = await this.createEcommercePayment(workspaceId, {
      paymentId,
      orderNumber,
      customerName: savedOrder.customerName,
      customerPhone: savedOrder.customerPhone,
      amount: savedOrder.total,
      currency: savedOrder.currency,
      method: paymentMethod,
      status: payRecordStatus,
      reference: paymentReference,
      note: paymentNote,
      source: 'manual',
      paidAt: nowIso,
    });

    return { ok: true, order: savedOrder, paymentRecord, stockUpdated };
  },

  async updateEcommerceOrderStatus(
    workspaceId: string,
    orderId: string,
    status: EcommerceOrderStatus
  ): Promise<EcommerceOrder | null> {
    const nowIso = new Date().toISOString();
    let existing: EcommerceOrder | null = null;
    if (isMongoConnected()) {
      const doc = await EcommerceOrderModel.findOne({ workspaceId, id: orderId }).lean<
        Record<string, any>
      >();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc)!;
      void _w;
      existing = rest as EcommerceOrder;
    } else {
      const found = mem.ecommerceOrders.find(
        (o) => o.workspaceId === workspaceId && o.id === orderId
      );
      if (!found) return null;
      const { workspaceId: _w, ...rest } = found;
      void _w;
      existing = structuredClone(rest as EcommerceOrder);
    }

    // Restore stock once when transitioning from active status to Cancelled
    const cfg = await this.getEcommerceConfig(workspaceId);
    if (cfg.autoReduceStock && existing.status !== 'Cancelled' && status === 'Cancelled') {
      for (const item of existing.items) {
        const prod = await this.getEcommerceProductById(workspaceId, item.productId);
        if (prod) {
          await this.updateEcommerceProduct(workspaceId, prod.id, {
            stock: prod.stock + item.quantity,
          });
        }
      }
      // Update any linked Pending payment record to Failed upon order cancellation
      if (isMongoConnected()) {
        await EcommercePaymentRecordModel.updateMany(
          {
            workspaceId,
            status: 'Pending',
            $or: [
              ...(existing.paymentId ? [{ paymentId: existing.paymentId }] : []),
              { orderNumber: existing.orderNumber },
            ],
          },
          { $set: { status: 'Failed', note: `Order ${existing.orderNumber} cancelled`, updatedAt: nowIso } }
        );
      } else {
        for (const p of mem.ecommercePayments) {
          if (
            p.workspaceId === workspaceId &&
            p.status === 'Pending' &&
            ((existing.paymentId && p.paymentId === existing.paymentId) ||
              p.orderNumber === existing.orderNumber)
          ) {
            p.status = 'Failed';
            p.note = `Order ${existing.orderNumber} cancelled`;
            p.updatedAt = nowIso;
          }
        }
      }
    }

    if (isMongoConnected()) {
      const doc = await EcommerceOrderModel.findOneAndUpdate(
        { workspaceId, id: orderId },
        { $set: { status, cancellationRequestedAt: '', updatedAt: nowIso } },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc)!;
      void _w;
      return rest as EcommerceOrder;
    }
    const target = mem.ecommerceOrders.find(
      (o) => o.workspaceId === workspaceId && o.id === orderId
    );
    if (!target) return null;
    target.status = status;
    target.cancellationRequestedAt = '';
    target.updatedAt = nowIso;
    const { workspaceId: _w, ...rest } = target;
    void _w;
    return structuredClone(rest as EcommerceOrder);
  },

  async updateEcommerceOrderPaymentStatus(
    workspaceId: string,
    orderId: string,
    paymentStatus: EcommerceOrderPaymentStatus,
    reference?: string
  ): Promise<{ order: EcommerceOrder; paymentRecord?: EcommercePaymentRecord } | null> {
    const nowIso = new Date().toISOString();
    const dateStamp = nowIso.slice(0, 10).replace(/-/g, '');
    const cleanRef = reference !== undefined ? reference.trim().slice(0, 160) : undefined;

    let existing: EcommerceOrder | null = null;
    if (isMongoConnected()) {
      const doc = await EcommerceOrderModel.findOne({ workspaceId, id: orderId }).lean<
        Record<string, any>
      >();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc)!;
      void _w;
      existing = rest as EcommerceOrder;
    } else {
      const found = mem.ecommerceOrders.find(
        (o) => o.workspaceId === workspaceId && o.id === orderId
      );
      if (!found) return null;
      const { workspaceId: _w, ...rest } = found;
      void _w;
      existing = structuredClone(rest as EcommerceOrder);
    }

    const paymentId =
      existing.paymentId?.trim() ||
      `PAY-${dateStamp}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const nextReference = cleanRef !== undefined ? cleanRef : existing.paymentReference || '';
    const nextMethod: EcommercePaymentMethod =
      paymentStatus === 'COD' ? 'COD' : existing.paymentMethod;

    const orderPatch: Record<string, any> = {
      paymentStatus,
      paymentId,
      paymentReference: nextReference,
      paymentMethod: nextMethod,
      updatedAt: nowIso,
    };

    let updatedOrder: EcommerceOrder;
    if (isMongoConnected()) {
      const doc = await EcommerceOrderModel.findOneAndUpdate(
        { workspaceId, id: orderId },
        { $set: orderPatch },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc)!;
      void _w;
      updatedOrder = rest as EcommerceOrder;
    } else {
      const target = mem.ecommerceOrders.find(
        (o) => o.workspaceId === workspaceId && o.id === orderId
      );
      if (!target) return null;
      target.paymentStatus = paymentStatus;
      target.paymentId = paymentId;
      target.paymentReference = nextReference;
      target.paymentMethod = nextMethod;
      target.updatedAt = nowIso;
      const { workspaceId: _w, ...rest } = target;
      void _w;
      updatedOrder = structuredClone(rest as EcommerceOrder);
    }

    const payRecordStatus: EcommercePaymentRecordStatus =
      paymentStatus === 'Paid'
        ? 'Paid'
        : paymentStatus === 'Refunded'
        ? 'Refunded'
        : 'Pending';
    const paymentNote =
      paymentStatus === 'COD'
        ? `Cash on Delivery for ${updatedOrder.orderNumber}`
        : paymentStatus === 'Paid'
        ? `Paid via ${nextMethod} for ${updatedOrder.orderNumber}`
        : paymentStatus === 'Refunded'
        ? `Refunded for ${updatedOrder.orderNumber}`
        : `Awaiting ${nextMethod} payment for ${updatedOrder.orderNumber}`;

    let paymentRecord: EcommercePaymentRecord | undefined;
    if (isMongoConnected()) {
      const existingPay = await EcommercePaymentRecordModel.findOneAndUpdate(
        {
          workspaceId,
          $or: [{ paymentId }, { orderNumber: updatedOrder.orderNumber }],
        },
        {
          $set: {
            status: payRecordStatus,
            method: nextMethod,
            reference: nextReference,
            note: paymentNote,
            ...(paymentStatus === 'Paid' ? { paidAt: nowIso } : {}),
            updatedAt: nowIso,
          },
        },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      if (existingPay) {
        const { workspaceId: _w, ...rest } = stripMongoMeta(existingPay)!;
        void _w;
        paymentRecord = rest as EcommercePaymentRecord;
      }
    } else {
      const existingPay = mem.ecommercePayments.find(
        (p) =>
          p.workspaceId === workspaceId &&
          (p.paymentId === paymentId || p.orderNumber === updatedOrder.orderNumber)
      );
      if (existingPay) {
        existingPay.status = payRecordStatus;
        existingPay.method = nextMethod;
        existingPay.reference = nextReference;
        existingPay.note = paymentNote;
        if (paymentStatus === 'Paid') existingPay.paidAt = nowIso;
        existingPay.updatedAt = nowIso;
        const { workspaceId: _w, ...rest } = existingPay;
        void _w;
        paymentRecord = structuredClone(rest as EcommercePaymentRecord);
      }
    }

    if (!paymentRecord) {
      paymentRecord = await this.createEcommercePayment(workspaceId, {
        paymentId,
        orderNumber: updatedOrder.orderNumber,
        customerName: updatedOrder.customerName,
        customerPhone: updatedOrder.customerPhone,
        amount: updatedOrder.total,
        currency: updatedOrder.currency,
        method: nextMethod,
        status: payRecordStatus,
        reference: nextReference,
        note: paymentNote,
        source: 'manual',
        paidAt: nowIso,
      });
    }

    return { order: updatedOrder, paymentRecord };
  },

  async setEcommerceOrderCancellationRequested(
    workspaceId: string,
    orderId: string,
    requested: boolean
  ): Promise<EcommerceOrder | null> {
    const nowIso = new Date().toISOString();
    const value = requested ? nowIso : '';
    if (isMongoConnected()) {
      const doc = await EcommerceOrderModel.findOneAndUpdate(
        { workspaceId, id: orderId, status: { $ne: 'Cancelled' } },
        { $set: { cancellationRequestedAt: value, updatedAt: nowIso } },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      if (!doc) return null;
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc)!;
      void _w;
      return rest as EcommerceOrder;
    }
    const target = mem.ecommerceOrders.find(
      (o) => o.workspaceId === workspaceId && o.id === orderId && o.status !== 'Cancelled'
    );
    if (!target) return null;
    target.cancellationRequestedAt = value;
    target.updatedAt = nowIso;
    const { workspaceId: _w, ...rest } = target;
    void _w;
    return structuredClone(rest as EcommerceOrder);
  },

  async listActiveOrdersForCustomer(
    workspaceId: string,
    params: { conversationId?: string; contactId?: string; phone?: string }
  ): Promise<EcommerceOrder[]> {
    const all = await this.listEcommerceOrders(workspaceId);
    const cleanPhone = (params.phone || '').replace(/\D/g, '');
    return all.filter((o) => {
      if (o.status === 'Cancelled' || o.status === 'Delivered') return false;
      if (params.conversationId && o.conversationId && o.conversationId === params.conversationId) {
        return true;
      }
      if (params.contactId && o.contactId && o.contactId === params.contactId) {
        return true;
      }
      if (cleanPhone.length >= 7) {
        const orderPhone = (o.customerPhone || '').replace(/\D/g, '');
        if (orderPhone && orderPhone.endsWith(cleanPhone.slice(-8))) {
          return true;
        }
      }
      return false;
    });
  },

  async deleteEcommerceOrder(workspaceId: string, orderId: string): Promise<void> {
    if (isMongoConnected()) {
      await EcommerceOrderModel.deleteOne({ workspaceId, id: orderId });
      return;
    }
    mem.ecommerceOrders = mem.ecommerceOrders.filter(
      (o) => !(o.workspaceId === workspaceId && o.id === orderId)
    );
  },

  // ---------------- ECOMMERCE PAYMENT HISTORY ----------------
  async listEcommercePayments(workspaceId: string): Promise<EcommercePaymentRecord[]> {
    await ensureWorkspaceDefaults(workspaceId);
    if (isMongoConnected()) {
      const docs = await EcommercePaymentRecordModel.find({ workspaceId })
        .sort({ paidAt: -1 })
        .lean<Record<string, any>[]>();
      return stripMongoList(docs).map(({ workspaceId: _w, ...rest }) => {
        void _w;
        return rest as EcommercePaymentRecord;
      });
    }
    return structuredClone(
      mem.ecommercePayments
        .filter((p) => p.workspaceId === workspaceId)
        .sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime())
        .map(({ workspaceId: _w, ...rest }) => {
          void _w;
          return rest as EcommercePaymentRecord;
        })
    );
  },

  async createEcommercePayment(
    workspaceId: string,
    payload: Omit<EcommercePaymentRecord, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<EcommercePaymentRecord> {
    const nowIso = new Date().toISOString();
    const record: EcommercePaymentRecord & { workspaceId: string } = {
      ...payload,
      id: `pay_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      workspaceId,
      paymentId: payload.paymentId.trim(),
      customerName: payload.customerName.trim(),
      customerPhone: payload.customerPhone.trim(),
      amount: Math.max(0, Number(payload.amount)),
      currency: (payload.currency || 'BDT').trim(),
      status: (payload.status || 'Paid') as EcommercePaymentRecordStatus,
      paidAt: payload.paidAt || nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (isMongoConnected()) {
      const doc = await EcommercePaymentRecordModel.create(record);
      const { workspaceId: _w, ...rest } = stripMongoMeta(doc.toObject())!;
      void _w;
      return rest as EcommercePaymentRecord;
    }
    mem.ecommercePayments.unshift(record);
    const { workspaceId: _w, ...rest } = record;
    void _w;
    return structuredClone(rest as EcommercePaymentRecord);
  },

  async bulkUpsertEcommercePayments(
    workspaceId: string,
    items: Array<Omit<EcommercePaymentRecord, 'id' | 'createdAt' | 'updatedAt'>>
  ): Promise<{ created: number; updated: number }> {
    let created = 0;
    let updated = 0;
    const nowIso = new Date().toISOString();
    const existing = await this.listEcommercePayments(workspaceId);
    for (const item of items) {
      const match = existing.find(
        (p) => p.paymentId.toLowerCase() === item.paymentId.toLowerCase()
      );
      if (match) {
        if (isMongoConnected()) {
          await EcommercePaymentRecordModel.findOneAndUpdate(
            { workspaceId, id: match.id },
            { $set: { ...item, updatedAt: nowIso } }
          );
        } else {
          const target = mem.ecommercePayments.find(
            (p) => p.workspaceId === workspaceId && p.id === match.id
          );
          if (target) {
            Object.assign(target, { ...item, updatedAt: nowIso });
          }
        }
        updated += 1;
      } else {
        const added = await this.createEcommercePayment(workspaceId, item);
        existing.push(added);
        created += 1;
      }
    }
    return { created, updated };
  },



  async deleteEcommercePayment(workspaceId: string, id: string): Promise<void> {
    if (isMongoConnected()) {
      await EcommercePaymentRecordModel.deleteOne({ workspaceId, id });
      return;
    }
    mem.ecommercePayments = mem.ecommercePayments.filter(
      (p) => !(p.workspaceId === workspaceId && p.id === id)
    );
  },

  async createEcommercePaymentLink(link: EcommercePaymentLink): Promise<EcommercePaymentLink> {
    if (isMongoConnected()) {
      const created = await EcommercePaymentLinkModel.create(link);
      return stripMongoMeta(created.toObject()) as EcommercePaymentLink;
    }
    mem.ecommercePaymentLinks.unshift(structuredClone(link));
    return structuredClone(link);
  },

  async findEcommercePaymentLinkByTokenHash(tokenHash: string): Promise<EcommercePaymentLink | null> {
    if (isMongoConnected()) {
      const doc = await EcommercePaymentLinkModel.findOne({ tokenHash }).lean<Record<string, any>>();
      return doc ? (stripMongoMeta(doc) as EcommercePaymentLink) : null;
    }
    const found = mem.ecommercePaymentLinks.find((l) => l.tokenHash === tokenHash);
    return found ? structuredClone(found) : null;
  },

  async findEcommercePaymentLinkByTranId(tranId: string): Promise<EcommercePaymentLink | null> {
    if (isMongoConnected()) {
      const doc = await EcommercePaymentLinkModel.findOne({ tranId }).lean<Record<string, any>>();
      return doc ? (stripMongoMeta(doc) as EcommercePaymentLink) : null;
    }
    const found = mem.ecommercePaymentLinks.find((l) => l.tranId === tranId);
    return found ? structuredClone(found) : null;
  },

  async findEcommercePaymentLinkById(
    workspaceId: string,
    id: string
  ): Promise<EcommercePaymentLink | null> {
    if (isMongoConnected()) {
      const doc = await EcommercePaymentLinkModel.findOne({ workspaceId, id }).lean<Record<string, any>>();
      return doc ? (stripMongoMeta(doc) as EcommercePaymentLink) : null;
    }
    const found = mem.ecommercePaymentLinks.find((l) => l.workspaceId === workspaceId && l.id === id);
    return found ? structuredClone(found) : null;
  },

  async listEcommercePaymentLinks(workspaceId: string): Promise<EcommercePaymentLink[]> {
    if (isMongoConnected()) {
      const docs = await EcommercePaymentLinkModel.find({ workspaceId })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean<Record<string, any>[]>();
      return stripMongoList(docs) as EcommercePaymentLink[];
    }
    return structuredClone(
      mem.ecommercePaymentLinks
        .filter((l) => l.workspaceId === workspaceId)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
        .slice(0, 100)
    );
  },

  async updateEcommercePaymentLink(
    id: string,
    patch: Partial<EcommercePaymentLink>
  ): Promise<EcommercePaymentLink | null> {
    const nextPatch = { ...patch, updatedAt: new Date().toISOString() };
    if (isMongoConnected()) {
      const doc = await EcommercePaymentLinkModel.findOneAndUpdate(
        { id },
        { $set: nextPatch },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      return doc ? (stripMongoMeta(doc) as EcommercePaymentLink) : null;
    }
    const idx = mem.ecommercePaymentLinks.findIndex((l) => l.id === id);
    if (idx < 0) return null;
    mem.ecommercePaymentLinks[idx] = { ...mem.ecommercePaymentLinks[idx], ...nextPatch };
    return structuredClone(mem.ecommercePaymentLinks[idx]);
  },

  async claimPendingPaymentLinkForPayment(
    id: string,
    patch: Partial<EcommercePaymentLink>
  ): Promise<EcommercePaymentLink | null> {
    const nowIso = new Date().toISOString();
    const updateFields = { ...patch, status: 'paid' as const, paidAt: patch.paidAt || nowIso, updatedAt: nowIso };
    if (isMongoConnected()) {
      const doc = await EcommercePaymentLinkModel.findOneAndUpdate(
        { id, status: 'pending' },
        { $set: updateFields },
        { returnDocument: 'after' }
      ).lean<Record<string, any>>();
      return doc ? (stripMongoMeta(doc) as EcommercePaymentLink) : null;
    }
    const idx = mem.ecommercePaymentLinks.findIndex((l) => l.id === id && l.status === 'pending');
    if (idx < 0) return null;
    mem.ecommercePaymentLinks[idx] = { ...mem.ecommercePaymentLinks[idx], ...updateFields };
    return structuredClone(mem.ecommercePaymentLinks[idx]);
  },

  async revertPaymentLinkToPending(id: string): Promise<void> {
    const nowIso = new Date().toISOString();
    if (isMongoConnected()) {
      await EcommercePaymentLinkModel.updateOne(
        { id },
        { $set: { status: 'pending', paidAt: '', updatedAt: nowIso } }
      );
      return;
    }
    const idx = mem.ecommercePaymentLinks.findIndex((l) => l.id === id);
    if (idx >= 0) {
      mem.ecommercePaymentLinks[idx].status = 'pending';
      mem.ecommercePaymentLinks[idx].paidAt = '';
      mem.ecommercePaymentLinks[idx].updatedAt = nowIso;
    }
  },
};
