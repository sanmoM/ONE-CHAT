import { Globe, MessageCircle, Send } from 'lucide-react';
import { ChannelType } from '@/types';
import { cn } from '@/lib/utils';

export const CHANNEL_META: Record<
  ChannelType,
  { label: string; shortLabel: string; colorClass: string }
> = {
  whatsapp: {
    label: 'WhatsApp',
    shortLabel: 'WA',
    colorClass: 'text-emerald-600 dark:text-emerald-400',
  },
  instagram: {
    label: 'Instagram',
    shortLabel: 'IG',
    colorClass: 'text-rose-600 dark:text-rose-400',
  },
  facebook: {
    label: 'Messenger',
    shortLabel: 'FB',
    colorClass: 'text-blue-600 dark:text-blue-400',
  },
  telegram: {
    label: 'Telegram',
    shortLabel: 'TG',
    colorClass: 'text-sky-600 dark:text-sky-400',
  },
  tiktok: {
    label: 'TikTok',
    shortLabel: 'TT',
    colorClass: 'text-slate-900 dark:text-slate-100',
  },
  linkedin: {
    label: 'LinkedIn',
    shortLabel: 'IN',
    colorClass: 'text-sky-700 dark:text-sky-400',
  },
  webchat: {
    label: 'Web Chat',
    shortLabel: 'Web',
    colorClass: 'text-indigo-600 dark:text-indigo-400',
  },
};

export function ChannelIcon({
  channel,
  className,
}: {
  channel: ChannelType;
  className?: string;
}) {
  const meta = CHANNEL_META[channel];
  switch (channel) {
    case 'whatsapp':
      return (
        <svg viewBox="0 0 24 24" className={cn('h-4 w-4 shrink-0', meta.colorClass, className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
          <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
        </svg>
      );
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" className={cn('h-4 w-4 shrink-0', meta.colorClass, className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
          <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
          <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
        </svg>
      );
    case 'facebook':
      return <MessageCircle className={cn('h-4 w-4 shrink-0', meta.colorClass, className)} />;
    case 'telegram':
      return <Send className={cn('h-4 w-4 shrink-0', meta.colorClass, className)} />;
    case 'tiktok':
      return (
        <svg viewBox="0 0 24 24" className={cn('h-4 w-4 shrink-0', meta.colorClass, className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
        </svg>
      );
    case 'linkedin':
      return (
        <svg viewBox="0 0 24 24" className={cn('h-4 w-4 shrink-0', meta.colorClass, className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
          <rect width="4" height="12" x="2" y="9" />
          <circle cx="4" cy="4" r="2" />
        </svg>
      );
    case 'webchat':
    default:
      return <Globe className={cn('h-4 w-4 shrink-0', meta.colorClass, className)} />;
  }
}

export function ChannelLabel({
  channel,
  showIcon = true,
  className,
}: {
  channel: ChannelType;
  showIcon?: boolean;
  className?: string;
}) {
  const meta = CHANNEL_META[channel];
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300', className)}>
      {showIcon && <ChannelIcon channel={channel} className="h-3.5 w-3.5" />}
      <span>{meta.label}</span>
    </span>
  );
}
