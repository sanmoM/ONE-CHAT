export type ChannelType =
  | 'whatsapp'
  | 'instagram'
  | 'facebook'
  | 'telegram'
  | 'tiktok'
  | 'linkedin'
  | 'webchat';

export type ConversationStatus = 'open' | 'pending' | 'resolved' | 'snoozed';

export type AgentRole =
  | 'Workspace Owner'
  | 'Admin'
  | 'Manager'
  | 'Supervisor'
  | 'Agent'
  | 'Analyst';

export type AgentAvailability = 'online' | 'away' | 'offline';

export type NavSection =
  | 'dashboard'
  | 'inbox'
  | 'channels'
  | 'contacts'
  | 'analytics'
  | 'ai-assistant'
  | 'ecommerce'
  | 'team'
  | 'widget'
  | 'billing'
  | 'settings';

export type AuthScreenMode =
  | 'login'
  | 'register'
  | 'forgot-password'
  | 'verify-otp'
  | 'reset-password'
  | 'two-factor';

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  industry: string;
  timezone: string;
  plan: 'Starter' | 'Growth' | 'Scale';
  memberCount: number;
}

export interface Agent {
  id: string;
  name: string;
  email: string;
  role: AgentRole;
  team: string;
  availability: AgentAvailability;
  avatarUrl?: string;
  activeChats: number;
  maxChats: number;
  autoAssignEnabled?: boolean;
  avgResponseMinutes: number;
  csatScore: number;
  permissions: string[];
}

export interface Team {
  id: string;
  name: string;
  description: string;
  routingStrategy: 'Round Robin' | 'Load Balanced' | 'Manual';
  slaMinutes: number;
  memberIds: string[];
}

export interface ChannelAccount {
  id: string;
  type: ChannelType;
  name: string;
  handle: string;
  status: 'connected' | 'disconnected' | 'attention';
  webhookHealthy: boolean;
  inboundToday: number;
  avgResponseTime: string;
  connectedAt?: string;
  autoAssignTeam?: string;
  webhookUrl?: string;
  oauthConnectedAs?: string;
  apiRequirementNote?: string;
  platformIdLabel?: string;
  platformIdValue?: string;
  businessAccountId?: string;
  metaAppId?: string;
  verifyTokenHint?: string;
  oauthScopes?: string[];
  webhookEvents?: string[];
  lastWebhookTestAt?: string;
  metaSuiteLinked?: boolean;
}

export interface ContactIdentity {
  channel: ChannelType;
  handle: string;
  verified: boolean;
}

