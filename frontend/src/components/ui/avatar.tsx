import { useState } from 'react';
import { cn, getInitials } from '@/lib/utils';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const sizeMap = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
};

export function Avatar({ src, name, size = 'md', className }: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={cn(
          'rounded-full object-cover shrink-0 border border-slate-200/80 dark:border-slate-700/80',
          sizeMap[size],
          className
        )}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={cn(
        'flex items-center justify-center rounded-full shrink-0 font-semibold bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80',
        sizeMap[size],
        className
      )}
    >
      {getInitials(name)}
    </div>
  );
}

export function AvatarGroup({
  items,
  max = 4,
  size = 'sm',
}: {
  items: Array<{ name: string; src?: string }>;
  max?: number;
  size?: AvatarProps['size'];
}) {
  const visible = items.slice(0, max);
  const overflow = items.length - visible.length;

  return (
    <div className="flex items-center -space-x-2">
      {visible.map((item, i) => (
        <Avatar
          key={`${item.name}-${i}`}
          src={item.src}
          name={item.name}
          size={size}
          className="ring-2 ring-white dark:ring-slate-900"
        />
      ))}
      {overflow > 0 && (
        <span
          className={cn(
            'flex items-center justify-center rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 font-mono font-semibold ring-2 ring-white dark:ring-slate-900 tabular-nums',
            sizeMap[size]
          )}
        >
          +{overflow}
        </span>
      )}
    </div>
  );
}
