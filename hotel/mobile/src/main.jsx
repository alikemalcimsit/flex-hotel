import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from '@panel/i18n/index.jsx';
import { queryClient } from '@panel/lib/queryClient.js';
import { startAppLock } from '@panel/store/appLock.js';
import { App } from './App.jsx';
import { startWorker } from './lib/appVersion.js';
import { startPath } from './lib/device.js';
import { listenForInstall } from './lib/install.js';
import { startSeenCache } from './lib/seenCache.js';
import './mobile.css';

if (window.location.pathname === '/mobil/index.html') window.history.replaceState(null, '', startPath(window.location.search));
startAppLock();
listenForInstall();
startWorker();

startSeenCache().finally(() =>
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter basename="/mobil">
          <I18nProvider>
            <App />
          </I18nProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  ),
);
