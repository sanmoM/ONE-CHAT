import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { env } from '@/lib/env';
import { Button } from '@/components/ui/button';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: env.IS_PROD
        ? 'An unexpected error occurred while loading the application.'
        : error?.message || 'Unexpected runtime error.',
    };
  }

  componentDidCatch(error: Error): void {
    if (!env.IS_PROD) {
      console.error(`[${env.APP_NAME}] Uncaught UI error:`, error);
    }
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-5 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400 border border-red-200/70 dark:border-red-900/60">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Something went wrong
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {this.state.message}
            </p>
          </div>
          <div className="pt-1 flex justify-center">
            <Button type="button" onClick={this.handleReload} className="whitespace-nowrap shrink-0">
              <RotateCw className="h-4 w-4" />
              Reload Application
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
