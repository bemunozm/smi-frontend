import { BACKGROUND_SYNC_TAG } from './sync-constants';

interface SyncManagerLike {
  register(tag: string): Promise<void>;
}

/**
 * Pide al navegador que despierte al Service Worker cuando haya conexión para
 * mandar la cola (`sw/background-sync.ts`), aunque la app se cierre antes.
 * Solo Chrome/Android tienen Background Sync; en el resto (iPhone incluido) no
 * hace nada y la cola sale como siempre, con la app abierta. Registrar el
 * mismo tag varias veces es idempotente. Nunca lanza.
 */
export async function pedirEnvioEnSegundoPlano(): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const registro = await navigator.serviceWorker.getRegistration();
    const sync = (registro as (ServiceWorkerRegistration & { sync?: SyncManagerLike }) | undefined)?.sync;
    if (!sync) return;
    await sync.register(BACKGROUND_SYNC_TAG);
  } catch {
    // Sin permiso de sincronización en segundo plano o navegador sin soporte.
  }
}
