import { safeGet, safeRemove, safeSet } from './local-storage-safe';

/** Lo mínimo que necesita el orden del menú de un ítem. */
export interface OrderableNavItem {
  to: string;
  seccion: string;
}

/** Disposición del menú: rutas ordenadas por sección. */
export type NavLayout = Record<string, string[]>;
/** Lo guardado: la disposición actual o la lista plana del formato anterior. */
export type SavedNavOrder = NavLayout | string[];

const STORAGE_PREFIX = 'smi-nav-order:';

const storageKey = (userId: string): string => `${STORAGE_PREFIX}${userId}`;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isNavLayout(value: unknown): value is NavLayout {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every(isStringArray)
  );
}

function isSavedNavOrder(value: unknown): value is SavedNavOrder {
  return isStringArray(value) || isNavLayout(value);
}

/** Orden guardado del usuario. `null` si no hay o está corrupto. */
export function readNavOrder(userId: string): SavedNavOrder | null {
  return safeGet(storageKey(userId), isSavedNavOrder);
}

export function saveNavOrder(userId: string, order: SavedNavOrder): void {
  safeSet(storageKey(userId), order);
}

export function clearNavOrder(userId: string): void {
  safeRemove(storageKey(userId));
}

/**
 * Reparte los ítems en las secciones según lo guardado. Cada ítem va a la
 * sección guardada si esa sección existe; si no (o si es nuevo), a la suya
 * por defecto. Dentro de cada sección, primero los guardados en su orden y
 * después los nuevos en su orden por defecto. Las rutas guardadas que ya no
 * existen se ignoran. Acepta también el formato anterior (lista plana: solo
 * ordena dentro de la sección por defecto). Es pura y no muta nada.
 */
export function applyNavOrder<T extends OrderableNavItem>(
  items: readonly T[],
  secciones: readonly string[],
  saved: SavedNavOrder | null,
): Record<string, T[]> {
  const result: Record<string, T[]> = {};
  for (const seccion of secciones) result[seccion] = [];

  // ruta -> (sección guardada | null si es formato plano, posición)
  const placement = new Map<string, { seccion: string | null; index: number }>();
  if (Array.isArray(saved)) {
    saved.forEach((to, index) => {
      if (!placement.has(to)) placement.set(to, { seccion: null, index });
    });
  } else if (saved) {
    for (const seccion of secciones) {
      (saved[seccion] ?? []).forEach((to, index) => {
        if (!placement.has(to)) placement.set(to, { seccion, index });
      });
    }
  }

  const buckets = new Map<string, { saved: T[]; fresh: T[] }>();
  for (const seccion of secciones) buckets.set(seccion, { saved: [], fresh: [] });
  for (const item of items) {
    const place = placement.get(item.to);
    const target = place?.seccion && buckets.has(place.seccion) ? place.seccion : item.seccion;
    const bucket = buckets.get(target);
    if (!bucket) continue;
    // En el formato plano solo cuenta como «guardado» si sigue en su sección.
    const isSaved = place !== undefined && (place.seccion === null || place.seccion === target);
    (isSaved ? bucket.saved : bucket.fresh).push(item);
  }
  for (const seccion of secciones) {
    const bucket = buckets.get(seccion);
    if (!bucket) continue;
    bucket.saved.sort((a, b) => (placement.get(a.to)?.index ?? 0) - (placement.get(b.to)?.index ?? 0));
    result[seccion] = [...bucket.saved, ...bucket.fresh];
  }
  return result;
}

/**
 * Mueve la ruta `to` a `seccion`, justo antes de `beforeTo` (o al final si
 * es `null`/no está en la sección). Puede cruzar secciones. Devuelve una
 * disposición nueva; la original no se muta.
 */
export function moveNavItem(layout: NavLayout, to: string, seccion: string, beforeTo: string | null): NavLayout {
  if (beforeTo === to) return layout;
  const next: NavLayout = {};
  for (const [name, list] of Object.entries(layout)) next[name] = list.filter((entry) => entry !== to);
  const target = [...(next[seccion] ?? [])];
  const at = beforeTo === null ? -1 : target.indexOf(beforeTo);
  if (at === -1) target.push(to);
  else target.splice(at, 0, to);
  next[seccion] = target;
  return next;
}
