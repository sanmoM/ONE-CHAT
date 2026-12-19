import type { ChannelType } from '../types';

export type PlanId = 'Starter' | 'Growth' | 'Scale';
export type BillingCadence = 'monthly' | 'annual';

export const CORE_SOCIAL_CHANNELS: ChannelType[] = [
  'whatsapp',
  'instagram',
  'facebook',
  'telegram',
];

export const ALL_SOCIAL_CHANNELS: ChannelType[] = [
  'whatsapp',
  'instagram',
  'facebook',
  'telegram',
  'tiktok',
  'linkedin',
];

export const ALL_CHANNEL_TYPES: ChannelType[] = [
  'whatsapp',
  'instagram',
  'facebook',
  'telegram',
  'tiktok',
  'linkedin',
  'webchat',
];

export interface PlanDefinition {
  id: PlanId;
  name: string;
  audience: string;
  currency: 'BDT';
  monthlyPrice: number;
  annualMonthlyPrice: number;
  annualTotalPrice: number;
  maxAgents: number | null; // null = unlimited
  maxSocialChannels: number | null; // null = unlimited
  maxMonthlyChats: number | null; // null = unlimited
  aiCreditsLimit: number;
  allowedChannelTypes: ChannelType[];
  features: string[];
  entitlements: {
    widgetAccess: boolean;
    ecommerceSupport: boolean;
    aiSupport: boolean;
    customSlaWebhook: boolean;
    ssoAuditExports: boolean;
  };
}

export const PLAN_CATALOG: Record<PlanId, PlanDefinition> = {
  Starter: {
    id: 'Starter',
    name: 'Starter',
    audience: 'For early-stage teams',
    currency: 'BDT',
    monthlyPrice: 1000,
    annualMonthlyPrice: 833,
    annualTotalPrice: 10000,
    maxAgents: 5,
    maxSocialChannels: 2,
    maxMonthlyChats: null,
    aiCreditsLimit: 10000,
    allowedChannelTypes: [...CORE_SOCIAL_CHANNELS],
    features: [
      'Up to 5 agent seats',
      '2 social channels',
      'Unlimited monthly active chats',
      'Standard reporting',
      'AI Support',
    ],
    entitlements: {
      widgetAccess: false,
      ecommerceSupport: false,
      aiSupport: true,
      customSlaWebhook: false,
      ssoAuditExports: false,
    },
  },
  Growth: {
    id: 'Growth',
    name: 'Growth',
    audience: 'For scaling operations',
    currency: 'BDT',
    monthlyPrice: 3000,
    annualMonthlyPrice: 2500,
    annualTotalPrice: 30000,
    maxAgents: 20,
    maxSocialChannels: 4,
    maxMonthlyChats: null,
    aiCreditsLimit: 30000,
    allowedChannelTypes: [...CORE_SOCIAL_CHANNELS],
    features: [
      'Up to 20 agent seats',
      'All 4 social channels',
      'Unlimited monthly active chats',
      'Ecommerce Support',
      'AI Support',
    ],
    entitlements: {
      widgetAccess: false,
      ecommerceSupport: true,
      aiSupport: true,
      customSlaWebhook: false,
      ssoAuditExports: false,
    },
  },
  Scale: {
    id: 'Scale',
    name: 'Scale Pro',
    audience: 'For enterprise & high-volume teams',
    currency: 'BDT',
    monthlyPrice: 5000,
    annualMonthlyPrice: 4167,
    annualTotalPrice: 50000,
    maxAgents: null,
    maxSocialChannels: null,
    maxMonthlyChats: null,
    aiCreditsLimit: 100000,
    allowedChannelTypes: [...ALL_CHANNEL_TYPES],
    features: [
      'Unlimited agent seats',
      'Custom SLA & dedicated webhook cluster',
      'All social channels',
      'Website Live Chat Widget',
      'SAML SSO & full audit exports',
      'Ecommerce Support',
      'AI Support',
    ],
    entitlements: {
      widgetAccess: true,
      ecommerceSupport: true,
      aiSupport: true,
      customSlaWebhook: true,
      ssoAuditExports: true,
    },
  },
};

export const SOCIAL_CHANNEL_TYPES: ChannelType[] = [...ALL_SOCIAL_CHANNELS];

export interface SubscriptionLike {
  planId?: string | null;
  status?: string | null;
  renewsAt?: string | null;
}

export interface ChannelEntitlements {
  packageActive: boolean;
  planId: PlanId | null;
  planName: string;
  maxSocialChannels: number | null;
  allowedChannelTypes: ChannelType[];
  widgetAccess: boolean;
  allChannelsIncluded: boolean;
}

export function getPlanDefinition(planId?: string | null): PlanDefinition {
  if (planId === 'Growth') return PLAN_CATALOG.Growth;
  if (planId === 'Scale') return PLAN_CATALOG.Scale;
  return PLAN_CATALOG.Starter;
}

