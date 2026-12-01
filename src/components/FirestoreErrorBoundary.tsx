import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Home, RefreshCw, ShieldAlert } from 'lucide-react';
import { reportClientError } from '../lib/monitoring';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class FirestoreErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let readable = 'We hit an unexpected issue displaying this page.';
    if (error.message) {
      try {
        const parsed = JSON.parse(error.message) as { error?: string };
        if (parsed && parsed.error) {
          readable = parsed.error;
        }
      } catch {
        readable = error.message;
      }
    }
    return { hasError: true, message: readable };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    reportClientError({
      errorType: 'REACT_ERROR_BOUNDARY',
      message: error.message || 'React render error',
      metadata: {
        componentStack: info.componentStack ? info.componentStack.slice(0, 300) : undefined,
      },
    });
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#04132F] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl sf-glass-glow p-8 text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-amber-400/50 bg-amber-500/15 text-amber-300">
              <ShieldAlert className="h-7 w-7" />
            </div>
            <h1 className="font-display text-2xl font-bold text-white">
              Something went wrong
            </h1>
            <p className="text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">
              {this.state.message}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="sf-cta-gradient inline-flex items-center gap-2 rounded-full px-6 py-3 text-xs font-semibold text-white"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Try Again</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  window.location.href = '/';
                }}
                className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-5 py-3 text-xs font-semibold text-white hover:border-cyan-400/40"
              >
                <Home className="h-4 w-4 text-cyan-300" />
                <span>Go Home</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
