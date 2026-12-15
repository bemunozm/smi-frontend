import { toDateOnly } from './turno';

/** Subconjunto mínimo de un trabajo extraordinario que necesita la agrupación. */
export interface TrabajoMensualInput {
  id: string;
  fecha: string;
  totalHoras: number;
  nulo?: boolean;
}

export interface TrabajosPorMes<T extends TrabajoMensualInput> {
  /** `YYYY-MM` (mes local). */
  monthKey: string;
  horas: number;
  count: number;
  /** Más recientes primero. */
  trabajos: T[];
}

/** `YYYY-MM` del mes LOCAL de un instante (mismo criterio de día local que la
 * vista admin de Trabajos extra, no UTC). `null` si la fecha es inválida. */
export function monthKeyOf(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return toDateOnly(date).slice(0, 7);
}

/** Agrupa por mes local (más reciente primero), ignorando nulos y fechas
 * inválidas. Dentro de cada mes, los trabajos van del más reciente al más antiguo. */
export function groupTrabajosByMonth<T extends TrabajoMensualInput>(trabajos: readonly T[]): TrabajosPorMes<T>[] {
  const map = new Map<string, TrabajosPorMes<T>>();
  for (const t of trabajos) {
    if (t.nulo) continue;
    const key = monthKeyOf(t.fecha);
    if (!key) continue;
    const group = map.get(key) ?? { monthKey: key, horas: 0, count: 0, trabajos: [] };
    group.horas += t.totalHoras;
    group.count += 1;
    group.trabajos.push(t);
    map.set(key, group);
  }
  const groups = [...map.values()];
  for (const g of groups) g.trabajos.sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime());
  return groups.sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}

/** Mes actual como `YYYY-MM`, local. */
export function currentMonthKey(now: Date = new Date()): string {
  return toDateOnly(now).slice(0, 7);
}

/** «Diciembre 2026» a partir de `YYYY-MM`. */
export function monthKeyLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const name = new Intl.DateTimeFormat('es-CL', { month: 'long' }).format(new Date(y ?? 1970, (m ?? 1) - 1, 1));
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}
