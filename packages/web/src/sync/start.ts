import type { Store } from '../store/store';
import { createSyncClient } from './client';
import { loadConn, saveConn } from './connection';
import { desktopInvoke } from './desktopOutlook';
import { reportPlatform, startDesktopAlerts } from './desktopAlerts';
import { getSyncClient, setSyncClient } from '../ui/syncStatus';

let stopAlerts: () => void = () => {};

/** (Re)start syncing with the saved connection, or stay local when there is none. */
export function startSync(store: Store) {
  getSyncClient()?.stop();
  stopAlerts(); stopAlerts = () => {};
  const conn = loadConn();
  if (!conn) { setSyncClient(null); return; }
  const client = createSyncClient(store, conn, fetch, () => { saveConn(null); setSyncClient(null); });
  setSyncClient(client);
  client.start();
  const invoke = desktopInvoke();
  if (invoke) stopAlerts = startDesktopAlerts(store, conn, invoke);
  else void reportPlatform(conn);
}
