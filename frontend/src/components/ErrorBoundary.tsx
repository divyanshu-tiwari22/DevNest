import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('DevNest UI ErrorBoundary caught error:', error, info.componentStack);
  }

  private handleRecover = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (window.location.hash === '#app') {
      window.location.hash = '#landing';
    }
    window.location.reload();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#0d1117',
            color: '#e6edf3',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            padding: '24px',
          }}
        >
          <div
            style={{
              maxWidth: '480px',
              width: '100%',
              background: '#161b22',
              border: '1px solid #30363d',
              borderRadius: '10px',
              padding: '24px',
            }}
          >
            <h2 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 600 }}>
              Unable to render view
            </h2>
            <p style={{ margin: '0 0 16px', fontSize: '14px', color: '#8b949e', lineHeight: 1.5 }}>
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={this.handleRecover}
              style={{
                background: '#238636',
                color: '#ffffff',
                border: '1px solid rgba(240, 246, 252, 0.1)',
                borderRadius: '6px',
                padding: '8px 16px',
                fontSize: '14px',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Reload DevNest
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
