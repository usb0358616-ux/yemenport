import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initSovereignStorage } from './lib/sovereignStorageBackend';
import { ensureInitialCleanSlateReset } from './lib/storage';

initSovereignStorage().finally(() => {
  ensureInitialCleanSlateReset();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
