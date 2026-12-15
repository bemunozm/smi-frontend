import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Button } from '@heroui/react';

import { useUiStore } from '../store/ui';
import { NAV_SECCIONES, navItemsDe } from '../config/nav-items';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useNavOrder } from '../hooks/useNavOrder';
import { applyNavOrder, moveNavItem } from '../lib/nav-order';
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
  // Orden personal del menú (por usuario, en localStorage): solo reordena
  // DENTRO de cada sección; las secciones mantienen su orden fijo.
  const { order, setOrder, reset } = useNavOrder(user?.id ?? null);
  const [ordenando, setOrdenando] = useState(false);
  const secciones = NAV_SECCIONES.map((seccion) => ({
    seccion,
    items: applyNavOrder(
      visibleItems.filter((item) => item.seccion === seccion),
      order,
    ),
  })).filter((grupo) => grupo.items.length > 0);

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
          {visibleItems.length > 0 ? (
            <div className="flex items-center justify-between gap-2 px-1">
              <Button
                aria-pressed={ordenando}
                onPress={() => setOrdenando((prev) => !prev)}
                size="sm"
                variant={ordenando ? 'secondary' : 'tertiary'}
              >
                {ordenando ? 'Listo' : 'Ordenar menú'}
              </Button>
              {ordenando ? (
                <Button onPress={reset} size="sm" variant="tertiary">
                  Restablecer orden
                </Button>
              ) : null}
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
              <span
                className="px-3 pb-1 text-[10.5px] font-bold tracking-[0.14em] text-(--eyebrow-color) uppercase"
                data-testid={`seccion-${seccion}`}
              >
                {seccion}
              </span>
              {items.map((item, posicion) =>
                ordenando ? (
                  <div
                    className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-medium text-(--label-color)"
                    key={item.to}
                  >
                    <span className="flex-1">{item.label}</span>
                    <Button
                      aria-label={`Subir ${item.label}`}
                      isDisabled={posicion === 0}
                      isIconOnly
                      onPress={() =>
                        setOrder(
                          moveNavItem(
                            secciones.map((grupo) => grupo.items),
                            item.to,
                            'up',
                          ),
                        )
                      }
                      size="sm"
                      variant="tertiary"
                    >
                      <span aria-hidden="true">↑</span>
                    </Button>
                    <Button
                      aria-label={`Bajar ${item.label}`}
                      isDisabled={posicion === items.length - 1}
                      isIconOnly
                      onPress={() =>
                        setOrder(
                          moveNavItem(
                            secciones.map((grupo) => grupo.items),
                            item.to,
                            'down',
                          ),
                        )
                      }
                      size="sm"
                      variant="tertiary"
                    >
                      <span aria-hidden="true">↓</span>
                    </Button>
                  </div>
                ) : (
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
                ),
              )}
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}
