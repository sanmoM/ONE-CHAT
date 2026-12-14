import * as React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Checkbox({
  checked,
  onCheckedChange,
  label,
  id,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        'inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 select-none',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      )}
    >
      <button
        id={id}
        type="button"
        role="checkbox"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600',
          checked
            ? 'border-blue-600 bg-blue-600 text-white'
            : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
        )}
      >
        {checked && <Check className="h-3 w-3 stroke-[3]" />}
      </button>
      {label && <span>{label}</span>}
    </label>
  );
}

export function RadioGroup<T extends string>({
  value,
  onValueChange,
  options,
  name,
}: {
  value: T;
  onValueChange: (val: T) => void;
  options: Array<{ value: T; label: string; description?: string }>;
  name: string;
}) {
  return (
    <div role="radiogroup" className="space-y-2">
      {options.map((opt) => {
        const selected = value === opt.value;
        return (
          <label
            key={opt.value}
            className={cn(
              'flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors',
              selected
                ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40'
            )}
          >
            <input
              type="radio"
              name={name}
              value={opt.value}
              checked={selected}
              onChange={() => onValueChange(opt.value)}
              className="mt-0.5 h-4 w-4 accent-blue-600"
            />
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {opt.label}
              </p>
              {opt.description && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {opt.description}
                </p>
              )}
            </div>
          </label>
        );
      })}
    </div>
  );
}
