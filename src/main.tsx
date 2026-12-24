import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Catch Google Maps Platform quota & auth failures before React mounts
declare global {
  interface Window {
    gm_authFailure?: () => void;
    __gmpConsolePatched?: boolean;
  }
}

const dispatchGmpQuotaExceeded = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

window.gm_authFailure = () => {
  dispatchGmpQuotaExceeded();
};

if (!window.__gmpConsolePatched) {
  window.__gmpConsolePatched = true;
  const originalConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      const text = args.map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : '')).join(' ');
      if (/OverQuotaMapError|QuotaExceededError|RESOURCE_EXHAUSTED/i.test(text)) {
        dispatchGmpQuotaExceeded();
      }
    } catch {
      // Ignore inspection errors
    }
    originalConsoleError(...args);
  };
}

createRoot(document.getElementById('root')!).render(<App />);
