import { describe, expect, it } from 'vitest';

import type { OutboxOp } from './db';
import { siguienteOperacion } from './queue-order';

const op = (id: string, over: Partial<OutboxOp> = {}) =>
  ({ id, status: 'pending', seq: 0, ...over }) as OutboxOp;

describe('siguienteOperacion', () => {
  it('devuelve la primera pendiente', () => {
    expect(siguienteOperacion([op('a'), op('b')], new Set())?.id).toBe('a');
  });

  it('salta las retenidas, las que esperan atención y lo que depende de ellas', () => {
    const ops = [
      op('a', { status: 'needs_attention', entityKey: 'k1' }),
      op('b', { entityKey: 'k1' }),
      op('c', { dependsOn: ['x'] }),
      op('x'),
    ];
    // `c` depende de `x`, que todavía no se vio (va después): no está retenida.
    expect(siguienteOperacion(ops, new Set())?.id).toBe('c');
    expect(siguienteOperacion([op('x'), op('c', { dependsOn: ['x'] })], new Set(['x']))).toBeUndefined();
  });

  it('no devuelve una que ya está en vuelo', () => {
    expect(siguienteOperacion([op('a', { status: 'syncing' })], new Set())).toBeUndefined();
  });
});
