import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { clearAllSessionData } from './api/client';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Errore imprevisto UI' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100dvh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            textAlign: 'center',
            gap: 14,
            color: '#fff6dc',
            background: '#09090d',
          }}
        >
          <h2 style={{ margin: 0, color: '#f5b932' }}>Ripristino Sessione GOLDSMP</h2>
          <p style={{ margin: 0, color: '#a1a1aa', maxWidth: 420, fontSize: 13.5 }}>
            {this.state.message}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              clearAllSessionData();
              window.location.replace('/');
            }}
          >
            Pulisci Sessione & Ricarica
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
