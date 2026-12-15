import { describe, expect, it } from 'vitest';

import {
  currentMonthKey,
  defaultOpenMonths,
  groupByMonth,
  isAscendingDateSort,
  monthKeyOfDay,
  monthLabel,
} from './month-groups';

describe('monthKeyOfDay', () => {
  it('toma el mes del texto sin pasar por Date (el día 1 no retrocede)', () => {
    expect(monthKeyOfDay('2026-12-01')).toBe('2026-12');
    expect(monthKeyOfDay('2026-12-01T00:00:00.000Z')).toBe('2026-12');
  });

  it('devuelve vacío si no hay fecha legible', () => {
    expect(monthKeyOfDay('')).toBe('');
    expect(monthKeyOfDay(null)).toBe('');
    expect(monthKeyOfDay('2026-13-01')).toBe('');
    expect(monthKeyOfDay('basura')).toBe('');
  });
});

describe('monthLabel', () => {
  it('escribe el mes en español con mayúscula', () => {
    expect(monthLabel('2026-12')).toBe('Diciembre 2026');
    expect(monthLabel('2027-01')).toBe('Enero 2027');
    expect(monthLabel('')).toBe('Sin fecha');
  });
});

describe('groupByMonth', () => {
  const rows = [
    { id: 'a', day: '2026-12-10' },
    { id: 'b', day: '2026-12-02' },
    { id: 'c', day: '2026-11-30' },
    { id: 'd', day: '2025-12-31' },
    { id: 'e', day: '' },
  ];

  it('agrupa de más reciente a más antiguo, conserva el orden interno y deja sin fecha al final', () => {
    const groups = groupByMonth(rows, (r) => monthKeyOfDay(r.day));
    expect(groups.map((g) => g.key)).toEqual(['2026-12', '2026-11', '2025-12', '']);
    expect(groups[0].rows.map((r) => r.id)).toEqual(['a', 'b']);
    expect(groups[0].label).toBe('Diciembre 2026');
  });

  it('con ascending ordena los meses del más antiguo al más reciente', () => {
    const groups = groupByMonth(rows, (r) => monthKeyOfDay(r.day), { ascending: true });
    expect(groups.map((g) => g.key)).toEqual(['2025-12', '2026-11', '2026-12', '']);
  });

  it('con otro orden de columna agrupa igual y respeta el orden recibido dentro del mes', () => {
    const porOtraColumna = [rows[1], rows[2], rows[0]];
    const groups = groupByMonth(porOtraColumna, (r) => monthKeyOfDay(r.day));
    expect(groups.map((g) => g.key)).toEqual(['2026-12', '2026-11']);
    expect(groups[0].rows.map((r) => r.id)).toEqual(['b', 'a']);
  });

  it('lista vacía, sin grupos', () => {
    expect(groupByMonth([], () => '2026-01')).toEqual([]);
  });
});

describe('isAscendingDateSort', () => {
  it('solo es verdadero para la columna de fecha ascendente', () => {
    expect(isAscendingDateSort({ column: 'fecha', direction: 'ascending' }, 'fecha')).toBe(true);
    expect(isAscendingDateSort({ column: 'fecha', direction: 'descending' }, 'fecha')).toBe(false);
    expect(isAscendingDateSort({ column: 'turno', direction: 'ascending' }, 'fecha')).toBe(false);
  });
});

describe('defaultOpenMonths', () => {
  it('abre el mes actual y el más reciente con datos', () => {
    const now = new Date(2026, 11, 15);
    expect(currentMonthKey(now)).toBe('2026-12');
    expect([...defaultOpenMonths(['2026-12', '2026-11', '2026-10'], now)]).toEqual(['2026-12']);
    expect([...defaultOpenMonths(['2026-10', '2026-09'], now)].sort()).toEqual(['2026-10', '2026-12']);
  });

  it('no depende del orden de las claves ni abre los sin fecha', () => {
    const now = new Date(2027, 0, 5);
    expect([...defaultOpenMonths(['2026-01', '2026-03', ''], now)].sort()).toEqual(['2026-03', '2027-01']);
  });
});
