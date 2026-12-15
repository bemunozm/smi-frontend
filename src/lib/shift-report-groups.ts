/**
 * Duplicados históricos del Informe diario equipos: antes un reenvío creaba
 * otra fila; hoy lo actualiza (`sendCount`). Esto junta las filas del mismo
 * supervisor y mismo turno reportado (fecha + turno) en UN grupo. Puro: se
 * prueba solo.
 */
import type { ShiftReportListItem } from '../types/shift';
import { toTimestamp } from './table-sort';

export interface ShiftReportGroup {
  key: string;
  /** La fila más reciente: la que se muestra. */
  latest: ShiftReportListItem;
  /** Envíos anteriores, del más reciente al más antiguo. */
  previous: ShiftReportListItem[];
  /** Veces que se envió: filas del grupo o `sendCount` del backend, lo que sea mayor. */
  sendCount: number;
}

/** Instante del último envío de la fila (`updatedAt` si el backend lo manda). */
const lastSentAt = (r: ShiftReportListItem): number => toTimestamp(r.updatedAt ?? r.createdAt) ?? 0;

/** Identidad del turno reportado de un supervisor: el listado solo trae su nombre. */
export const shiftReportGroupKey = (r: ShiftReportListItem): string =>
  `${r.shiftDate}|${r.shiftType}|${r.supervisor ?? ''}`;

/**
 * Agrupa filas ya ordenadas. Cada grupo ocupa el lugar de su primera fila en
 * ese orden, así el orden elegido por el usuario se respeta.
 */
export function groupShiftReports(rows: readonly ShiftReportListItem[]): ShiftReportGroup[] {
  const byKey = new Map<string, ShiftReportListItem[]>();
  for (const row of rows) {
    const key = shiftReportGroupKey(row);
    const bucket = byKey.get(key);
    if (bucket) bucket.push(row);
    else byKey.set(key, [row]);
  }
  return [...byKey.entries()].map(([key, bucket]) => {
    const sorted = [...bucket].sort((a, b) => lastSentAt(b) - lastSentAt(a));
    const declared = bucket.reduce((acc, r) => acc + (r.sendCount ?? 1), 0);
    return {
      key,
      latest: sorted[0],
      previous: sorted.slice(1),
      sendCount: Math.max(bucket.length, declared),
    };
  });
}
