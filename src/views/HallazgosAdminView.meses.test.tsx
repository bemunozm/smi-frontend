import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import type { Hallazgo } from '../types/hallazgos';

const { listHook } = vi.hoisted(() => ({ listHook: vi.fn() }));

vi.mock('../hooks/usePermissions', () => ({ usePermissions: () => ({ role: 'ADMIN', can: () => true }) }));
vi.mock('../hooks/useHallazgos', () => ({
  useHallazgosList: () => listHook(),
  useActualizarHallazgo: () => ({ mutate: vi.fn(), isPending: false }),
  useEliminarHallazgo: () => ({ mutate: vi.fn(), isPending: false }),
  useCrearHallazgo: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('../hooks/useEquipment', () => ({ useEquipment: () => ({ data: [] }) }));

import { setViewport } from '../test/viewport';
import { HallazgosAdminView } from './HallazgosAdminView';

const hallazgo = (id: string, fecha: string): Hallazgo => ({
  id,
  equipoId: 'e1',
  descripcion: 'Fuga de aceite',
  prioridad: 'ALTA',
  estado: 'ABIERTO',
  fotoUrl: null,
  fecha,
  equipo: { internalCode: 'PE-004' },
});

const LISTA = [
  hallazgo('mar2', '2020-03-02T15:00:00.000Z'),
  hallazgo('mar1', '2020-03-01T15:00:00.000Z'),
  hallazgo('feb', '2020-02-20T15:00:00.000Z'),
];

const renderView = () =>
  render(
    <MemoryRouter initialEntries={['/hallazgos']}>
      <HallazgosAdminView />
    </MemoryRouter>,
  );

beforeEach(() => {
  listHook.mockReturnValue({ data: LISTA, isPending: false, isError: false, error: null });
  setViewport(true);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('HallazgosAdminView · meses', () => {
  it('agrupa por mes y pliega/despliega', () => {
    renderView();

    expect(screen.getByRole('button', { name: /Marzo 2020 · 2 registros/ }).getAttribute('aria-expanded')).toBe('true');
    const febrero = screen.getByRole('button', { name: /Febrero 2020 · 1 registro/ });
    expect(febrero.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('hallazgo-fila-feb')).toBeNull();

    fireEvent.click(febrero);
    expect(screen.getByTestId('hallazgo-fila-feb')).toBeTruthy();
    fireEvent.click(febrero);
    expect(screen.queryByTestId('hallazgo-fila-feb')).toBeNull();
  });

  it('la vista de celular también agrupa por mes', () => {
    setViewport(false);
    renderView();
    expect(screen.getByRole('button', { name: /Marzo 2020 · 2 registros/ })).toBeTruthy();
    expect(screen.getByTestId('hallazgo-fila-mar1')).toBeTruthy();
    expect(screen.queryByTestId('hallazgo-fila-feb')).toBeNull();
  });
});
