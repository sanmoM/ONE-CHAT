import mongoose, { Schema } from 'mongoose';

const UserSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, required: true, default: 'Workspace Owner' },
    workspaceId: { type: String, required: true, default: '' },
    status: { type: String, enum: ['active', 'disabled'], default: 'active' },
    useCustomPermissions: { type: Boolean, default: false },
    permissions: { type: [String], default: [] },
    lastLoginAt: { type: String, default: '' },
    twoFactorEnabled: { type: Boolean, default: false },
    twoFactorSecret: { type: String, default: '' },
    twoFactorPendingSecret: { type: String, default: '' },
    twoFactorVerifiedAt: { type: String, default: '' },
    twoFactorLastStep: { type: Number, default: 0 },
    avatarUrl: { type: String },
  },
  { timestamps: true }
);

const RolePermissionSchema = new Schema(
  {
    workspaceId: { type: String, required: true, index: true },
    role: { type: String, required: true },
    permissions: { type: [String], default: [] },
    updatedAt: { type: String, default: '' },
  },
  { timestamps: false }
);
RolePermissionSchema.index({ workspaceId: 1, role: 1 }, { unique: true });

const SessionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, index: true },
    device: { type: String, required: true },
    location: { type: String, default: 'Unknown' },
    ipAddress: { type: String, default: '127.0.0.1' },
    lastActive: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

const PasswordResetOtpSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    otpHash: { type: String, required: true },
    verified: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

const WorkspaceSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    slug: { type: String, required: true },
    industry: { type: String, required: true },
    timezone: { type: String, required: true },
    plan: { type: String, enum: ['Starter', 'Growth', 'Scale'], default: 'Growth' },
    memberCount: { type: Number, default: 1 },
  },
  { timestamps: true }
);

const AgentSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true },
    role: { type: String, required: true },
    team: { type: String, required: true },
    availability: { type: String, enum: ['online', 'away', 'offline'], default: 'online' },
    avatarUrl: { type: String },
    activeChats: { type: Number, default: 0 },
    maxChats: { type: Number, default: 8 },
    autoAssignEnabled: { type: Boolean, default: true },
    avgResponseMinutes: { type: Number, default: 2.0 },
    csatScore: { type: Number, default: 98.0 },
    permissions: [{ type: String }],
  },
  { timestamps: true }
);

const TeamSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    routingStrategy: {
      type: String,
      enum: ['Round Robin', 'Load Balanced', 'Manual'],
      default: 'Round Robin',
    },
    slaMinutes: { type: Number, default: 5 },
    memberIds: [{ type: String }],
  },
  { timestamps: true }
);

const ChannelSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: ['whatsapp', 'instagram', 'facebook', 'telegram', 'tiktok', 'linkedin', 'webchat'],
      required: true,
    },
    name: { type: String, required: true },
    handle: { type: String, required: true },
    status: { type: String, enum: ['connected', 'disconnected', 'attention'], default: 'connected' },
    webhookHealthy: { type: Boolean, default: true },
    inboundToday: { type: Number, default: 0 },
    avgResponseTime: { type: String, default: '—' },
    connectedAt: { type: String },
    autoAssignTeam: { type: String },
    webhookUrl: { type: String },
    oauthConnectedAs: { type: String },
    apiRequirementNote: { type: String },
    platformIdLabel: { type: String },
    platformIdValue: { type: String },
    businessAccountId: { type: String },
    metaAppId: { type: String },
    verifyTokenHint: { type: String },
    oauthScopes: [{ type: String }],
    webhookEvents: [{ type: String }],
    lastWebhookTestAt: { type: String },
    metaSuiteLinked: { type: Boolean },
  },
  { timestamps: true }
);

const ContactSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    psid: { type: String, index: true },
    name: { type: String, required: true },
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
    company: { type: String },
    location: { type: String, default: '' },
    lifecycleStage: {
      type: String,
      enum: ['Lead', 'Customer', 'VIP', 'At Risk'],
      default: 'Lead',
    },
    avatarUrl: { type: String },
    tags: [{ type: String }],
    customFields: [{ id: String, key: String, value: String }],
    identities: [{ channel: String, handle: String, verified: Boolean }],
    notes: [{ id: String, authorName: String, content: String, createdAt: String }],
    totalConversations: { type: Number, default: 0 },
    lifetimeValue: { type: Number, default: 0 },
    lastSeenAt: { type: String, required: true },
  },
  { timestamps: true }
);

