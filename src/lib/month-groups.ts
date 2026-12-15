/**
 * Agrupación por mes de los listados admin de reportes. Sin dependencias de
 * React: se prueba solo. Las filas llegan YA ordenadas por la vista; acá solo
 * se parten por mes conservando ese orden dentro de cada mes.
 */
import type { TableSort } from './table-sort';

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

/** Clave de los registros sin fecha legible; va siempre al final. */
export const UNDATED_MONTH_KEY = '';

export interface MonthGroup<T> {
  /** `YYYY-MM`, o `UNDATED_MONTH_KEY` si la fila no tiene fecha legible. */
  key: string;
  /** «Diciembre 2026». */
  label: string;
  rows: T[];
}

/**
 * Mes (`YYYY-MM`) de un día de negocio `YYYY-MM-DD` (o ISO que parta con él).
 * Es texto puro: NO pasa por `Date`, así un registro del día 1 no se corre al
 * mes anterior por la zona horaria. Quien tenga un timestamp debe convertirlo
 * antes a su día local.
 */
export function monthKeyOfDay(day: string | null | undefined): string {
  const match = day ? /^(\d{4})-(\d{2})/.exec(day) : null;
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return UNDATED_MONTH_KEY;
  return `${match[1]}-${match[2]}`;
}

/** `2026-12` → «Diciembre 2026». */
export function monthLabel(key: string): string {
  if (key === UNDATED_MONTH_KEY) return 'Sin fecha';
  const [year, month] = key.split('-');
  return `${MONTH_NAMES[Number(month) - 1]} ${year}`;
}

/** `YYYY-MM` del instante dado, en hora local. */
export function currentMonthKey(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** ¿El orden activo es por la columna de fecha y ascendente? Entonces los meses van del más antiguo al más reciente. */
export function isAscendingDateSort(sort: TableSort, dateColumn: string): boolean {
  return String(sort.column) === dateColumn && sort.direction === 'ascending';
}

/**
 * Parte `rows` por mes. Dentro de cada mes se respeta el orden recibido; los
 * meses van del más reciente al más antiguo (o al revés con `ascending`) y los
 * sin fecha al final.
 */
export function groupByMonth<T>(
  rows: readonly T[],
  monthKeyOf: (row: T) => string,
  options: { ascending?: boolean } = {},
): MonthGroup<T>[] {
  const byKey = new Map<string, T[]>();
  for (const row of rows) {
    const key = monthKeyOf(row);
    const bucket = byKey.get(key);
    if (bucket) bucket.push(row);
    else byKey.set(key, [row]);
  }
  const sign = options.ascending ? 1 : -1;
  return [...byKey.entries()]
    .sort(([a], [b]) => {
      if (a === UNDATED_MONTH_KEY) return b === UNDATED_MONTH_KEY ? 0 : 1;
      if (b === UNDATED_MONTH_KEY) return -1;
      return sign * a.localeCompare(b);
    })
    .map(([key, monthRows]) => ({ key, label: monthLabel(key), rows: monthRows }));
}

/**
 * Meses desplegados por defecto: el mes actual y el más reciente con datos.
 * Los demás quedan plegados.
 */
export function defaultOpenMonths(keys: readonly string[], now: Date = new Date()): Set<string> {
  const dated = keys.filter((k) => k !== UNDATED_MONTH_KEY);
  const open = new Set<string>();
  if (dated.length > 0) open.add([...dated].sort().at(-1) as string);
  open.add(currentMonthKey(now));
  return open;
}
