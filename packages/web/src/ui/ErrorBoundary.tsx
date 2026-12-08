import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * Keeps one broken screen (or one part of it) from blanking the whole app.
 * `label` names what failed; the rest of the app (sidebar, other lists) keeps working.
 */
export class ErrorBoundary extends Component<{ label: string; compact?: boolean; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown, info: ErrorInfo) { console.error(`[${this.props.label}]`, error, info.componentStack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={this.props.compact ? 'crash compact' : 'crash'} role="alert">
        <p className="crash-title">{this.props.label}을 표시하지 못했습니다</p>
        <p className="crash-hint">잘못된 데이터가 한 건 섞여 있을 수 있습니다. 저장된 내용은 그대로 있고, 다른 목록은 계속 쓸 수 있습니다.</p>
        <button type="button" className="ghost-btn" onClick={() => this.setState({ failed: false })}>다시 시도</button>
      </div>
    );
  }
}
