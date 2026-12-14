import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { db, hallazgoEntity, shiftCardEntity, type OutboxOp } from '../offline/db';
import { enviarColaEnSegundoPlano } from './background-sync';

const API = 'https://smi.test';

interface Llamada {
  url: string;
  method: string;
  body: unknown;
}

let llamadas: Llamada[] = [];
/** Respuesta por ruta (`POST /api/shift-cards/c1/close`); sin entrada → 200. */
let respuestas: Record<string, { status: number; body?: unknown } | 'sin-red'> = {};

function base(over: Partial<OutboxOp>): OutboxOp {
  return {
    id: 'op',
    v: 1,
    userId: 'u1',
    status: 'pending',
    attempts: 0,
    seq: 1,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  } as OutboxOp;
}

const cierre = (over: Partial<OutboxOp> = {}) =>
  base({
    id: 'cc1',
    type: 'closeCard',
    seq: 2,
    entityKey: shiftCardEntity('c1'),
    dependsOn: ['c1'],
    payload: {
      cardId: 'c1',
      input: { closeClientId: 'cc1', valorFinal: 1852.3, fuelLiters: 175, capturedAt: '2026-12-14T11:00:00.000Z' },
    },
    photoId: 'cc1',
    status: 'pending_upload',
    ...over,
  } as Partial<OutboxOp>);