const MessageSubSchema = new Schema(
  {
    id: { type: String, required: true },
    conversationId: { type: String, required: true },
    senderType: { type: String, enum: ['customer', 'agent', 'system', 'ai'], required: true },
    senderName: { type: String, required: true },
    senderAvatar: { type: String },
    content: { type: String, default: '' },
    isInternalNote: { type: Boolean },
    deliveryStatus: { type: String, enum: ['sent', 'delivered', 'read'] },
    channel: { type: String, required: true },
    createdAt: { type: String, required: true },
    attachment: {
      name: { type: String },
      size: { type: String },
      type: { type: String, enum: ['image', 'pdf', 'order'] },
      url: { type: String },
    },
    translatedText: { type: String },
  },
  { _id: false }
);

const ConversationSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    contactId: { type: String, required: true, index: true },
    psid: { type: String, index: true },
    channel: { type: String, required: true },
    status: { type: String, enum: ['open', 'pending', 'resolved', 'snoozed'], default: 'open' },
    priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
    important: { type: Boolean, default: false },
    isSpam: { type: Boolean, default: false },
    assignedAgentId: { type: String, default: null },
    assignedTeam: { type: String },
    subject: { type: String, required: true },
    lastMessagePreview: { type: String, default: '' },
    lastMessageAt: { type: String, required: true },
    unreadCount: { type: Number, default: 0 },
    sentiment: { type: String, enum: ['Positive', 'Neutral', 'Negative'], default: 'Neutral' },
    tags: [{ type: String }],
    messages: [MessageSubSchema],
  },
  { timestamps: true }
);

const WorkflowSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    enabled: { type: Boolean, default: true },
    channelScope: { type: String, default: 'all' },
    executionsCount: { type: Number, default: 0 },
    lastTriggeredAt: { type: String, required: true },
    steps: [
      {
        id: String,
        kind: { type: String, enum: ['trigger', 'condition', 'action'] },
        title: String,
        detail: String,
        field: String,
        operator: String,
        value: String,
      },
    ],
  },
  { timestamps: true }
);

const WorkflowExecutionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    workflowId: { type: String, required: true },
    workflowName: { type: String, required: true },
    contactName: { type: String, required: true },
    channel: { type: String, required: true },
    status: { type: String, enum: ['Executed', 'Skipped', 'Failed'], required: true },
    durationMs: { type: Number, default: 20 },
    summary: { type: String, default: '' },
    executedAt: { type: String, required: true },
  },
  { timestamps: true }
);

const AiSettingsSchema = new Schema(
  {
    workspaceId: { type: String, required: true, unique: true },
    enabled: { type: Boolean, default: true },
    tone: { type: String, enum: ['Professional', 'Friendly', 'Concise'], default: 'Professional' },
    replySuggestions: { type: Boolean, default: true },
    autoReplyEnabled: { type: Boolean, default: true },
    autoSummary: { type: Boolean, default: true },
    autoTranslate: { type: Boolean, default: true },
    targetLanguage: { type: String, default: 'English' },
    sentimentAlerts: { type: Boolean, default: true },
    intentDetection: { type: Boolean, default: true },
    humanHandoffEnabled: { type: Boolean, default: true },
    handoffKeywords: [{ type: String }],
    handoffTeam: { type: String, default: 'Customer Operations' },
    confidenceThreshold: { type: Number, default: 0.8 },
    collectLeadInfo: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const AiKnowledgeSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    category: { type: String, required: true },
    content: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { timestamps: false }
);

const AiBrainEntrySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    scope: { type: String, enum: ['global', 'user'], default: 'global', index: true },
    contactId: { type: String, default: '', index: true },
    contactName: { type: String, default: '' },
    kind: {
      type: String,
      enum: ['brain_fact', 'human_message', 'instruction'],
      default: 'brain_fact',
    },
    title: { type: String, required: true },
    content: { type: String, required: true },
    language: { type: String, default: 'Auto' },
    active: { type: Boolean, default: true },
    updatedAt: { type: String, required: true },
  },
  { timestamps: false }
);

const AiUserProfileSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    contactId: { type: String, required: true, index: true },
    conversationId: { type: String, default: '' },
    channel: { type: String, required: true, default: 'webchat' },
    collectedName: { type: String, default: '' },
    collectedPhone: { type: String, default: '' },
    collectedEmail: { type: String, default: '' },
    summaryNotes: { type: String, default: '' },
    sourceMessage: { type: String, default: '' },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { timestamps: false }
);
AiUserProfileSchema.index({ workspaceId: 1, contactId: 1 }, { unique: true });

const AiProviderSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    label: { type: String, required: true },
    provider: {
      type: String,
      enum: [
        'gemini',
        'groq',
        'openrouter',
        'mistral',
        'together',
        'deepseek',
        'huggingface',
        'custom_openai',
      ],
      required: true,
      default: 'gemini',
    },
    model: { type: String, required: true },
    baseUrl: { type: String, default: '' },
    apiKeyEncrypted: { type: String, default: '' },
    hasApiKey: { type: Boolean, default: false },
    maskedApiKey: { type: String, default: '' },
    enabled: { type: Boolean, default: true },
    priority: { type: Number, default: 10 },
    isFreeTier: { type: Boolean, default: false },
    lastStatus: { type: String, enum: ['idle', 'ok', 'error'], default: 'idle' },
    lastError: { type: String, default: '' },
    lastUsedAt: { type: String, default: '' },
    successCount: { type: Number, default: 0 },
    errorCount: { type: Number, default: 0 },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { timestamps: false }
);

const AiUsageSchema = new Schema(
  {
    workspaceId: { type: String, required: true, unique: true },
    creditsUsed: { type: Number, default: 0 },
    creditsLimit: { type: Number, default: 10000 },
    repliesGenerated: { type: Number, default: 0 },
    autoResolvedCount: { type: Number, default: 0 },
    summariesGenerated: { type: Number, default: 0 },
    avgTimeSavedSec: { type: Number, default: 48 },
    dailyCredits: [{ date: String, credits: Number, autoReplies: Number }],
    intentBreakdown: [{ intent: String, count: Number }],
  },
  { timestamps: true }
);

const SubscriptionSchema = new Schema(
  {
    workspaceId: { type: String, required: true, unique: true },
    planId: { type: String, enum: ['Starter', 'Growth', 'Scale'], default: 'Starter' },
    cadence: { type: String, enum: ['monthly', 'annual'], default: 'monthly' },
    status: { type: String, enum: ['Active', 'Canceling', 'Inactive'], default: 'Active' },
    currency: { type: String, default: 'BDT' },
    renewsAt: { type: String, default: '' },
    autoRenew: { type: Boolean, default: true },
    cardBrand: { type: String, default: '' },
    cardLast4: { type: String, default: '' },
    cardExpiry: { type: String, default: '' },
    lastPaidAt: { type: String, default: '' },
  },
  { timestamps: true }
);

const InvoiceSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    date: { type: String, required: true },
    description: { type: String, required: true },
    amount: { type: Number, required: true },
    subtotal: { type: Number, required: true },
    tax: { type: Number, default: 0 },
    currency: { type: String, default: 'BDT' },
    planId: { type: String, enum: ['Starter', 'Growth', 'Scale'] },
    cadence: { type: String, enum: ['monthly', 'annual'] },
    paymentMethod: { type: String, default: '' },
    transactionRef: { type: String, default: '' },
    status: { type: String, enum: ['Paid', 'Pending'], default: 'Paid' },
    paymentLast4: { type: String, default: '' },
    billingEmail: { type: String, default: '' },
    lineItems: [{ label: String, qty: Number, unitPrice: Number }],
  },
  { timestamps: true }
);

const PaymentTransactionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    date: { type: String, required: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'BDT' },
    method: { type: String, required: true },
    reference: { type: String, default: '' },
    status: { type: String, enum: ['Succeeded', 'Refunded', 'Failed'], default: 'Succeeded' },
    invoiceId: { type: String, required: true },
  },
  { timestamps: true }
);

const AuditLogSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    actor: { type: String, required: true },
    action: { type: String, required: true },
    target: { type: String, required: true },
    ipAddress: { type: String, default: 'Internal' },
    timestamp: { type: String, required: true },
  },
  { timestamps: true }
);

const ApiKeySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    maskedPrefix: { type: String, required: true },
    keyHash: { type: String, required: true },
    scopes: [{ type: String }],
    createdAt: { type: String, required: true },
    lastUsedAt: { type: String, required: true },
  },
  { timestamps: false }
);

const WebhookConfigSchema = new Schema(
  {
    workspaceId: { type: String, required: true, unique: true },
    url: { type: String, default: '' },
    events: [{ type: String }],
    enabled: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const SmtpConfigSchema = new Schema(
  {
    workspaceId: { type: String, required: true, unique: true },
    enabled: { type: Boolean, default: false },
    host: { type: String, default: '' },
    port: { type: Number, default: 587 },
    secure: { type: Boolean, default: false },
    user: { type: String, default: '' },
    passwordEncrypted: { type: String, default: '' },
    fromName: { type: String, default: 'RelayDesk' },
    fromEmail: { type: String, default: '' },
    appPublicUrl: { type: String, default: '' },
    lastTestedAt: { type: String, default: '' },
    lastTestStatus: { type: String, enum: ['success', 'error', ''], default: '' },
    lastTestError: { type: String, default: '' },
    updatedAt: { type: String, default: '' },
  },
  { timestamps: false }
);

const WidgetConfigSchema = new Schema(
  {
    workspaceId: { type: String, required: true, unique: true },
    brandName: { type: String, required: true },
    logoMark: { type: String, enum: ['bubble', 'spark', 'shield', 'bolt'], default: 'bubble' },
    welcomeHeading: { type: String, required: true },
    welcomeSubtext: { type: String, required: true },
    accentColor: { type: String, default: '#2563EB' },
    position: { type: String, enum: ['bottom-right', 'bottom-left'], default: 'bottom-right' },
    requirePreChatEmail: { type: Boolean, default: true },
    preChatFields: {
      name: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      department: { type: Boolean, default: true },
    },
    showAgentAvatars: { type: Boolean, default: true },
    offlineHeading: { type: String, required: true },
    offlineMessage: { type: String, required: true },
    language: { type: String, default: 'English' },
    allowedDomains: [{ type: String }],
  },
  { timestamps: true }
);

const MessengerConfigSchema = new Schema(
  {
    workspaceId: { type: String, required: true, unique: true },
    verifyToken: { type: String, required: true },
    appSecret: { type: String, default: '' },
    pageAccessToken: { type: String, default: '' },
    pageId: { type: String, default: '' },
    pageName: { type: String, default: '' },
    metaAppId: { type: String, default: '' },
    autoAssignTeam: { type: String, default: 'Customer Operations' },
    verifiedAt: { type: String, default: null },
    lastEventAt: { type: String, default: null },
    inboundToday: { type: Number, default: 0 },
    disconnected: { type: Boolean, default: false },
    seenMessageIds: [{ type: String }],
  },
  { timestamps: true }
);

const MessengerWebhookLogSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    kind: {
      type: String,
      enum: ['verification', 'message', 'echo', 'postback', 'delivery', 'read', 'rejected'],
      required: true,
    },
    ok: { type: Boolean, required: true },
    signatureStatus: {
      type: String,
      enum: ['verified', 'invalid', 'unverified_no_app_secret', 'not_applicable'],
      required: true,
    },
    pageId: { type: String },
    senderId: { type: String },
    summary: { type: String, required: true },
    payloadSnippet: { type: String },
    timestamp: { type: String, required: true },
  },
  { timestamps: true }
);

const TelegramConfigSchema = new Schema(
  {
    workspaceId: { type: String, required: true, unique: true },
    botToken: { type: String, default: '' },
    botUsername: { type: String, default: '' },
    botDisplayName: { type: String, default: '' },
    botId: { type: String, default: '' },
    webhookSecret: { type: String, default: '' },
    autoAssignTeam: { type: String, default: 'Customer Operations' },
    mode: { type: String, enum: ['polling', 'webhook'], default: 'polling' },
    webhookUrl: { type: String, default: '' },
    lastUpdateId: { type: Number, default: 0 },
    verifiedAt: { type: String, default: null },
    lastEventAt: { type: String, default: null },
    inboundToday: { type: Number, default: 0 },
    disconnected: { type: Boolean, default: false },
    seenMessageIds: [{ type: String }],
  },
  { timestamps: true }
);

const TelegramWebhookLogSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    kind: {
      type: String,
      enum: ['verification', 'message', 'callback_query', 'echo', 'sync', 'rejected'],
      required: true,
    },
    ok: { type: Boolean, required: true },
    chatId: { type: String },
    senderUsername: { type: String },
    summary: { type: String, required: true },
    payloadSnippet: { type: String },
    timestamp: { type: String, required: true },
  },
  { timestamps: true }
);

export const UserModel = mongoose.models.User || mongoose.model('User', UserSchema);
export const SessionModel = mongoose.models.Session || mongoose.model('Session', SessionSchema);
export const PasswordResetOtpModel =
  mongoose.models.PasswordResetOtp || mongoose.model('PasswordResetOtp', PasswordResetOtpSchema);
export const WorkspaceModel =
  mongoose.models.Workspace || mongoose.model('Workspace', WorkspaceSchema);
export const AgentModel = mongoose.models.Agent || mongoose.model('Agent', AgentSchema);
export const TeamModel = mongoose.models.Team || mongoose.model('Team', TeamSchema);
export const ChannelModel = mongoose.models.Channel || mongoose.model('Channel', ChannelSchema);
export const ContactModel = mongoose.models.Contact || mongoose.model('Contact', ContactSchema);
export const ConversationModel =
  mongoose.models.Conversation || mongoose.model('Conversation', ConversationSchema);
export const WorkflowModel =
  mongoose.models.Workflow || mongoose.model('Workflow', WorkflowSchema);
export const WorkflowExecutionModel =
  mongoose.models.WorkflowExecution ||
  mongoose.model('WorkflowExecution', WorkflowExecutionSchema);
export const AiSettingsModel =
  mongoose.models.AiSettings || mongoose.model('AiSettings', AiSettingsSchema);
export const AiKnowledgeModel =
  mongoose.models.AiKnowledge || mongoose.model('AiKnowledge', AiKnowledgeSchema);
export const AiBrainEntryModel =
  mongoose.models.AiBrainEntry || mongoose.model('AiBrainEntry', AiBrainEntrySchema);
export const AiUserProfileModel =
  mongoose.models.AiUserProfile || mongoose.model('AiUserProfile', AiUserProfileSchema);
export const AiProviderModel =
  mongoose.models.AiProvider || mongoose.model('AiProvider', AiProviderSchema);
export const AiUsageModel = mongoose.models.AiUsage || mongoose.model('AiUsage', AiUsageSchema);
export const SubscriptionModel =
  mongoose.models.Subscription || mongoose.model('Subscription', SubscriptionSchema);
export const InvoiceModel = mongoose.models.Invoice || mongoose.model('Invoice', InvoiceSchema);
export const PaymentTransactionModel =
  mongoose.models.PaymentTransaction ||
  mongoose.model('PaymentTransaction', PaymentTransactionSchema);
export const AuditLogModel =
  mongoose.models.AuditLog || mongoose.model('AuditLog', AuditLogSchema);
export const ApiKeyModel = mongoose.models.ApiKey || mongoose.model('ApiKey', ApiKeySchema);
export const WebhookConfigModel =
  mongoose.models.WebhookConfig || mongoose.model('WebhookConfig', WebhookConfigSchema);
export const SmtpConfigModel =
  mongoose.models.SmtpConfig || mongoose.model('SmtpConfig', SmtpConfigSchema);
export const RolePermissionModel =
  mongoose.models.RolePermission || mongoose.model('RolePermission', RolePermissionSchema);
export const WidgetConfigModel =
  mongoose.models.WidgetConfig || mongoose.model('WidgetConfig', WidgetConfigSchema);
export const MessengerConfigModel =
  mongoose.models.MessengerConfig || mongoose.model('MessengerConfig', MessengerConfigSchema);
export const MessengerWebhookLogModel =
  mongoose.models.MessengerWebhookLog ||
  mongoose.model('MessengerWebhookLog', MessengerWebhookLogSchema);
