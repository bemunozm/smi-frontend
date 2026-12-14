/** Candado (`navigator.locks`) del envío de la cola: lo toman el motor de la
 * página (`offline/replay.ts`) y el Service Worker (`sw/background-sync.ts`),
 * así nunca mandan la cola los dos a la vez. */
export const REPLAY_LOCK_NAME = 'smi-outbox-replay';

/** Tag del Background Sync (Chrome/Android): el navegador despierta al Service
 * Worker con este tag cuando vuelve la conexión, aunque la app esté cerrada. */
export const BACKGROUND_SYNC_TAG = 'smi-outbox';

/** Mensaje del Service Worker a las pestañas abiertas cuando envió algo de la
 * cola: que refresquen lo que mostraban. */
export const BACKGROUND_SYNC_DONE_MESSAGE = 'smi-outbox-background-synced';
