import type { ChannelType } from '@/types';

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
  maxAgents: number | null;
  maxSocialChannels: number | null;
  maxMonthlyChats: number | null;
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

export const PLAN_LIST: PlanDefinition[] = [
  {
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
  {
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
  {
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
];

export const PLAN_MAP: Record<PlanId, PlanDefinition> = {
  Starter: PLAN_LIST[0],
  Growth: PLAN_LIST[1],
  Scale: PLAN_LIST[2],
};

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
  if (planId === 'Growth') return PLAN_MAP.Growth;
  if (planId === 'Scale') return PLAN_MAP.Scale;
  return PLAN_MAP.Starter;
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

export function hasWidgetAccess(planId?: string | null): boolean {
  return getPlanDefinition(planId).entitlements.widgetAccess;
}

export function formatBdt(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} BDT`;
}

export function getPlanRank(planId: PlanId): number {
  if (planId === 'Starter') return 1;
  if (planId === 'Growth') return 2;
  return 3;
}
