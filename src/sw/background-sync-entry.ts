import { purgeApiCacheFor } from '../offline/api-cache';
import { BACKGROUND_SYNC_DONE_MESSAGE, BACKGROUND_SYNC_TAG, REPLAY_LOCK_NAME } from '../offline/sync-constants';
import { enviarColaEnSegundoPlano } from './background-sync';

/**
 * Punto de entrada del Background Sync dentro del Service Worker. Se compila
 * aparte (`vite.config.ts`, plugin `smiBackgroundSyncWorker`) a
 * `bg-sync-sw.js`, que el SW de Workbox carga con `importScripts`, igual que
 * `public/push-sw.js`.
 *
 * Tipos mínimos a mano en vez de `lib: webworker`: este archivo vive en el
 * proyecto de la app (lib DOM) y las dos libs juntas chocan.
 */

interface SyncEventLike extends Event {
  readonly tag: string;
  waitUntil(promesa: Promise<unknown>): void;
}

interface WindowClientLike {
  postMessage(mensaje: unknown): void;
}

interface ServiceWorkerScopeLike {
  addEventListener(tipo: 'sync', listener: (evento: SyncEventLike) => void): void;
  clients: { matchAll(opciones: { type: 'window'; includeUncontrolled: boolean }): Promise<WindowClientLike[]> };
  registration: { showNotification(titulo: string, opciones: NotificationOptions): Promise<void> };
}

const sw = self as unknown as ServiceWorkerScopeLike;
const API_URL: string = import.meta.env.VITE_API_URL ?? '';

/** Refresca lo que la app muestre (o lo que vea al abrirse) y, si no hay
 * ninguna ventana abierta, avisa que los registros llegaron. */
async function avisarEnvio(enviadas: number): Promise<void> {
  await purgeApiCacheFor(['shiftCardsMine', 'shiftCards', 'equipment']);
  const ventanas = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (ventanas.length > 0) {
    for (const ventana of ventanas) ventana.postMessage({ type: BACKGROUND_SYNC_DONE_MESSAGE, enviadas });
    return;
  }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  await sw.registration.showNotification('SMI', {
    body:
      enviadas === 1
        ? 'Se envió 1 registro que estaba guardado en el teléfono.'
        : `Se enviaron ${enviadas} registros que estaban guardados en el teléfono.`,
    icon: '/pwa-192x192.png',
    badge: '/pwa-64x64.png',
    tag: 'smi-outbox-synced',
  });
}

async function correr(): Promise<void> {
  const resultado = await enviarColaEnSegundoPlano(API_URL);
  if (resultado.enviadas > 0) await avisarEnvio(resultado.enviadas).catch(() => undefined);
  // Rechazar el `waitUntil` le pide al navegador que vuelva a despertar al SW
  // más tarde (con espera creciente): quedó algo por algo transitorio.
  if (resultado.reintentar) throw new Error('Quedan registros pendientes por la conexión.');
}

async function alDespertar(): Promise<void> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks?.request) {
    await correr();
    return;
  }
  // Si lo tiene la app abierta, ella ya está mandando la cola: no se repite.
  await locks.request(REPLAY_LOCK_NAME, { ifAvailable: true }, async (lock) => {
    if (lock) await correr();
  });
}

sw.addEventListener('sync', (evento) => {
  if (evento.tag !== BACKGROUND_SYNC_TAG) return;
  evento.waitUntil(alDespertar());
});
