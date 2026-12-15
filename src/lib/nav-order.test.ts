import { afterEach, describe, expect, it } from 'vitest';

import { applyNavOrder, clearNavOrder, moveNavItem, readNavOrder, saveNavOrder } from './nav-order';

const item = (to: string, seccion = 'A') => ({ to, seccion });

afterEach(() => window.localStorage.clear());

describe('applyNavOrder', () => {
  const items = [item('/a'), item('/b'), item('/c')];

  it('sin orden guardado respeta el orden por defecto', () => {
    expect(applyNavOrder(items, null).map((i) => i.to)).toEqual(['/a', '/b', '/c']);
  });

  it('aplica el orden guardado', () => {
    expect(applyNavOrder(items, ['/c', '/a', '/b']).map((i) => i.to)).toEqual(['/c', '/a', '/b']);
  });

  it('los ítems nuevos van al final y los guardados que ya no existen se ignoran', () => {
    expect(applyNavOrder(items, ['/zzz', '/b', '/a']).map((i) => i.to)).toEqual(['/b', '/a', '/c']);
  });

  it('no muta el arreglo original', () => {
    applyNavOrder(items, ['/c', '/b', '/a']);
    expect(items.map((i) => i.to)).toEqual(['/a', '/b', '/c']);
  });
});

describe('moveNavItem', () => {
  const sections = [[item('/a'), item('/b'), item('/c')], [item('/x', 'B'), item('/y', 'B')]];

  it('sube y baja dentro de la sección', () => {
    expect(moveNavItem(sections, '/b', 'up')).toEqual(['/b', '/a', '/c', '/x', '/y']);
    expect(moveNavItem(sections, '/b', 'down')).toEqual(['/a', '/c', '/b', '/x', '/y']);
  });

  it('no cruza secciones ni se sale de los bordes', () => {
    expect(moveNavItem(sections, '/c', 'down')).toEqual(['/a', '/b', '/c', '/x', '/y']);
    expect(moveNavItem(sections, '/x', 'up')).toEqual(['/a', '/b', '/c', '/x', '/y']);
  });
});

describe('persistencia por usuario', () => {
  it('guarda, lee y restablece por userId', () => {
    saveNavOrder('u1', ['/b', '/a']);
    expect(readNavOrder('u1')).toEqual(['/b', '/a']);
    expect(readNavOrder('u2')).toBeNull();
    clearNavOrder('u1');
    expect(readNavOrder('u1')).toBeNull();
  });

  it('un contenido corrupto se ignora', () => {
    window.localStorage.setItem('smi-nav-order:u1', '{"x":1}');
    expect(readNavOrder('u1')).toBeNull();
  });
});
