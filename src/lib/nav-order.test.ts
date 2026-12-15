import { afterEach, describe, expect, it } from 'vitest';

import { applyNavOrder, clearNavOrder, moveNavItem, readNavOrder, saveNavOrder } from './nav-order';

const item = (to: string, seccion: string) => ({ to, seccion });
const SECCIONES = ['A', 'B', 'C'];
const items = [item('/a', 'A'), item('/b', 'A'), item('/c', 'A'), item('/x', 'B'), item('/y', 'B')];
const tos = (list: readonly { to: string }[] | undefined) => (list ?? []).map((i) => i.to);

afterEach(() => window.localStorage.clear());

describe('applyNavOrder', () => {
  it('sin orden guardado respeta secciones y orden por defecto', () => {
    const r = applyNavOrder(items, SECCIONES, null);
    expect(tos(r.A)).toEqual(['/a', '/b', '/c']);
    expect(tos(r.B)).toEqual(['/x', '/y']);
    expect(tos(r.C)).toEqual([]);
  });

  it('ubica cada ítem en la sección guardada, incluso otra distinta a la suya', () => {
    const r = applyNavOrder(items, SECCIONES, { A: ['/b', '/x'], B: ['/a'], C: ['/c'] });
    expect(tos(r.A)).toEqual(['/b', '/x']);
    expect(tos(r.B)).toEqual(['/a', '/y']);
    expect(tos(r.C)).toEqual(['/c']);
  });

  it('ítems nuevos van al final de su sección por defecto; rutas inexistentes y secciones desconocidas se ignoran', () => {
    const r = applyNavOrder(items, SECCIONES, { A: ['/zzz', '/c', '/a'], Z: ['/b'], B: ['/y'] });
    expect(tos(r.A)).toEqual(['/c', '/a', '/b']);
    expect(tos(r.B)).toEqual(['/y', '/x']);
  });

  it('lee el formato anterior (lista plana) ordenando dentro de la sección por defecto', () => {
    const r = applyNavOrder(items, SECCIONES, ['/y', '/c', '/a', '/x']);
    expect(tos(r.A)).toEqual(['/c', '/a', '/b']);
    expect(tos(r.B)).toEqual(['/y', '/x']);
  });

  it('no muta los ítems ni el orden guardado', () => {
    const saved = { A: ['/c'] };
    applyNavOrder(items, SECCIONES, saved);
    expect(items.map((i) => i.to)).toEqual(['/a', '/b', '/c', '/x', '/y']);
    expect(saved).toEqual({ A: ['/c'] });
  });
});

describe('moveNavItem', () => {
  const layout = { A: ['/a', '/b', '/c'], B: ['/x', '/y'], C: [] as string[] };

  it('reordena dentro de la sección (antes de otro ítem o al final)', () => {
    expect(moveNavItem(layout, '/c', 'A', '/a').A).toEqual(['/c', '/a', '/b']);
    expect(moveNavItem(layout, '/a', 'A', null).A).toEqual(['/b', '/c', '/a']);
  });

  it('cruza secciones: lo saca de la origen y lo inserta en la destino', () => {
    const r = moveNavItem(layout, '/b', 'B', '/y');
    expect(r.A).toEqual(['/a', '/c']);
    expect(r.B).toEqual(['/x', '/b', '/y']);
  });

  it('permite soltar en una sección vacía', () => {
    const r = moveNavItem(layout, '/x', 'C', null);
    expect(r.B).toEqual(['/y']);
    expect(r.C).toEqual(['/x']);
  });

  it('moverlo antes de sí mismo no cambia nada y no muta la entrada', () => {
    expect(moveNavItem(layout, '/a', 'A', '/a')).toEqual(layout);
    moveNavItem(layout, '/a', 'B', null);
    expect(layout.A).toEqual(['/a', '/b', '/c']);
  });
});

describe('persistencia por usuario', () => {
  it('guarda, lee y restablece por userId (formato por sección)', () => {
    saveNavOrder('u1', { A: ['/b', '/a'] });
    expect(readNavOrder('u1')).toEqual({ A: ['/b', '/a'] });
    expect(readNavOrder('u2')).toBeNull();
    clearNavOrder('u1');
    expect(readNavOrder('u1')).toBeNull();
  });

  it('sigue leyendo el formato anterior (lista plana)', () => {
    window.localStorage.setItem('smi-nav-order:u1', '["/b","/a"]');
    expect(readNavOrder('u1')).toEqual(['/b', '/a']);
  });

  it('un contenido corrupto se ignora', () => {
    window.localStorage.setItem('smi-nav-order:u1', '{"A":[1]}');
    expect(readNavOrder('u1')).toBeNull();
  });
});
