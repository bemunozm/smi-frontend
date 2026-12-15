import { describe, expect, it } from 'vitest';

import { currentMonthKey, groupTrabajosByMonth, monthKeyLabel, monthKeyOf } from './trabajos-extra-mensual';

const t = (id: string, fecha: string, totalHoras: number, nulo = false) => ({ id, fecha, totalHoras, nulo });

describe('trabajos-extra-mensual', () => {
  it('agrupa por mes local, más reciente primero, ignorando nulos', () => {
    const groups = groupTrabajosByMonth([
      t('a', new Date(2026, 10, 5, 10).toISOString(), 3),
      t('b', new Date(2026, 11, 2, 10).toISOString(), 2.5),
      t('c', new Date(2026, 11, 10, 10).toISOString(), 1),
      t('d', new Date(2026, 11, 11, 10).toISOString(), 9, true),
    ]);
    expect(groups.map((g) => g.monthKey)).toEqual(['2026-12', '2026-11']);
    expect(groups[0]).toMatchObject({ horas: 3.5, count: 2 });
    expect(groups[0]?.trabajos.map((x) => x.id)).toEqual(['c', 'b']);
    expect(groups[1]).toMatchObject({ horas: 3, count: 1 });
  });

  it('usa el día local, no UTC: 31-dic 23:30 local sigue en diciembre', () => {
    expect(monthKeyOf(new Date(2026, 11, 31, 23, 30).toISOString())).toBe('2026-12');
    expect(monthKeyOf(new Date(2027, 0, 1, 0, 30).toISOString())).toBe('2027-01');
  });

  it('ignora fechas inválidas', () => {
    expect(groupTrabajosByMonth([t('x', 'nope', 1)])).toEqual([]);
  });

  it('currentMonthKey y monthKeyLabel', () => {
    expect(currentMonthKey(new Date(2026, 11, 15))).toBe('2026-12');
    expect(monthKeyLabel('2026-12')).toBe('Diciembre 2026');
  });
});
