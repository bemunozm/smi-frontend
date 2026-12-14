import {
  bySeq,
  db,
  pendingStatusFor,
  type CloseCardOp,
  type OpenCardOp,
  type OutboxLastError,
  type OutboxOp,
  type RegisterClosedCardOp,
  type SendExitReportOp,
} from '../offline/db';
import { siguienteOperacion } from '../offline/queue-order';
import { DomainError, extractBackendCode, extractBackendMessage } from '../lib/api-error';
import { mensajeErrorOperacion } from '../lib/error-messages';

/**
 * Envío de la cola offline DESDE EL SERVICE WORKER (Background Sync, solo
 * Chrome/Android): cuando vuelve la conexión el navegador despierta al SW
 * aunque la app esté cerrada, y este manda lo que más daño hace si se queda en
 * el teléfono — aperturas y cierres de tarjeta (con su foto), turnos pasados y
 * reportes de salida —. Mientras un cierre no llega, para el servidor el
 * equipo sigue abierto y el turno siguiente no lo puede usar (SEM 03/06,
 * 14-12-2026). Hallazgos, Reports y ediciones siguen saliendo con la app
 * abierta (`offline/replay.ts`): quedan retenidos acá, y lo que depende de
 * ellos también.
 *
 * Mismas reglas que el motor de la página: mismo orden y retenciones
 * (`siguienteOperacion`), mismas claves de idempotencia (el servidor ignora
 * un reenvío), mismo criterio de error — lo de negocio queda en
 * `needs_attention` con el mensaje que la app mostraría; lo transitorio queda
 * pendiente y el navegador vuelve a despertar al SW más tarde.
 *
 * Sin React, sin axios ni el estado del motor de la página: solo `fetch`, la
 * misma base local (Dexie) y la cookie de sesión.
 */

const JSON_TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 90_000;
/** Mismo tope que `offline/replay.ts#MAX_SERVER_ERROR_ATTEMPTS`. */
const MAX_SERVER_ERROR_ATTEMPTS = 5;
const COUNTED_SERVER_STATUSES: ReadonlySet<number> = new Set([500, 501]);
const RETRYABLE_CLIENT_STATUSES: ReadonlySet<number> = new Set([408, 425, 429]);

type OpEnviable = OpenCardOp | CloseCardOp | RegisterClosedCardOp | SendExitReportOp;

function esEnviable(op: OutboxOp): op is OpEnviable {
  return (
    op.type === 'openCard' ||
    op.type === 'closeCard' ||
    op.type === 'registerClosedCard' ||
    op.type === 'sendExitReport'
  );
}

export interface ResultadoSegundoPlano {
  /** Operaciones que el servidor aplicó. */
  enviadas: number;
  /** Quedaron pendientes por algo transitorio (sin red, 5xx, timeout): el
   * llamador hace fallar el evento `sync` para que el navegador lo repita. */
  reintentar: boolean;
}

/** Sin red o sin respuesta: `fetch` lanza `TypeError`; el timeout, `AbortError`/`TimeoutError`. */
class SinRespuesta extends Error {}

