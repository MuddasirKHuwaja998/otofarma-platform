import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';
import i18n from '../lib/i18n';
import { isStaleChunkError, reloadOnce } from '../lib/reload';

/**
 * Catches a crash in a page, so the person sees a short message with "Reload" instead of a blank screen. A page left
 * open across a new version is reloaded by itself.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string; full?: boolean }, { error: Error | null; reloading: boolean }> {
  override state = { error: null as Error | null, reloading: false };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    if (isStaleChunkError(error) && reloadOnce()) {
      this.setState({ reloading: true });
      return;
    }
    console.error('Page error', error, info.componentStack);
  }

  override componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null, reloading: false });
  }

  override render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;
    const t = (k: string) => i18n.t(k);
    return (
      <div className={this.props.full ? 'grid min-h-dvh place-items-center p-6' : 'grid place-items-center py-16'} role="alert">
        <div className="card grid max-w-md gap-3 p-6 text-center">
          <AlertTriangle className="mx-auto size-9 text-warning" />
          <h2 className="text-[18px] font-semibold">{reloading ? t('crash.updating') : t('crash.title')}</h2>
          <p className="text-[14px] text-muted">{reloading ? t('crash.updatingBody') : t('crash.body')}</p>
          {!reloading && (
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => window.location.reload()} className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-accent px-4 text-sm font-medium text-accent-fg">
                <RotateCcw className="size-4" />
                {t('crash.reload')}
              </button>
              <a href="/" className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-line px-4 text-sm font-medium">
                <Home className="size-4" />
                {t('crash.home')}
              </a>
            </div>
          )}
        </div>
      </div>
    );
  }
}
