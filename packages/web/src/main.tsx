// Base styles first: the font, tokens and resets must load before any component stylesheet,
// or the resets win ties with component rules (focus rings on in-place fields, radii on focus).
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './ui/tokens.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { emptyReplica } from '@todo/core';
import { Store, idbPersist } from './store/store';
import * as actions from './store/actions';
import { StoreContext } from './store/useStore';
import { RouterProvider } from './ui/Router';
import { UiProvider } from './ui/uiState';
import { App } from './ui/App';
import { QuickProvider } from './ui/quick/QuickEntry';
import { CalendarProvider } from './ui/today/EventEditor';
import { startSync } from './sync/start';
import { startDesktopOutlook } from './sync/desktopOutlook';
import { startSolboxPush } from './sync/solboxPush';
import { startShellUpdateWatch } from './sync/appUpdate';
import { isQuickWindow } from './sync/desktopAlerts';
import { registerSW } from 'virtual:pwa-register';
import { watchForUpdates } from './swUpdate';

const store = await Store.open(idbPersist());
(window as unknown as { __todo: unknown }).__todo = { store, actions, resetAll: async () => { store.reset(emptyReplica(), 0); await store.flush(); } };
window.addEventListener('pagehide', () => void store.flush());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void store.flush(); });
startSync(store);
startDesktopOutlook(store);
startSolboxPush(store);
if (!isQuickWindow(location.href)) startShellUpdateWatch();
if (import.meta.env.PROD && 'serviceWorker' in navigator) registerSW({ immediate: true, onRegisteredSW: (_url, reg) => { if (reg) watchForUpdates(reg); } });
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreContext.Provider value={store}>
      <RouterProvider><UiProvider><QuickProvider><CalendarProvider><App /></CalendarProvider></QuickProvider></UiProvider></RouterProvider>
    </StoreContext.Provider>
  </StrictMode>,
);