const PaymentApiEntrySchema = new Schema(
  {
    id: { type: String, required: true },
    provider: {
      type: String,
      enum: ['ssl', 'bkash', 'nagad', 'bank'],
      required: true,
      default: 'bkash',
    },
    label: { type: String, default: '' },
    apiUrl: { type: String, required: true },
    apiKey: { type: String, default: '' },
    apiSecret: { type: String, default: '' },
    enabled: { type: Boolean, default: true },
    lastSyncedAt: { type: String, default: '' },
    lastSyncStatus: { type: String, default: '' },
  },
  { _id: false }
);

const EcommerceConfigSchema = new Schema(
  {
    workspaceId: { type: String, required: true, unique: true },
    enabled: { type: Boolean, default: true },
    storeName: { type: String, default: '' },
    storeUrl: { type: String, default: '' },
    platform: {
      type: String,
      enum: ['manual', 'woocommerce', 'shopify', 'custom'],
      default: 'manual',
    },
    apiBaseUrl: { type: String, default: '' },
    apiKey: { type: String, default: '' },
    apiSecret: { type: String, default: '' },
    currency: { type: String, default: 'BDT' },
    deliveryChargeInside: { type: Number, default: 60 },
    deliveryChargeOutside: { type: Number, default: 120 },
    cashOnDelivery: { type: Boolean, default: true },
    autoConfirmOrders: { type: Boolean, default: true },
    autoReduceStock: { type: Boolean, default: true },
    advancePaymentNumber: { type: String, default: '' },
    paymentApiUrl: { type: String, default: '' },
    paymentApiKey: { type: String, default: '' },
    paymentApis: { type: [PaymentApiEntrySchema], default: [] },
    lastPaymentSyncAt: { type: String, default: '' },
    lastPaymentSyncStatus: { type: String, default: '' },
    lastSyncedAt: { type: String, default: '' },
    lastSyncStatus: { type: String, default: '' },
    updatedAt: { type: String, required: true },
  },
  { timestamps: false }
);

const EcommerceProductSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    sku: { type: String, default: '' },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    category: { type: String, default: 'General' },
    price: { type: Number, required: true },
    salePrice: { type: Number, default: null },
    currency: { type: String, default: 'BDT' },
    stock: { type: Number, default: 0 },
    unit: { type: String, default: 'pcs' },
    variants: { type: [String], default: [] },
    imageUrl: { type: String, default: '' },
    productUrl: { type: String, default: '' },
    paymentUrl: { type: String, default: '' },
    keywords: { type: [String], default: [] },
    active: { type: Boolean, default: true },
    source: { type: String, enum: ['manual', 'sync', 'import'], default: 'manual' },
    externalId: { type: String, default: '' },
    updatedAt: { type: String, required: true },
  },
  { timestamps: false }
);
EcommerceProductSchema.index({ workspaceId: 1, externalId: 1 });

const EcommerceOrderItemSchema = new Schema(
  {
    productId: { type: String, required: true },
    productName: { type: String, required: true },
    sku: { type: String, default: '' },
    quantity: { type: Number, required: true },
    unitPrice: { type: Number, required: true },
    variant: { type: String, default: '' },
    lineTotal: { type: Number, required: true },
  },
  { _id: false }
);

const EcommerceOrderSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    orderNumber: { type: String, required: true, index: true },
    conversationId: { type: String, default: '' },
    contactId: { type: String, default: '' },
    channel: { type: String, default: 'webchat' },
    source: { type: String, enum: ['ai', 'manual'], default: 'ai' },
    customerName: { type: String, required: true },
    customerPhone: { type: String, required: true },
    customerEmail: { type: String, default: '' },
    deliveryAddress: { type: String, required: true },
    city: { type: String, default: '' },
    items: { type: [EcommerceOrderItemSchema], default: [] },
    subtotal: { type: Number, required: true },
    deliveryCharge: { type: Number, required: true },
    total: { type: Number, required: true },
    currency: { type: String, default: 'BDT' },
    paymentMethod: {
      type: String,
      enum: ['COD', 'bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Other'],
      default: 'COD',
    },
    paymentStatus: {
      type: String,
      enum: ['Paid', 'Pending', 'COD', 'Refunded'],
      default: 'COD',
    },
    paymentId: { type: String, default: '' },
    paymentReference: { type: String, default: '' },
    status: {
      type: String,
      enum: ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'],
      default: 'Confirmed',
    },
    cancellationRequestedAt: { type: String, default: '' },
    note: { type: String, default: '' },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { timestamps: false }
);

const EcommercePaymentRecordSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    paymentId: { type: String, required: true, index: true },
    orderNumber: { type: String, default: '' },
    customerName: { type: String, required: true },
    customerPhone: { type: String, required: true, index: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'BDT' },
    method: {
      type: String,
      enum: ['COD', 'bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Other'],
      default: 'bKash',
    },
    status: {
      type: String,
      enum: ['Paid', 'Pending', 'Failed', 'Refunded'],
      default: 'Paid',
    },
    reference: { type: String, default: '' },
    note: { type: String, default: '' },
    source: { type: String, enum: ['sync', 'manual'], default: 'manual' },
    paidAt: { type: String, required: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { timestamps: false }
);
EcommercePaymentRecordSchema.index({ workspaceId: 1, paymentId: 1 });

export const TelegramConfigModel =
  mongoose.models.TelegramConfig || mongoose.model('TelegramConfig', TelegramConfigSchema);
export const TelegramWebhookLogModel =
  mongoose.models.TelegramWebhookLog ||
  mongoose.model('TelegramWebhookLog', TelegramWebhookLogSchema);
export const EcommerceConfigModel =
  mongoose.models.EcommerceConfig || mongoose.model('EcommerceConfig', EcommerceConfigSchema);
export const EcommerceProductModel =
  mongoose.models.EcommerceProduct || mongoose.model('EcommerceProduct', EcommerceProductSchema);
export const EcommerceOrderModel =
  mongoose.models.EcommerceOrder || mongoose.model('EcommerceOrder', EcommerceOrderSchema);
export const EcommercePaymentRecordModel =
  mongoose.models.EcommercePaymentRecord ||
  mongoose.model('EcommercePaymentRecord', EcommercePaymentRecordSchema);

const EcommercePaymentLinkItemSchema = new Schema(
  {
    productId: { type: String, required: true },
    productName: { type: String, required: true },
    sku: { type: String, default: '' },
    imageUrl: { type: String, default: '' },
    quantity: { type: Number, required: true },
    unitPrice: { type: Number, required: true },
    variant: { type: String, default: '' },
    lineTotal: { type: Number, required: true },
  },
  { _id: false }
);

const EcommercePaymentLinkSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    tranId: { type: String, required: true, unique: true, index: true },
    conversationId: { type: String, default: '' },
    contactId: { type: String, default: '' },
    channel: { type: String, default: 'webchat' },
    source: { type: String, enum: ['ai', 'manual'], default: 'manual' },
    items: { type: [EcommercePaymentLinkItemSchema], default: [] },
    subtotal: { type: Number, required: true },
    deliveryCharge: { type: Number, required: true },
    total: { type: Number, required: true },
    currency: { type: String, default: 'BDT' },
    customerName: { type: String, default: '' },
    customerPhone: { type: String, default: '' },
    customerEmail: { type: String, default: '' },
    deliveryAddress: { type: String, default: '' },
    city: { type: String, default: '' },
    note: { type: String, default: '' },
    paymentMethod: {
      type: String,
      enum: ['COD', 'bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Other'],
      default: 'bKash',
    },
    gatewayProvider: {
      type: String,
      enum: ['relaydesk', 'sslcommerz'],
      default: 'relaydesk',
    },
    status: {
      type: String,
      enum: ['pending', 'paid', 'expired', 'cancelled'],
      default: 'pending',
      index: true,
    },
    orderId: { type: String, default: '' },
    orderNumber: { type: String, default: '' },
    paymentId: { type: String, default: '' },
    paymentReference: { type: String, default: '' },
    valId: { type: String, default: '' },
    paidAt: { type: String, default: '' },
    expiresAt: { type: String, required: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { timestamps: false }
);

export const EcommercePaymentLinkModel =
  mongoose.models.EcommercePaymentLink ||
  mongoose.model('EcommercePaymentLink', EcommercePaymentLinkSchema);


