/** React ErrorBoundary so a GPU/WebGL or render error never white-screens the app. */
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode | ((reset: () => void) => ReactNode);
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[TEDU Guide] UI error caught by ErrorBoundary', error, info);
  }

  reset = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    if (typeof this.props.fallback === 'function') return this.props.fallback(this.reset);
    if (this.props.fallback) return this.props.fallback;
    return (
      <div role="alert" className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 bg-bg p-6 text-center text-text">
        <p className="text-lg font-bold">Something went wrong</p>
        <p className="text-sm text-text2">Please try again or return to the home screen.</p>
        <button
          type="button"
          onClick={() => {
            this.reset();
            window.location.href = '/';
          }}
          className="min-h-touch rounded-xl bg-redStrong px-5 text-sm font-semibold text-white"
        >
          Reload
        </button>
      </div>
    );
  }
}
