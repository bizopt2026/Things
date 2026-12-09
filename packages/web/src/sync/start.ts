import type { Store } from '../store/store';
import { createSyncClient } from './client';
import { loadConn, saveConn } from './connection';
import { desktopInvoke } from './desktopOutlook';
import { isQuickWindow, reportPlatform, startDesktopAlerts } from './desktopAlerts';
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
  // The quick entry window has no `notify` permission; the main window shows the alerts.
  if (invoke) { if (!isQuickWindow(location.href)) stopAlerts = startDesktopAlerts(store, conn, invoke); }
  else void reportPlatform(conn);
}
