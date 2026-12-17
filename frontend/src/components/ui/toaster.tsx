import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { cn } from '@/lib/utils';
import { Avatar } from '@/components/ui/avatar';

export function Toaster() {
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const setSelectedConversationId = useAppStore((s) => s.setSelectedConversationId);
  const setActiveSection = useAppStore((s) => s.setActiveSection);

  if (!toasts.length) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          onClick={() => {
            if (toast.conversationId) {
              setSelectedConversationId(toast.conversationId);
              setActiveSection('inbox');
              dismissToast(toast.id);
            }
          }}
          className={cn(
            'pointer-events-auto flex items-start gap-3 rounded-xl border bg-white p-3.5 shadow-lg dark:bg-slate-900 transition-all',
            toast.conversationId && 'cursor-pointer hover:border-blue-400 dark:hover:border-blue-600',
            toast.variant === 'error'
              ? 'border-red-200 dark:border-red-900/60'
              : toast.variant === 'success'
              ? 'border-emerald-200 dark:border-emerald-900/60'
              : 'border-slate-200 dark:border-slate-800'
          )}
        >
          {toast.avatarUrl ? (
            <Avatar src={toast.avatarUrl} name={toast.title} size="xs" status="online" className="mt-0.5" />
          ) : toast.variant === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : toast.variant === 'error' ? (
            <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          ) : (
            <Info className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {toast.title}
            </p>
            {toast.description && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                {toast.description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              dismissToast(toast.id);
            }}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
