import { describe, expect, it } from 'vitest';

import type { ShiftReportListItem } from '../types/shift';
import { groupShiftReports } from './shift-report-groups';

const row = (over: Partial<ShiftReportListItem> & Pick<ShiftReportListItem, 'id'>): ShiftReportListItem => ({
  shiftDate: '2026-10-21',
  shiftType: 'DIURNO',
  supervisor: 'Jorge',
  cardCount: 3,
  emailStatus: 'SENT',
  fileName: 'x.pdf',
  createdAt: '2026-10-21T18:00:00.000Z',
  ...over,
});

describe('groupShiftReports', () => {
  it('junta el mismo supervisor y turno reportado; muestra el envío más reciente', () => {
    const [g] = groupShiftReports([
      row({ id: 'a', createdAt: '2026-10-21T18:00:00.000Z' }),
      row({ id: 'b', createdAt: '2026-10-21T20:00:00.000Z' }),
      row({ id: 'c', createdAt: '2026-10-21T19:00:00.000Z' }),
    ]);
    expect(g.latest.id).toBe('b');
    expect(g.previous.map((r) => r.id)).toEqual(['c', 'a']);
    expect(g.sendCount).toBe(3);
  });

  it('no mezcla otro supervisor, otro turno ni otro día', () => {
    const groups = groupShiftReports([
      row({ id: 'a' }),
      row({ id: 'b', supervisor: 'Ana' }),
      row({ id: 'c', shiftType: 'NOCTURNO' }),
      row({ id: 'd', shiftDate: '2026-10-20' }),
    ]);
    expect(groups).toHaveLength(4);
  });

  it('conserva el orden de las filas recibidas (el grupo ocupa el lugar de su primera fila)', () => {
    const groups = groupShiftReports([
      row({ id: 'x', supervisor: 'Ana' }),
      row({ id: 'a' }),
      row({ id: 'b', createdAt: '2026-10-21T21:00:00.000Z' }),
    ]);
    expect(groups.map((g) => g.latest.id)).toEqual(['x', 'b']);
  });

  it('una sola fila usa sendCount del backend; sin él, 1', () => {
    expect(groupShiftReports([row({ id: 'a', sendCount: 4 })])[0].sendCount).toBe(4);
    expect(groupShiftReports([row({ id: 'a' })])[0].sendCount).toBe(1);
  });

  it('elige por updatedAt cuando existe', () => {
    const [g] = groupShiftReports([
      row({ id: 'a', updatedAt: '2026-10-22T10:00:00.000Z' }),
      row({ id: 'b', createdAt: '2026-10-21T22:00:00.000Z' }),
    ]);
    expect(g.latest.id).toBe('a');
  });
});
