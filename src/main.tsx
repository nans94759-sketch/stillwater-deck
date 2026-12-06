import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { tryAutoReloadOnceForChunkError } from './lib/lazyWithRetry';

// Auto-recover once when Vite detects an outdated dynamic chunk after a rebuild
window.addEventListener('vite:preloadError', (event) => {
  if (tryAutoReloadOnceForChunkError()) {
    event.preventDefault();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scope="app">
      <App />
    </ErrorBoundary>
  </StrictMode>
);
