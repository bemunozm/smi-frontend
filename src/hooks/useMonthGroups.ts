import { useCallback, useMemo, useState } from 'react';

import { defaultOpenMonths, groupByMonth, type MonthGroup } from '../lib/month-groups';

export interface MonthSection<T> {
  group: MonthGroup<T>;
  isOpen: boolean;
}

interface Overrides {
  /** Modo en que se tocaron: al cambiar de modo (se activa/quita un filtro) se descartan. */
  forced: boolean;
  open: Record<string, boolean>;
}

/**
 * Agrupa filas ya ordenadas por mes y lleva el estado plegado/desplegado.
 * Por defecto: mes actual y mes más reciente con datos desplegados, el resto
 * plegado. Con `forceOpen` (hay un filtro de día/rango activo) todos los meses
 * resultantes parten desplegados. Lo que el usuario toca manda sobre el defecto.
 */
export function useMonthGroups<T>(
  rows: readonly T[],
  monthKeyOf: (row: T) => string,
  options: { ascending?: boolean; forceOpen?: boolean } = {},
): { sections: MonthSection<T>[]; toggle: (key: string) => void } {
  const { ascending = false, forceOpen = false } = options;
  const [overrides, setOverrides] = useState<Overrides>({ forced: false, open: {} });

  // `monthKeyOf` es una función estable por vista (módulo); se excluye a propósito de las deps.
  const groups = useMemo(
    () => groupByMonth(rows, monthKeyOf, { ascending }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, ascending],
  );
  const defaults = useMemo(() => defaultOpenMonths(groups.map((g) => g.key)), [groups]);
  const manual = useMemo(() => (overrides.forced === forceOpen ? overrides.open : {}), [overrides, forceOpen]);

  const sections = useMemo(
    () =>
      groups.map((group) => ({
        group,
        isOpen: manual[group.key] ?? (forceOpen || defaults.has(group.key)),
      })),
    [groups, manual, forceOpen, defaults],
  );

  const toggle = useCallback(
    (key: string) => {
      setOverrides((prev) => {
        const current = prev.forced === forceOpen ? prev.open : {};
        const wasOpen = current[key] ?? (forceOpen || defaults.has(key));
        return { forced: forceOpen, open: { ...current, [key]: !wasOpen } };
      });
    },
    [forceOpen, defaults],
  );

  return { sections, toggle };
}
