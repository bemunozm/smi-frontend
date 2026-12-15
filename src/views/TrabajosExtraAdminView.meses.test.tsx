import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, screen, fireEvent } from '@testing-library/react';

import type { TrabajoExtraordinario } from '../types/trabajosExtra';

const { listHook } = vi.hoisted(() => ({ listHook: vi.fn() }));

vi.mock('react-router-dom', () => ({ useSearchParams: () => [new URLSearchParams('')] as const }));
vi.mock('../hooks/useTrabajosExtra', () => ({
  useTrabajosExtraList: () => listHook(),
  useFolioOcupado: () => ({ ocupado: null }),
  useCrearTrabajoExtra: () => ({ mutate: vi.fn(), isPending: false }),
  useEditarTrabajoExtra: () => ({ guardar: vi.fn(), isGuardando: false }),
  useEliminarTrabajoExtra: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('../hooks/usePermissions', () => ({ usePermissions: () => ({ role: 'ADMIN', can: () => true }) }));
vi.mock('../hooks/useEquipment', () => ({ useEquipment: () => ({ data: [] }) }));
vi.mock('../hooks/useOperators', () => ({ useOperators: () => ({ data: [] }) }));
vi.mock('../hooks/useReporteDiario', () => ({ usePlantas: () => ({ data: [] }) }));

import { setViewport } from '../test/viewport';
import { TrabajosExtraAdminView } from './TrabajosExtraAdminView';

const trabajo = (id: string, fecha: string, totalHoras: number): TrabajoExtraordinario => ({
  id,
  equipoId: 'e1',
  operatorId: null,
  operador: 'P. Rojas',
  faena: 'Mina Caleta',
  turno: 'DIURNO',
  horometroInicial: 100,
  horometroFinal: 103,
  totalHoras,
  actividades: ['LIMPIEZA_CANCHA'],
  otraActividad: null,
  descripcion: 'Limpieza',
  observaciones: null,
  fecha,
  equipo: { internalCode: 'CG-002' },
});

// Mediodía UTC: el mismo día local en cualquier zona razonable.
const LISTA = [
  trabajo('mar2', '2020-03-02T15:00:00.000Z', 2),
  trabajo('mar1', '2020-03-01T15:00:00.000Z', 3),
  trabajo('feb', '2020-02-20T15:00:00.000Z', 4),
];

beforeEach(() => {
  listHook.mockReturnValue({ data: LISTA, isPending: false, isError: false, error: null });
  setViewport(true);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('TrabajosExtraAdminView · meses', () => {
  it('agrupa por mes con horas en la cabecera y pliega/despliega', () => {
    render(<TrabajosExtraAdminView />);

    const marzo = screen.getByRole('button', { name: /Marzo 2020 · 2 registros · 5 h/ });
    expect(marzo.getAttribute('aria-expanded')).toBe('true');
    const febrero = screen.getByRole('button', { name: /Febrero 2020 · 1 registro · 4 h/ });
    expect(febrero.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('trabajo-fila-feb')).toBeNull();

    fireEvent.click(febrero);
    expect(screen.getByTestId('trabajo-fila-feb')).toBeTruthy();
    fireEvent.click(febrero);
    expect(screen.queryByTestId('trabajo-fila-feb')).toBeNull();
  });

  it('la vista de celular también agrupa por mes', () => {
    setViewport(false);
    render(<TrabajosExtraAdminView />);
    expect(screen.getByRole('button', { name: /Marzo 2020 · 2 registros/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Febrero 2020 · 1 registro/ }).getAttribute('aria-expanded')).toBe('false');
  });
});
