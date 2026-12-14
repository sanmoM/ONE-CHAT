import { Calendar } from 'lucide-react';
import { cn } from '@/lib/utils';

export function DatePicker({
  value,
  onChange,
  label,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  label?: string;
  className?: string;
}) {
  return (
    <div className={cn('inline-flex items-center gap-2', className)}>
      {label && (
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {label}
        </span>
      )}
      <div className="relative flex items-center">
        <Calendar className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
        <input
          type="date"
          aria-label={label || 'Select date'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs font-mono text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
        />
      </div>
    </div>
  );
}