beforeEach(async () => {
  llamadas = [];
  respuestas = {};
  await db.outbox.clear();
  await db.blobs.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const method = init.method ?? 'GET';
      const path = url.replace(API, '');
      const body = typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : init.body;
      llamadas.push({ url: path, method, body });
      if (path === '/api/auth/get-session') {
        return new Response(JSON.stringify({ user: { id: 'u1' } }), { status: 200 });
      }
      const r = respuestas[`${method} ${path}`];
      if (r === 'sin-red') throw new TypeError('Failed to fetch');
      if (path === '/api/files' && !r) {
        return new Response(JSON.stringify({ data: { key: 'tmp/u1/foto.jpg' } }), { status: 201 });
      }
      return new Response(JSON.stringify(r?.body ?? { data: {}, message: 'ok' }), { status: r?.status ?? 200 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('enviarColaEnSegundoPlano', () => {
  it('sube la foto, cierra la tarjeta con la key y limpia la cola', async () => {
    await db.blobs.put({ id: 'cc1', data: new ArrayBuffer(8), mime: 'image/jpeg', name: 'f.jpg', createdAt: 1 });
    await db.outbox.put(cierre());

    await expect(enviarColaEnSegundoPlano(API)).resolves.toEqual({ enviadas: 1, reintentar: false });

    expect(llamadas.map((l) => `${l.method} ${l.url}`)).toEqual([
      'GET /api/auth/get-session',
      'POST /api/files',
      'POST /api/shift-cards/c1/close',
    ]);
    expect(llamadas[2]!.body).toMatchObject({ closeClientId: 'cc1', valorFinal: 1852.3, tmpPhotoKey: 'tmp/u1/foto.jpg' });
    expect(await db.outbox.count()).toBe(0);
    expect(await db.blobs.count()).toBe(0);
  });

  it('manda en orden FIFO la apertura y después su cierre', async () => {
    await db.outbox.bulkPut([
      cierre({ photoId: undefined, status: 'pending' }),
      base({
        id: 'c1',
        type: 'openCard',
        seq: 1,
        entityKey: shiftCardEntity('c1'),
        payload: { id: 'c1', equipoId: 'e1', operatorId: 'o1', valorInicial: 1841.6, shiftDate: '2026-12-13', shiftType: 'NOCTURNO', capturedAt: 'x' },
      } as Partial<OutboxOp>),
    ]);

    await enviarColaEnSegundoPlano(API);

    expect(llamadas.slice(1).map((l) => l.url)).toEqual(['/api/shift-cards', '/api/shift-cards/c1/close']);
  });

  it('solo manda lo del usuario de la sesión', async () => {
    await db.outbox.put(cierre({ userId: 'otro', photoId: undefined, status: 'pending' }));

    await expect(enviarColaEnSegundoPlano(API)).resolves.toEqual({ enviadas: 0, reintentar: false });
    expect(llamadas).toHaveLength(1);
    expect(await db.outbox.count()).toBe(1);
  });

  it('sin sesión no manda nada', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('null', { status: 200 })),
    );
    await db.outbox.put(cierre({ photoId: undefined, status: 'pending' }));

    await expect(enviarColaEnSegundoPlano(API)).resolves.toEqual({ enviadas: 0, reintentar: false });
    expect((await db.outbox.get('cc1'))!.status).toBe('pending');
  });

  it('un hallazgo lo deja para la app, y retiene lo que va sobre la misma entidad', async () => {
    await db.outbox.bulkPut([
      base({ id: 'h1', type: 'createHallazgo', seq: 1, entityKey: hallazgoEntity('h1'), payload: { id: 'h1' } } as Partial<OutboxOp>),
      base({
        id: 'r1',
        type: 'sendExitReport',
        seq: 2,
        payload: { id: 'r1', cardIds: [], shiftDate: '2026-12-13', shiftType: 'NOCTURNO', requestedAt: 'x' },
      } as Partial<OutboxOp>),
    ]);

    await expect(enviarColaEnSegundoPlano(API)).resolves.toEqual({ enviadas: 1, reintentar: false });
    expect(llamadas.slice(1).map((l) => l.url)).toEqual(['/api/shift-reports']);
    expect(await db.outbox.get('h1')).toBeDefined();
  });

  it('rechazo de negocio: queda en needs_attention con el mensaje de la app, y sigue con el resto', async () => {
    respuestas['POST /api/shift-cards/c1/close'] = {
      status: 400,
      body: { message: 'La lectura final no puede ser menor que la inicial', code: 'HOUROMETER_X' },
    };
    await db.outbox.bulkPut([
      cierre({ photoId: undefined, status: 'pending' }),
      base({ id: 'r1', type: 'sendExitReport', seq: 3, payload: { id: 'r1', cardIds: [], shiftDate: '2026-12-13', shiftType: 'NOCTURNO', requestedAt: 'x' } } as Partial<OutboxOp>),
    ]);

    await expect(enviarColaEnSegundoPlano(API)).resolves.toEqual({ enviadas: 1, reintentar: false });
    const op = await db.outbox.get('cc1');
    expect(op!.status).toBe('needs_attention');
    expect(op!.lastError).toMatchObject({ status: 400, message: 'La lectura final no puede ser menor que la inicial' });
  });

  it('sin red a mitad: queda pendiente (con la foto ya subida) y pide reintentar', async () => {
    respuestas['POST /api/shift-cards/c1/close'] = 'sin-red';
    await db.blobs.put({ id: 'cc1', data: new ArrayBuffer(8), mime: 'image/jpeg', name: 'f.jpg', createdAt: 1 });
    await db.outbox.put(cierre());

    await expect(enviarColaEnSegundoPlano(API)).resolves.toEqual({ enviadas: 0, reintentar: true });
    const op = await db.outbox.get('cc1');
    expect(op!.status).toBe('pending_claim');
    expect(op).toMatchObject({ tmpKey: 'tmp/u1/foto.jpg', attempts: 1 });
  });

  it('un 503 es transitorio: pendiente, retiene lo que depende, y pide reintentar', async () => {
    respuestas['POST /api/shift-cards'] = { status: 503 };
    await db.outbox.bulkPut([
      base({
        id: 'c1',
        type: 'openCard',
        seq: 1,
        entityKey: shiftCardEntity('c1'),
        payload: { id: 'c1' },
      } as Partial<OutboxOp>),
      cierre({ photoId: undefined, status: 'pending' }),
    ]);

    await expect(enviarColaEnSegundoPlano(API)).resolves.toEqual({ enviadas: 0, reintentar: true });
    expect(llamadas.slice(1).map((l) => l.url)).toEqual(['/api/shift-cards']);
    expect((await db.outbox.get('c1'))!.status).toBe('pending');
  });

  it('una operación que quedó "syncing" de un envío cortado vuelve a mandarse', async () => {
    await db.outbox.put(cierre({ photoId: undefined, status: 'syncing' }));

    await expect(enviarColaEnSegundoPlano(API)).resolves.toEqual({ enviadas: 1, reintentar: false });
  });

  it('lo que espera una acción humana no se toca', async () => {
    await db.outbox.put(cierre({ photoId: undefined, status: 'needs_attention' }));

    await expect(enviarColaEnSegundoPlano(API)).resolves.toEqual({ enviadas: 0, reintentar: false });
    expect(llamadas).toHaveLength(1);
  });
});
