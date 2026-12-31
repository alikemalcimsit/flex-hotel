import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App.jsx';
import { I18nProvider } from './i18n/index.jsx';
import { queryClient } from './lib/queryClient.js';
import { startAppLock } from './store/appLock.js';
import { usePlatformAuthStore } from './store/platformAuth.js';
import './index.css';

// Platform oturumu (modül 72) da aynı kuralla: çıkış ya da başka kullanıcı girişi önbelleği boşaltır.
let platformCachedFor = usePlatformAuthStore.getState().user?.email ?? '';
usePlatformAuthStore.subscribe((state) => {
  const actor = state.user?.email ?? '';
  if (actor === platformCachedFor) return;
  platformCachedFor = actor;
  queryClient.clear();
});

startAppLock();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {/* Dil (modül 60): kullanıcının tercihi; değişince App yeniden kurulur, sorgu önbelleği kalır. */}
        <I18nProvider>
          <App />
        </I18nProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
