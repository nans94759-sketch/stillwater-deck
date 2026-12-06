import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { isChunkLoadError, savePendingModuleForReload } from '../lib/lazyWithRetry';
import { Button, Card } from './ui';

interface ErrorBoundaryProps {
  children: ReactNode;
  scope?: 'app' | 'module';
  resetKey?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Preserve diagnostics in console for local debugging
    console.error(`[Stillwater ${this.props.scope ?? 'app'} ErrorBoundary]`, error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private handleReloadPage = () => {
    savePendingModuleForReload();
    window.location.reload();
  };

  private handleRetry = () => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    const scope = this.props.scope ?? 'app';
    const isChunk = isChunkLoadError(error);
    const title = isChunk
      ? '检测到止水台资源已更新或暂时中断'
      : scope === 'module'
        ? '当前版块渲染出现异常'
        : '止水台界面遇到异常';
    const desc = isChunk
      ? '后台刚刚完成了版本重新构建或短暂重启，导致旧页面引用的模块文件已过期。点击下方「刷新页面」即可加载最新版本，并自动回到当前版块。'
      : error.message || '发生了未预期的渲染错误，你可以尝试重新加载此版块或刷新页面。';

    const card = (
      <Card className="mx-auto max-w-lg p-6 text-center space-y-4">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-100/80 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">{title}</h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{desc}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {scope === 'module' && (
            <Button variant="secondary" size="sm" onClick={this.handleRetry}>
              <RotateCcw className="h-3.5 w-3.5" />
              重试加载此版块
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={this.handleReloadPage}>
            <RefreshCw className="h-3.5 w-3.5" />
            刷新页面
          </Button>
        </div>
      </Card>
    );

    if (scope === 'app') {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] p-6">
          {card}
        </div>
      );
    }

    return <div className="py-12">{card}</div>;
  }
}
