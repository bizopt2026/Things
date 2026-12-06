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
import { createSyncClient } from './sync/client';
import { loadConn, saveConn } from './sync/connection';
import { setSyncClient } from './ui/syncStatus';
import './ui/tokens.css';

export function startSync(store: Store) {
  const conn = loadConn();
  if (!conn) { setSyncClient(null); return; }
  const client = createSyncClient(store, conn, fetch, () => saveConn(null));
  setSyncClient(client);
  client.start();
}

const store = await Store.open(idbPersist());
(window as unknown as { __todo: unknown }).__todo = { store, actions, resetAll: async () => { store.reset(emptyReplica(), 0); await store.flush(); } };
window.addEventListener('pagehide', () => void store.flush());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void store.flush(); });
startSync(store);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreContext.Provider value={store}>
      <RouterProvider><UiProvider><QuickProvider><CalendarProvider><App /></CalendarProvider></QuickProvider></UiProvider></RouterProvider>
    </StoreContext.Provider>
  </StrictMode>,
);
