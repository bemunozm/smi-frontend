import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Clock, RefreshCw, WifiOff } from 'lucide-react';

import type { SyncState } from './replay';
import { plural } from '../lib/format';

export type SyncStatusTono = 'danger' | 'warning' | 'success' | 'neutral';

export interface SyncStatusPresentation {
  tono: SyncStatusTono;
  icono: ReactNode;
  texto: ReactNode;
}

/**
 * Deriva tono/ícono/texto de la barra de `components/terreno/SyncStatus.tsx`
 * a partir del estado de sync — función PURA (sin hooks, sin efectos) para
 * poder testear las prioridades directamente, sin renderizar el
 * componente completo. La prioridad del `if/else` es la regla de negocio:
 * sesión expirada > snapshot sin señal > requiere atención > sincronizando >
 * pendientes > sin señal (nada pendiente todavía) > sincronizado > inicial.
 *
 * "Sin señal · sesión guardada" (arranque en frío con la sesión del snapshot)
 * no esconde la cola: sigue contando lo que espera y lo que requiere atención,
 * porque es justo cuando una tablet reiniciada en faena necesita saberlo.
 */
/** Desde cuánto un registro sin enviar deja de ser «normal» y la barra insiste. */
export const PENDIENTE_ATRASADO_MS = 30 * 60 * 1000;

/** `45 min` / `3 h` / `2 días`. */
function hace(ms: number): string {
  const min = Math.max(1, Math.floor(ms / 60_000));
  if (min < 60) return `${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 48) return `${horas} h`;
  return `${Math.floor(horas / 24)} días`;
}

export function syncStatusPresentation(
  sync: SyncState,
  isOfflineSnapshot: boolean,
  enLinea: boolean,
  ahora: number = Date.now(),
): SyncStatusPresentation {
  if (sync.authRequired) {
    return {
      tono: 'danger',
      icono: <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0" />,
      texto: (
        <>
          <b>Tu sesión expiró.</b> Iniciá sesión para sincronizar.
        </>
      ),
    };
  }

  if (isOfflineSnapshot) {
    return {
      tono: sync.attentionCount > 0 ? 'danger' : 'warning',
      icono: <WifiOff className="mt-0.5 h-[18px] w-[18px] shrink-0" />,
      texto: (
        <>
          <b>Sin señal</b> · sesión guardada.
          {sync.pendingCount > 0 && <> {plural(sync.pendingCount, 'registro', 'registros')} por sincronizar.</>}
          {sync.attentionCount > 0 && (
            <>
              {' '}
              {plural(sync.attentionCount, 'registro', 'registros')}{' '}
              {sync.attentionCount === 1 ? 'requiere' : 'requieren'} atención.
            </>
          )}
        </>
      ),
    };
  }

  if (sync.attentionCount > 0) {
    return {
      tono: 'danger',
      icono: <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0" />,
      texto: (
        <>
          <b>{plural(sync.attentionCount, 'registro', 'registros')}</b>{' '}
          {sync.attentionCount === 1 ? 'requiere' : 'requieren'} atención.
          {sync.pendingCount > 0 && <> {sync.pendingCount} por sincronizar.</>}
        </>
      ),
    };
  }

  if (sync.syncing) {
    return {
      tono: 'neutral',
      icono: <RefreshCw className="mt-0.5 h-[18px] w-[18px] shrink-0 animate-spin" />,
      texto: 'Sincronizando…',
    };
  }

  const atraso = sync.oldestPendingAt != null ? ahora - sync.oldestPendingAt : 0;
  if (sync.pendingCount > 0 && atraso >= PENDIENTE_ATRASADO_MS) {
    // Lleva rato en el teléfono: casi siempre es que la app no estuvo abierta
    // con internet (el envío solo corre con la app en pantalla). Mientras no
    // llegue, para el servidor el equipo sigue abierto y el turno siguiente no
    // lo puede usar (SEM 03/06, 14-12-2026).
    return {
      tono: 'danger',
      icono: <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0" />,
      texto: (
        <>
          <b>
            {plural(sync.pendingCount, 'registro', 'registros')} sin enviar hace {hace(atraso)}.
          </b>{' '}
          {enLinea
            ? 'Deja la app abierta en esta pantalla hasta que diga «Todo sincronizado».'
            : 'Se envían solos con la app abierta y con internet: búscala antes de guardar el teléfono.'}{' '}
          Mientras no lleguen, el siguiente turno no ve tus cierres.
        </>
      ),
    };
  }

  if (sync.pendingCount > 0) {
    return {
      tono: 'warning',
      icono: <Clock className="mt-0.5 h-[18px] w-[18px] shrink-0" />,
      texto: (
        <>
          <b>{plural(sync.pendingCount, 'registro', 'registros')}</b> por sincronizar.
        </>
      ),
    };
  }

  if (!enLinea) {
    return {
      tono: 'warning',
      icono: <WifiOff className="mt-0.5 h-[18px] w-[18px] shrink-0" />,
      texto: 'Sin señal. Lo que registres queda guardado en el equipo y se envía solo al volver la conexión.',
    };
  }

  if (sync.lastSyncAt != null) {
    return {
      tono: 'success',
      icono: <CheckCircle2 className="mt-0.5 h-[18px] w-[18px] shrink-0" />,
      texto: (
        <>
          Todo sincronizado ·{' '}
          <span className="tabular">
            {new Date(sync.lastSyncAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </>
      ),
    };
  }

  return {
    tono: 'neutral',
    icono: <Clock className="mt-0.5 h-[18px] w-[18px] shrink-0" />,
    texto: 'Preparado para registrar sin señal.',
  };
}
