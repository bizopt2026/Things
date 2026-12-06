import type { Store } from '../store/store';
import { createSyncClient } from './client';
import { loadConn, saveConn } from './connection';
import { getSyncClient, setSyncClient } from '../ui/syncStatus';

/** (Re)start syncing with the saved connection, or stay local when there is none. */
export function startSync(store: Store) {
  getSyncClient()?.stop();
  const conn = loadConn();
  if (!conn) { setSyncClient(null); return; }
  const client = createSyncClient(store, conn, fetch, () => { saveConn(null); setSyncClient(null); });
  setSyncClient(client);
  client.start();
}
