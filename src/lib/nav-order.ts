import { safeGet, safeRemove, safeSet } from './local-storage-safe';

/** Lo mínimo que necesita el orden del menú de un ítem. */
export interface OrderableNavItem {
  to: string;
  seccion: string;
}

const STORAGE_PREFIX = 'smi-nav-order:';

const storageKey = (userId: string): string => `${STORAGE_PREFIX}${userId}`;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

/** Orden guardado del usuario (lista plana de rutas). `null` si no hay o está corrupto. */
export function readNavOrder(userId: string): string[] | null {
  return safeGet(storageKey(userId), isStringArray);
}

export function saveNavOrder(userId: string, order: readonly string[]): void {
  safeSet(storageKey(userId), [...order]);
}

export function clearNavOrder(userId: string): void {
  safeRemove(storageKey(userId));
}

/**
 * Aplica el orden guardado a los ítems de UNA sección. Los ítems que no están
 * en el orden guardado (nuevos) van al final, en su orden por defecto; las
 * rutas guardadas que ya no existen se ignoran. Es pura y estable.
 */
export function applyNavOrder<T extends OrderableNavItem>(items: readonly T[], saved: readonly string[] | null): T[] {
  if (!saved || saved.length === 0) return [...items];
  const position = new Map<string, number>();
  saved.forEach((to, index) => {
    if (!position.has(to)) position.set(to, index);
  });
  const known = items.filter((item) => position.has(item.to));
  const unknown = items.filter((item) => !position.has(item.to));
  known.sort((a, b) => (position.get(a.to) ?? 0) - (position.get(b.to) ?? 0));
  return [...known, ...unknown];
}

/**
 * Mueve `to` una posición arriba/abajo DENTRO de su sección y devuelve el
 * orden plano completo (todas las secciones, tal como se pintan) listo para
 * guardar. `sections` ya trae cada sección con el orden vigente.
 */
export function moveNavItem(
  sections: readonly (readonly OrderableNavItem[])[],
  to: string,
  direction: 'up' | 'down',
): string[] {
  const order = sections.map((items) => items.map((item) => item.to));
  for (const list of order) {
    const index = list.indexOf(to);
    if (index === -1) continue;
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= list.length) break;
    const moved = list[index];
    const other = list[target];
    if (moved === undefined || other === undefined) break;
    list[index] = other;
    list[target] = moved;
    break;
  }
  return order.flat();
}