export function isSubscriptionActive(sub?: SubscriptionLike | null): boolean {
  if (!sub) return false;
  if (sub.status === 'Inactive') return false;
  if (sub.status === 'Canceling' && sub.renewsAt) {
    const today = new Date().toISOString().slice(0, 10);
    if (sub.renewsAt < today) return false;
  }
  return sub.status === 'Active' || sub.status === 'Canceling';
}

export function getChannelEntitlements(sub?: SubscriptionLike | null): ChannelEntitlements {
  if (!isSubscriptionActive(sub)) {
    return {
      packageActive: false,
      planId: null,
      planName: 'No Active Package',
      maxSocialChannels: 0,
      allowedChannelTypes: [],
      widgetAccess: false,
      allChannelsIncluded: false,
    };
  }
  const plan = getPlanDefinition(sub?.planId);
  return {
    packageActive: true,
    planId: plan.id,
    planName: plan.name,
    maxSocialChannels: plan.maxSocialChannels,
    allowedChannelTypes: [...plan.allowedChannelTypes],
    widgetAccess: plan.entitlements.widgetAccess,
    allChannelsIncluded: plan.maxSocialChannels === null && plan.entitlements.widgetAccess,
  };
}

export function getRequiredPlanForChannel(type: ChannelType): PlanId {
  if (type === 'webchat' || type === 'tiktok' || type === 'linkedin') {
    return 'Scale';
  }
  return 'Starter';
}

export function checkChannelAllowed(
  sub: SubscriptionLike | null | undefined,
  channelType: ChannelType,
  activeSocialTypes: Set<ChannelType> | ChannelType[] = []
): {
  allowed: boolean;
  code?: 'NO_ACTIVE_PACKAGE' | 'PLAN_UPGRADE_REQUIRED' | 'PLAN_LIMIT_REACHED';
  message?: string;
  requiredPlan?: PlanId;
} {
  const ent = getChannelEntitlements(sub);
  if (!ent.packageActive || !ent.planId) {
    return {
      allowed: false,
      code: 'NO_ACTIVE_PACKAGE',
      message: 'No active package found. Activate Starter, Growth, or Scale Pro in Billing to access channels.',
      requiredPlan: getRequiredPlanForChannel(channelType),
    };
  }
  if (!ent.allowedChannelTypes.includes(channelType)) {
    const requiredPlan = getRequiredPlanForChannel(channelType);
    const requiredLabel = getPlanDefinition(requiredPlan).name;
    const channelLabel =
      channelType === 'webchat'
        ? 'Website Live Chat Widget'
        : channelType === 'tiktok'
        ? 'TikTok Business Messaging'
        : channelType === 'linkedin'
        ? 'LinkedIn Messaging'
        : channelType;
    return {
      allowed: false,
      code: 'PLAN_UPGRADE_REQUIRED',
      message: `${channelLabel} is available only on the ${requiredLabel} plan (${formatBdt(getPlanDefinition(requiredPlan).monthlyPrice)}/month).`,
      requiredPlan,
    };
  }
  const activeSet =
    activeSocialTypes instanceof Set ? activeSocialTypes : new Set(activeSocialTypes);
  const isSocial = SOCIAL_CHANNEL_TYPES.includes(channelType);
  if (isSocial && ent.maxSocialChannels !== null) {
    if (!activeSet.has(channelType) && activeSet.size >= ent.maxSocialChannels) {
      const nextPlan: PlanId = ent.planId === 'Starter' ? 'Growth' : 'Scale';
      return {
        allowed: false,
        code: 'PLAN_LIMIT_REACHED',
        message: `Your ${ent.planName} plan allows up to ${ent.maxSocialChannels} active social channels. Upgrade to ${getPlanDefinition(nextPlan).name} in Billing to activate more.`,
        requiredPlan: nextPlan,
      };
    }
  }
  return { allowed: true };
}

export function hasWidgetAccess(planId?: string | null): boolean {
  return getPlanDefinition(planId).entitlements.widgetAccess;
}

export function computePlanCharge(planId: PlanId, cadence: BillingCadence): {
  unitPrice: number;
  subtotal: number;
  tax: number;
  total: number;
  label: string;
} {
  const plan = getPlanDefinition(planId);
  const subtotal = cadence === 'annual' ? plan.annualTotalPrice : plan.monthlyPrice;
  const label =
    cadence === 'annual'
      ? `${plan.name} Plan — Annual (12 months, save 2 months)`
      : `${plan.name} Plan — Monthly Subscription`;
  return {
    unitPrice: subtotal,
    subtotal,
    tax: 0,
    total: subtotal,
    label,
  };
}

export function computeRenewalDate(cadence: BillingCadence, fromDate = new Date()): string {
  const next = new Date(fromDate.getTime());
  if (cadence === 'annual') {
    next.setFullYear(next.getFullYear() + 1);
  } else {
    next.setDate(next.getDate() + 30);
  }
  return next.toISOString().slice(0, 10);
}

export function formatBdt(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} BDT`;
}