async function pedir(apiUrl: string, path: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${apiUrl}${path}`, {
      ...init,
      credentials: 'include',
      headers: { ...(init.headers as Record<string, string>), 'X-Client-Time': new Date().toISOString() },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new SinRespuesta(error instanceof Error ? error.message : 'sin respuesta');
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    throw new DomainError(extractBackendMessage(body) ?? 'El servidor rechazó el registro.', {
      code: extractBackendCode(body),
      status: res.status,
    });
  }
  return body;
}

function postJson(apiUrl: string, path: string, body: unknown): Promise<unknown> {
  return pedir(
    apiUrl,
    path,
    { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } },
    JSON_TIMEOUT_MS,
  );
}

/** El usuario de la cookie de sesión, `null` sin sesión válida (no se manda
 * nada: la cola espera a que vuelva a iniciar sesión en la app). */
async function usuarioDeLaSesion(apiUrl: string): Promise<string | null> {
  const body = await pedir(apiUrl, '/api/auth/get-session', { method: 'GET' }, JSON_TIMEOUT_MS).catch(
    (error: unknown) => {
      if (error instanceof DomainError) return null;
      throw error;
    },
  );
  if (typeof body !== 'object' || body === null) return null;
  const user = (body as { user?: { id?: unknown } }).user;
  return typeof user?.id === 'string' ? user.id : null;
}

/** Sube la foto guardada y deja la `tmpKey` en la operación (como `uploadOpPhoto`). */
async function subirFoto<T extends CloseCardOp | RegisterClosedCardOp>(apiUrl: string, op: T, photoId: string): Promise<T> {
  const fila = await db.blobs.get(photoId);
  if (!fila) {
    throw new DomainError('Falta la foto guardada de este registro: hay que volver a tomarla.', {
      code: 'PHOTO_MISSING',
    });
  }
  const form = new FormData();
  form.append('file', new File([fila.data], fila.name, { type: fila.mime }));
  const body = await pedir(apiUrl, '/api/files', { method: 'POST', body: form }, UPLOAD_TIMEOUT_MS);
  const key = (body as { data?: { key?: unknown } } | null)?.data?.key;
  if (typeof key !== 'string') throw new SinRespuesta('respuesta de subida sin key');
  const conKey = { ...op, tmpKey: key, updatedAt: Date.now() };
  await db.outbox.put(conKey);
  return conKey;
}

async function mandar(apiUrl: string, op: OpEnviable): Promise<void> {
  if (op.type === 'openCard') {
    await postJson(apiUrl, '/api/shift-cards', op.payload);
    return;
  }
  if (op.type === 'sendExitReport') {
    await postJson(apiUrl, '/api/shift-reports', op.payload);
    return;
  }
  let actual: CloseCardOp | RegisterClosedCardOp = op;
  if (actual.photoId && !actual.tmpKey) actual = await subirFoto(apiUrl, actual, actual.photoId);
  const tmpPhotoKey = actual.tmpKey;
  try {
    if (actual.type === 'closeCard') {
      await postJson(apiUrl, `/api/shift-cards/${encodeURIComponent(actual.payload.cardId)}/close`, {
        ...actual.payload.input,
        ...(tmpPhotoKey ? { tmpPhotoKey } : {}),
      });
    } else {
      await postJson(apiUrl, '/api/shift-cards/closed', { ...actual.payload, tmpPhotoKey });
    }
  } catch (error) {
    // La key temporal venció antes de reclamarla: se borra para resubir la
    // foto en el próximo intento (de acá o de la app).
    if (error instanceof DomainError && error.code === 'TMP_KEY_EXPIRED') {
      await db.outbox.put({ ...actual, tmpKey: undefined, updatedAt: Date.now() });
      throw new SinRespuesta('tmp key vencida');
    }
    throw error;
  }
  if (actual.photoId) await db.blobs.delete(actual.photoId);
}

/** Toma la operación dentro de una transacción (como `claimOp` de la página). */
async function tomar(id: string, userId: string): Promise<OpEnviable | undefined> {
  return db.transaction('rw', db.outbox, async () => {
    const fresca = await db.outbox.get(id);
    if (!fresca || fresca.userId !== userId || !esEnviable(fresca)) return undefined;
    if (fresca.status === 'needs_attention' || fresca.status === 'syncing') return undefined;
    const tomada = { ...fresca, status: 'syncing' as const, dispatched: true as const, updatedAt: Date.now() };
    await db.outbox.put(tomada);
    return tomada;
  });
}

type Desenlace = 'enviada' | 'rechazada' | 'transitorio' | 'sin-red' | 'sin-sesion';

async function registrarError(op: OpEnviable, error: unknown): Promise<Desenlace> {
  // Releer: la subida de la foto pudo dejar la `tmpKey` en la base.
  const base = ((await db.outbox.get(op.id)) as OpEnviable | undefined) ?? op;
  if (error instanceof SinRespuesta || !(error instanceof DomainError)) {
    await db.outbox.put({
      ...base,
      status: pendingStatusFor(base),
      attempts: base.attempts + 1,
      lastError: { message: 'Sin señal: se reintentará automáticamente.' },
      updatedAt: Date.now(),
    });
    return 'sin-red';
  }
  const status = error.status;
  if (status === 401) {
    await db.outbox.put({ ...base, status: pendingStatusFor(base), updatedAt: Date.now() });
    return 'sin-sesion';
  }
  const contado = status != null && COUNTED_SERVER_STATUSES.has(status);
  const serverErrors = (base.serverErrors ?? 0) + (contado ? 1 : 0);
  const transitorio =
    status != null &&
    error.code !== 'PHOTO_MISSING' &&
    ((status >= 500 && (!contado || serverErrors < MAX_SERVER_ERROR_ATTEMPTS)) || RETRYABLE_CLIENT_STATUSES.has(status));
  if (transitorio) {
    await db.outbox.put({
      ...base,
      status: pendingStatusFor(base),
      attempts: base.attempts + 1,
      ...(contado ? { serverErrors } : {}),
      lastError: { code: error.code, status, message: 'El servidor no respondió bien: se reintentará automáticamente.' },
      updatedAt: Date.now(),
    });
    return 'transitorio';
  }
  const lastError: OutboxLastError = {
    code: error.code,
    status,
    message: contado
      ? 'El servidor falló varias veces seguidas con este registro. Reintentá más tarde o descartalo.'
      : mensajeErrorOperacion(error),
  };
  await db.outbox.put({ ...base, status: 'needs_attention', lastError, ...(contado ? { serverErrors } : {}), updatedAt: Date.now() });
  return 'rechazada';
}

async function procesar(apiUrl: string, userId: string, candidata: OpEnviable): Promise<Desenlace | 'omitida'> {
  const op = await tomar(candidata.id, userId);
  if (!op) return 'omitida';
  try {
    await mandar(apiUrl, op);
    await db.outbox.delete(op.id);
    return 'enviada';
  } catch (error) {
    return registrarError(op, error);
  }
}

/**
 * Manda, en orden, las operaciones enviables del usuario de la sesión. Quien
 * llama ya tiene el candado de la cola (`REPLAY_LOCK_NAME`).
 */
export async function enviarColaEnSegundoPlano(apiUrl: string): Promise<ResultadoSegundoPlano> {
  const userId = await usuarioDeLaSesion(apiUrl);
  if (!userId) return { enviadas: 0, reintentar: false };

  const delUsuario = () => db.outbox.where('[userId+seq]').between([userId, -Infinity], [userId, Infinity]).toArray();

  // Con el candado tomado, un `syncing` de este usuario es basura de un envío
  // que se cortó (app o SW matados a mitad): vuelve a pendiente.
  const colgadas = (await delUsuario()).filter((op) => op.status === 'syncing');
  await Promise.all(colgadas.map((op) => db.outbox.put({ ...op, status: pendingStatusFor(op), updatedAt: Date.now() })));

  const retenidas = new Set<string>();
  let enviadas = 0;
  let reintentar = false;
  for (;;) {
    const op = siguienteOperacion((await delUsuario()).sort(bySeq), retenidas);
    if (!op) break;
    if (!esEnviable(op)) {
      // La manda la app al abrirse; lo que dependa de ella espera con ella.
      retenidas.add(op.id);
      continue;
    }
    const desenlace = await procesar(apiUrl, userId, op);
    if (desenlace === 'enviada') enviadas += 1;
    else if (desenlace === 'transitorio' || desenlace === 'omitida') {
      retenidas.add(op.id);
      if (desenlace === 'transitorio') reintentar = true;
    } else if (desenlace === 'sin-red') {
      reintentar = true;
      break;
    } else if (desenlace === 'sin-sesion') break;
  }
  return { enviadas, reintentar };
}