export interface ContactNote {
  id: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface ContactCustomField {
  id: string;
  key: string;
  value: string;
}

export interface Contact {
  id: string;
  name: string;
  email: string;
  phone: string;
  company?: string;
  location: string;
  lifecycleStage: 'Lead' | 'Customer' | 'VIP' | 'At Risk';
  avatarUrl?: string;
  tags: string[];
  customFields: ContactCustomField[];
  identities: ContactIdentity[];
  notes: ContactNote[];
  totalConversations: number;
  lifetimeValue: number;
  lastSeenAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  senderType: 'customer' | 'agent' | 'system' | 'ai';
  senderName: string;
  senderAvatar?: string;
  content: string;
  isInternalNote?: boolean;
  deliveryStatus?: 'sent' | 'delivered' | 'read';
  channel: ChannelType;
  createdAt: string;
  attachment?: {
    name: string;
    size: string;
    type: 'image' | 'pdf' | 'order';
    url?: string;
  };
  translatedText?: string;
}

export interface Conversation {
  id: string;
  contactId: string;
  channel: ChannelType;
  status: ConversationStatus;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  important?: boolean;
  isSpam?: boolean;
  assignedAgentId: string | null;
  assignedTeam?: string;
  subject: string;
  lastMessagePreview: string;
  lastMessageAt: string;
  unreadCount: number;
  sentiment: 'Positive' | 'Neutral' | 'Negative';
  tags: string[];
  messages: Message[];
}

export interface ActiveSession {
  id: string;
  device: string;
  location: string;
  ipAddress: string;
  lastActive: string;
  current: boolean;
}

export interface AppNotification {
  id: string;
  title: string;
  detail: string;
  time: string;
  read: boolean;
  conversationId?: string;
  avatarUrl?: string;
}

export interface AutomationStep {
  id: string;
  kind: 'trigger' | 'condition' | 'action';
  title: string;
  detail: string;
  field?: string;
  operator?: string;
  value?: string;
}

export interface AutomationWorkflow {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  channelScope: ChannelType | 'all';
  executionsCount: number;
  lastTriggeredAt: string;
  steps: AutomationStep[];
}

export interface AutomationExecution {
  id: string;
  workflowId: string;
  workflowName: string;
  contactName: string;
  channel: ChannelType;
  status: 'Executed' | 'Skipped' | 'Failed';
  durationMs: number;
  summary: string;
  executedAt: string;
}

export interface AiKnowledgeItem {
  id: string;
  title: string;
  category: string;
  content: string;
  updatedAt: string;
}

export type AiBrainEntryKind = 'brain_fact' | 'human_message' | 'instruction';

export interface AiBrainEntry {
  id: string;
  scope: 'global' | 'user';
  contactId?: string;
  contactName?: string;
  kind: AiBrainEntryKind;
  title: string;
  content: string;
  language: string;
  active: boolean;
  updatedAt: string;
}

export interface AiUserProfile {
  id: string;
  contactId: string;
  conversationId?: string;
  channel: ChannelType;
  collectedName: string;
  collectedPhone: string;
  collectedEmail: string;
  summaryNotes: string;
  sourceMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiSettings {
  enabled: boolean;
  tone: 'Professional' | 'Friendly' | 'Concise';
  replySuggestions: boolean;
  autoReplyEnabled: boolean;
  autoSummary: boolean;
  autoTranslate: boolean;
  targetLanguage: string;
  sentimentAlerts: boolean;
  intentDetection: boolean;
  humanHandoffEnabled: boolean;
  handoffKeywords: string[];
  handoffTeam: string;
  confidenceThreshold: number;
  collectLeadInfo?: boolean;
}

export type AiProviderKind =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'mistral'
  | 'together'
  | 'deepseek'
  | 'huggingface'
  | 'custom_openai';

export interface AiProviderPreset {
  provider: AiProviderKind;
  name: string;
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  isFreeTier: boolean;
  requiresBaseUrl: boolean;
  description: string;
}

export interface AiProviderConfigPublic {
  id: string;
  label: string;
  provider: AiProviderKind;
  model: string;
  baseUrl: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  enabled: boolean;
  priority: number;
  isFreeTier: boolean;
  lastStatus: 'idle' | 'ok' | 'error';
  lastError: string;
  lastUsedAt: string;
  successCount: number;
  errorCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AiUsageMetrics {
  creditsUsed: number;
  creditsLimit: number;
  repliesGenerated: number;
  autoResolvedCount: number;
  summariesGenerated: number;
  avgTimeSavedSec: number;
  dailyCredits: Array<{ date: string; credits: number; autoReplies: number }>;
  intentBreakdown: Array<{ intent: string; count: number }>;
}

export interface BillingInvoiceLineItem {
  label: string;
  qty: number;
  unitPrice: number;
}

export interface BillingInvoice {
  id: string;
  date: string;
  description: string;
  amount: number;
  subtotal: number;
  tax: number;
  currency?: 'BDT';
  planId?: 'Starter' | 'Growth' | 'Scale';
  cadence?: 'monthly' | 'annual';
  paymentMethod?: string;
  transactionRef?: string;
  status: 'Paid' | 'Pending';
  paymentLast4: string;
  billingEmail: string;
  lineItems: BillingInvoiceLineItem[];
}

export interface PaymentTransaction {
  id: string;
  date: string;
  amount: number;
  currency?: 'BDT';
  method: string;
  reference?: string;
  status: 'Succeeded' | 'Refunded' | 'Failed';
  invoiceId: string;
}

export interface SubscriptionState {
  planId: 'Starter' | 'Growth' | 'Scale';
  cadence: 'monthly' | 'annual';
  status: 'Active' | 'Canceling' | 'Inactive';
  currency?: 'BDT';
  renewsAt: string;
  autoRenew: boolean;
  cardBrand: string;
  cardLast4: string;
  cardExpiry: string;
  lastPaidAt?: string;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  maskedPrefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string;
}

export interface WebhookEndpointConfig {
  url: string;
  events: string[];
  enabled: boolean;
}

export interface SmtpPublicConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  hasPassword: boolean;
  maskedPassword: string;
  fromName: string;
  fromEmail: string;
  appPublicUrl: string;
  lastTestedAt: string;
  lastTestStatus: 'success' | 'error' | '';
  lastTestError: string;
  updatedAt: string;
  source: 'panel' | 'env' | 'none';
  configured: boolean;
}

export interface SmtpConfigUpdatePayload {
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

export interface AuditLogEntry {
  id: string;
  actor: string;
  action: string;
  target: string;
  ipAddress: string;
  timestamp: string;
}

export interface ChatWidgetConfig {
  brandName: string;
  logoMark: 'bubble' | 'spark' | 'shield' | 'bolt';
  welcomeHeading: string;
  welcomeSubtext: string;
  accentColor: string;
  position: 'bottom-right' | 'bottom-left';
  requirePreChatEmail: boolean;
  preChatFields: {
    name: boolean;
    email: boolean;
    department: boolean;
  };
  showAgentAvatars: boolean;
  offlineHeading: string;
  offlineMessage: string;
  language: string;
  allowedDomains: string[];
}

export interface DashboardMetrics {
  totalConversations: number;
  openConversations: number;
  unreadConversations: number;
  resolvedConversations: number;
  openDelta: string;
  avgFirstResponseSec: number;
  avgResolutionMin: number;
  responseDelta: string;
  resolutionRate: number;
  resolutionDelta: string;
  csatScore: number;
  csatDelta: string;
  dailyVolume: Array<{
    date: string;
    whatsapp: number;
    instagram: number;
    facebook: number;
    webchat: number;
    resolved: number;
  }>;
  responseTrend: Array<{
    hour: string;
    seconds: number;
    slaTarget: number;
  }>;
  recentActivities: Array<{
    id: string;
    actor: string;
    summary: string;
    channel: ChannelType;
    timestamp: string;
  }>;
}

export interface MessengerWebhookLogEntry {
  id: string;
  kind: 'verification' | 'message' | 'echo' | 'postback' | 'delivery' | 'read' | 'rejected';
  ok: boolean;
  signatureStatus: 'verified' | 'invalid' | 'unverified_no_app_secret' | 'not_applicable';
  pageId?: string;
  senderId?: string;
  summary: string;
  payloadSnippet?: string;
  timestamp: string;
}

export interface MessengerServerConfig {
  callbackPath: string;
  publicBaseUrl?: string | null;
  publicOriginSource?: 'ngrok' | 'env' | 'request' | 'local';
  isPublicHttps?: boolean;
  isPreviewGated?: boolean;
  verifyToken: string;
  verifyTokenFromEnv: boolean;
  pageId: string;
  pageName: string;
  metaAppId: string;
  autoAssignTeam: string;
  hasAppSecret: boolean;
  appSecretMasked: string;
  appSecretFromEnv: boolean;
  hasPageAccessToken: boolean;
  pageAccessTokenMasked: string;
  pageTokenFromEnv: boolean;
  verifiedAt: string | null;
  lastEventAt: string | null;
  disconnected: boolean;
  profilePicAccessBlocked?: boolean;
  profilePicAccessHint?: string;
}

export interface NgrokStatus {
  active: boolean;
  url: string | null;
  domain: string | null;
  hasEnvAuthtoken: boolean;
  autostartEnabled: boolean;
  startedAt: string | null;
  error: string | null;
}

export interface MessengerServerState {
  channel: ChannelAccount | null;
  config: MessengerServerConfig;
  events: MessengerWebhookLogEntry[];
  conversations: Conversation[];
  contacts: Contact[];
}

export interface TelegramWebhookLogEntry {
  id: string;
  kind: 'verification' | 'message' | 'callback_query' | 'echo' | 'sync' | 'rejected';
  ok: boolean;
  chatId?: string;
  senderUsername?: string;
  summary: string;
  payloadSnippet?: string;
  timestamp: string;
}

export interface TelegramServerConfig {
  callbackPath: string;
  publicBaseUrl?: string | null;
  publicOriginSource?: 'ngrok' | 'env' | 'request' | 'local';
  isPublicHttps?: boolean;
  isPreviewGated?: boolean;
  botUsername: string;
  botDisplayName: string;
  botId: string;
  autoAssignTeam: string;
  mode: 'polling' | 'webhook';
  webhookUrl: string;
  hasBotToken: boolean;
  botTokenMasked: string;
  botTokenFromEnv: boolean;
  hasWebhookSecret: boolean;
  webhookSecretMasked: string;
  webhookSecretFromEnv: boolean;
  verifiedAt: string | null;
  lastEventAt: string | null;
  disconnected: boolean;
}

export interface TelegramServerState {
  channel: ChannelAccount | null;
  config: TelegramServerConfig;
  events: TelegramWebhookLogEntry[];
  conversations: Conversation[];
  contacts: Contact[];
}

export type EcommercePlatform = 'manual' | 'woocommerce' | 'shopify' | 'custom';

export type EcommercePaymentProvider = 'ssl' | 'bkash' | 'nagad' | 'bank';

export interface EcommercePublicPaymentApiEntry {
  id: string;
  provider: EcommercePaymentProvider;
  label: string;
  apiUrl: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  hasApiSecret: boolean;
  maskedApiSecret: string;
  enabled: boolean;
  lastSyncedAt?: string;
  lastSyncStatus?: string;
}

export interface EcommercePublicConfig {
  enabled: boolean;
  storeName: string;
  storeUrl: string;
  platform: EcommercePlatform;
  apiBaseUrl: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  hasApiSecret: boolean;
  currency: string;
  deliveryChargeInside: number;
  deliveryChargeOutside: number;
  cashOnDelivery: boolean;
  autoConfirmOrders: boolean;
  autoReduceStock: boolean;
  advancePaymentNumber?: string;
  paymentApiUrl?: string;
  hasPaymentApiKey?: boolean;
  maskedPaymentApiKey?: string;
  paymentApis?: EcommercePublicPaymentApiEntry[];
  lastPaymentSyncAt?: string;
  lastPaymentSyncStatus?: string;
  lastSyncedAt?: string;
  lastSyncStatus?: string;
  updatedAt: string;
}

export interface EcommerceProduct {
  id: string;
  sku: string;
  name: string;
  description: string;
  category: string;
  price: number;
  salePrice?: number | null;
  currency: string;
  stock: number;
  unit: string;
  variants: string[];
  imageUrl?: string;
  productUrl?: string;
  paymentUrl?: string;
  keywords: string[];
  active: boolean;
  source: 'manual' | 'sync' | 'import';
  externalId?: string;
  updatedAt: string;
}

export type EcommerceOrderStatus =
  | 'Pending'
  | 'Confirmed'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled';

export type EcommercePaymentMethod = 'COD' | 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank' | 'Other';

export type EcommerceOrderPaymentStatus = 'Paid' | 'Pending' | 'COD' | 'Refunded';

export interface EcommerceOrderItem {
  productId: string;
  productName: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
  variant?: string;
  lineTotal: number;
}

export interface EcommerceOrder {
  id: string;
  orderNumber: string;
  conversationId?: string;
  contactId?: string;
  channel: ChannelType;
  source: 'ai' | 'manual';
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  deliveryAddress: string;
  city?: string;
  items: EcommerceOrderItem[];
  subtotal: number;
  deliveryCharge: number;
  total: number;
  currency: string;
  paymentMethod: EcommercePaymentMethod;
  paymentStatus?: EcommerceOrderPaymentStatus;
  paymentId?: string;
  paymentReference?: string;
  status: EcommerceOrderStatus;
  cancellationRequestedAt?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export type EcommercePaymentRecordStatus = 'Paid' | 'Pending' | 'Failed' | 'Refunded';

export interface EcommercePaymentRecord {
  id: string;
  paymentId: string;
  orderNumber?: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  currency: string;
  method: EcommercePaymentMethod;
  status: EcommercePaymentRecordStatus;
  reference?: string;
  note?: string;
  source: 'sync' | 'manual';
  paidAt: string;
  createdAt: string;
  updatedAt: string;
}

export type PlatformRole = AgentRole;

export type PermissionKey =
  | 'dashboard:view'
  | 'inbox:manage'
  | 'contacts:manage'
  | 'channels:configure'
  | 'ai:manage'
  | 'ecommerce:manage'
  | 'analytics:export'
  | 'team:invite'
  | 'users:manage'
  | 'widget:manage'
  | 'billing:manage'
  | 'settings:smtp';

export interface PermissionDefinition {
  id: PermissionKey;
  label: string;
  description: string;
  group: 'Core' | 'Operations' | 'Administration';
}

export interface PlatformUser {
  id: string;
  name: string;
  email: string;
  role: PlatformRole;
  workspaceId: string;
  status: 'active' | 'disabled';
  useCustomPermissions: boolean;
  permissions: PermissionKey[];
  effectivePermissions: PermissionKey[];
  lastLoginAt: string;
  twoFactorEnabled: boolean;
  avatarUrl: string;
}

export interface CreatePlatformUserPayload {
  name: string;
  email: string;
  password: string;
  role: PlatformRole;
  status: 'active' | 'disabled';
  useCustomPermissions: boolean;
  permissions: PermissionKey[];
}

export interface UpdatePlatformUserPayload {
  id: string;
  name?: string;
  role?: PlatformRole;
  status?: 'active' | 'disabled';
  password?: string;
  useCustomPermissions?: boolean;
  permissions?: PermissionKey[];
}

export interface RolePermissionsBundle {
  catalog: PermissionDefinition[];
  roles: Record<PlatformRole, PermissionKey[]>;
  roleOrder: PlatformRole[];
}

