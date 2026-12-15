import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Button } from '@heroui/react';
import { ArrowUpDown, GripVertical, RotateCcw } from 'lucide-react';
import { DropIndicator, GridList, GridListItem, useDragAndDrop, type DropItem, type Key } from 'react-aria-components';

import { useUiStore } from '../store/ui';
import { NAV_SECCIONES, navItemsDe, type NavItem } from '../config/nav-items';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useNavOrder } from '../hooks/useNavOrder';
import { applyNavOrder, moveNavItem, type NavLayout } from '../lib/nav-order';
import { usaCamioneta } from '../lib/usa-camioneta';
import type { Role } from '../types/roles';

export interface SidebarProps {
  role: Role | null;
}

export function Sidebar({ role }: SidebarProps) {
  const isSidebarOpen = useUiStore((state) => state.isSidebarOpen);
  const setSidebarOpen = useUiStore((state) => state.setSidebarOpen);

  const { user } = useCurrentUser();
  const visibleItems = navItemsDe(role, usaCamioneta(user));
  // Orden personal del menú (por usuario, en localStorage): los ítems se
  // reordenan arrastrando, también entre secciones.
  const { order, setOrder, reset } = useNavOrder(user?.id ?? null);
  const [ordenando, setOrdenando] = useState(false);
  const porSeccion = applyNavOrder(visibleItems, NAV_SECCIONES, order);
  const layout: NavLayout = Object.fromEntries(
    NAV_SECCIONES.map((seccion) => [seccion, (porSeccion[seccion] ?? []).map((item) => item.to)]),
  );
  // Fuera del modo ordenar, una sección sin ítems no pinta su título; al
  // ordenar se muestran todas como zonas donde soltar.
  const secciones = NAV_SECCIONES.map((seccion) => ({ seccion, items: porSeccion[seccion] ?? [] })).filter(
    (grupo) => ordenando || grupo.items.length > 0,
  );

  return (
    <>
      {isSidebarOpen ? (
        <button
          aria-label="Cerrar menú"
          className="fixed inset-y-0 inset-e-0 inset-s-64 z-30 bg-black/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          type="button"
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 inset-s-0 z-40 flex w-64 shrink-0 flex-col border-e border-border bg-surface-secondary transition-transform lg:static lg:translate-x-0 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Header de marca — mismo tratamiento oscuro que el shell de las
            referencias (barra superior #0D0C0A con la marca de 3 trazos). */}
        <div className="flex h-14 shrink-0 items-center gap-3 bg-foreground px-4">
          <div className="flex w-5 shrink-0 flex-col gap-0.75">
            <span className="h-0.5 w-5 bg-surface" />
            <span className="h-0.5 w-3.5 bg-accent" />
            <span className="h-0.5 w-5 bg-surface" />
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-display text-[15px] leading-none font-semibold tracking-tight text-surface">
              SMI
            </span>
            <span className="text-[10px] leading-none tracking-widest text-white/50 uppercase">
              Mantenimiento e inventario
            </span>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-5 overflow-y-auto p-3">
          {/* Modo ordenar: franja compacta con la instrucción y las acciones.
              Fuera de él, la entrada es solo el ícono junto al primer título
              (ver abajo) — un botón de 48px arriba del menú se veía pesado. */}
          {ordenando ? (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-secondary px-3 py-2.5">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <GripVertical aria-hidden className="size-3.5 shrink-0" />
                Arrastra los módulos para ordenarlos.
              </span>
              <div className="flex items-center justify-end gap-1.5">
                <Button className="h-8 px-2.5 text-xs" onPress={reset} size="sm" variant="ghost">
                  <RotateCcw aria-hidden className="size-3.5" />
                  Restablecer orden
                </Button>
                <Button className="h-8 px-3 text-xs" onPress={() => setOrdenando(false)} size="sm" variant="primary">
                  Listo
                </Button>
              </div>
            </div>
          ) : null}
          {/* Agrupado por sección; una sección sin items visibles para el rol
              no pinta su título (p. ej. SUPERVISOR no tiene «Reportes»). Cada
              sección siguiente abre con su divisor: el título solo no bastaba
              para distinguir dónde termina un grupo y empieza el otro. */}
          {secciones.map(({ seccion, items }, indice) => (
            <div
              className={`flex flex-col gap-1 ${indice > 0 ? 'border-t border-border pt-4' : ''}`}
              key={seccion}
            >
              <div className="flex items-center justify-between gap-2 pr-1">
                <span
                  className="px-3 pb-1 text-[10.5px] font-bold tracking-[0.14em] text-(--eyebrow-color) uppercase"
                  data-testid={`seccion-${seccion}`}
                >
                  {seccion}
                </span>
                {indice === 0 && !ordenando && visibleItems.length > 0 ? (
                  <Button
                    isIconOnly
                    aria-label="Ordenar menú"
                    className="size-7 min-w-0 text-(--eyebrow-color) hover:text-foreground"
                    onPress={() => setOrdenando(true)}
                    size="sm"
                    variant="ghost"
                  >
                    <ArrowUpDown aria-hidden className="size-3.5" />
                  </Button>
                ) : null}
              </div>
              {ordenando ? (
                <OrdenarSeccion items={items} layout={layout} onChange={setOrder} seccion={seccion} />
              ) : (
                items.map((item) => (
                  <NavLink
                    className={({ isActive }) =>
                      `rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-accent-soft text-accent-soft-foreground'
                          : 'text-(--label-color) hover:bg-default-hover hover:text-foreground'
                      }`
                    }
                    end={item.to === '/'}
                    key={item.to}
                    onClick={() => setSidebarOpen(false)}
                    to={item.to}
                  >
                    {item.label}
                  </NavLink>
                ))
              )}
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}

const DRAG_TYPE = 'smi-nav-item';

interface OrdenarSeccionProps {
  seccion: string;
  items: readonly NavItem[];
  layout: NavLayout;
  onChange: (layout: NavLayout) => void;
}

async function leerRuta(item: DropItem): Promise<string | null> {
  if (item.kind !== 'text' || !item.types.has(DRAG_TYPE)) return null;
  return item.getText(DRAG_TYPE);
}

/**
 * Lista de una sección en modo «Ordenar menú»: arrastrable con mouse, táctil
 * (asa de agarre) y teclado (Enter en el ítem, flechas y Enter para soltar), y
 * acepta ítems de otras secciones.
 */
function OrdenarSeccion({ seccion, items, layout, onChange }: OrdenarSeccionProps) {
  const labels = new Map(items.map((item) => [item.to, item.label]));

  const mover = (rutas: readonly string[], antesDe: string | null) => {
    let next = layout;
    for (const ruta of rutas) next = moveNavItem(next, ruta, seccion, antesDe);
    onChange(next);
  };
  // «after» equivale a «antes del siguiente» (o al final si es el último).
  const anclaDe = (key: Key, position: 'before' | 'after' | 'on'): string | null => {
    const lista = layout[seccion] ?? [];
    const index = lista.indexOf(String(key));
    if (index === -1) return null;
    return position === 'after' ? (lista[index + 1] ?? null) : String(key);
  };

  const { dragAndDropHooks } = useDragAndDrop({
    acceptedDragTypes: [DRAG_TYPE],
    getItems: (keys) =>
      [...keys].map((key) => ({ [DRAG_TYPE]: String(key), 'text/plain': labels.get(String(key)) ?? String(key) })),
    getDropOperation: () => 'move',
    onReorder: (e) => mover([...e.keys].map(String), anclaDe(e.target.key, e.target.dropPosition)),
    onInsert: async (e) => {
      const rutas = await Promise.all(e.items.map(leerRuta));
      mover(
        rutas.filter((ruta): ruta is string => ruta !== null),
        anclaDe(e.target.key, e.target.dropPosition),
      );
    },
    onRootDrop: async (e) => {
      const rutas = await Promise.all(e.items.map(leerRuta));
      mover(
        rutas.filter((ruta): ruta is string => ruta !== null),
        null,
      );
    },
    renderDropIndicator: (target) => (
      <DropIndicator className="h-0.5 rounded bg-accent data-[drop-target]:h-1" target={target} />
    ),
  });

  return (
    <GridList
      aria-label={`Ítems de ${seccion}`}
      className="flex min-h-10 flex-col gap-1 rounded-lg outline-none data-[drop-target]:bg-accent-soft"
      dragAndDropHooks={dragAndDropHooks}
      items={items.map((item) => ({ id: item.to, label: item.label }))}
      renderEmptyState={() => (
        <span className="block rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted">
          Suelta aquí
        </span>
      )}
    >
      {(item) => (
        <GridListItem
          className="flex items-center gap-2 rounded-lg border border-border bg-surface px-2 py-1.5 text-sm font-medium text-(--label-color) outline-none data-[dragging]:opacity-50 data-[focus-visible]:ring-2 data-[focus-visible]:ring-accent"
          id={item.id}
          textValue={item.label}
        >
          <Button
            aria-label={`Arrastrar ${item.label}`}
            className="cursor-grab touch-none"
            isIconOnly
            size="sm"
            slot="drag"
            variant="tertiary"
          >
            <span aria-hidden="true">⠿</span>
          </Button>
          <span className="flex-1">{item.label}</span>
        </GridListItem>
      )}
    </GridList>
  );
}
