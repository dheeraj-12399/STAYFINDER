import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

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
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && parsed.error) {
        readable = `Data access interrupted (${parsed.operationType || 'operation'}): ${parsed.error}`;
      }
    } catch {
      // keep original message
    }
    return { hasError: true, message: readable };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('StayFinder ErrorBoundary caught:', error, info);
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
              StayFinder Connection Recovery
            </h1>
            <p className="text-xs sm:text-sm text-[#B9C9E5] leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="sf-cta-gradient inline-flex items-center gap-2 rounded-full px-6 py-3 text-xs font-semibold text-white"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Reload StayFinder</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
