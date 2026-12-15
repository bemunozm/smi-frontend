import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, screen, fireEvent } from '@testing-library/react';

import type { ShiftReportListItem } from '../types/shift';

const { reportesHook, escritorio } = vi.hoisted(() => ({
  reportesHook: vi.fn(),
  escritorio: { value: true },
}));

vi.mock('../hooks/useShiftReports', () => ({
  useShiftReports: () => reportesHook(),
  useDeleteShiftReport: () => ({ mutate: vi.fn(), isPending: false }),
  useAbrirPdfReporte: () => vi.fn(),
}));
vi.mock('../hooks/usePermissions', () => ({ usePermissions: () => ({ role: 'ADMIN', can: () => true }) }));
vi.mock('../hooks/useMediaQuery', () => ({ DESKTOP_QUERY: 'desktop', useMediaQuery: () => escritorio.value }));
vi.mock('../components/reportes/RegistroTurnoModal', () => ({ RegistroTurnoModal: () => null }));

import { ReportesView } from './ReportesView';

const reporte = (id: string, shiftDate: string): ShiftReportListItem => ({
  id,
  shiftDate,
  shiftType: 'DIURNO',
  supervisor: 'Jorge SMI',
  cardCount: 3,
  emailStatus: 'SENT',
  fileName: `${id}.pdf`,
  createdAt: `${shiftDate}T18:00:00.000Z`,
});

// Fechas fijas en el pasado: el mes más reciente con datos es el único desplegado por defecto.
const LISTA = [
  reporte('mar2', '2020-03-02'),
  reporte('mar1', '2020-03-01'),
  reporte('feb', '2020-02-27'),
  reporte('dic', '2019-12-31'),
];

beforeEach(() => {
  reportesHook.mockReturnValue({ data: LISTA, isPending: false, isError: false, error: null });
  escritorio.value = true;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ReportesView · meses', () => {
  it('separa por mes con contador, despliega el más reciente y pliega los anteriores', () => {
    render(<ReportesView />);

    const marzo = screen.getByRole('button', { name: /Marzo 2020 · 2 registros/ });
    expect(marzo.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: /Febrero 2020 · 1 registro$/ }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: /Diciembre 2019/ }).getAttribute('aria-expanded')).toBe('false');

    expect(screen.getByTestId('reporte-fila-mar1')).toBeTruthy();
    expect(screen.queryByTestId('reporte-fila-feb')).toBeNull();
    expect(screen.queryByTestId('reporte-fila-dic')).toBeNull();
  });

  it('un clic despliega un mes plegado y otro lo vuelve a plegar', () => {
    render(<ReportesView />);
    const febrero = screen.getByRole('button', { name: /Febrero 2020/ });

    fireEvent.click(febrero);
    expect(febrero.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('reporte-fila-feb')).toBeTruthy();

    fireEvent.click(febrero);
    expect(screen.queryByTestId('reporte-fila-feb')).toBeNull();
  });

  it('la vista de celular también agrupa por mes', () => {
    escritorio.value = false;
    render(<ReportesView />);
    expect(screen.getByRole('button', { name: /Marzo 2020 · 2 registros/ })).toBeTruthy();
    expect(screen.queryByTestId('reporte-fila-dic')).toBeNull();
  });
});

describe('ReportesView · envíos duplicados', () => {
  const DUP = [
    { ...reporte('nuevo', '2020-03-02'), createdAt: '2020-03-02T20:00:00.000Z' },
    { ...reporte('viejo', '2020-03-02'), createdAt: '2020-03-02T18:00:00.000Z' },
    { ...reporte('solo', '2020-03-01'), sendCount: 3 },
  ];

  it('une el mismo turno y supervisor en una fila con «N envíos» que despliega los anteriores', () => {
    reportesHook.mockReturnValue({ data: DUP, isPending: false, isError: false, error: null });
    render(<ReportesView />);

    expect(screen.getByTestId('reporte-fila-nuevo')).toBeTruthy();
    expect(screen.queryByTestId('reporte-fila-viejo')).toBeNull();
    expect(screen.getByText('3 envíos')).toBeTruthy();

    const chip = screen.getByRole('button', { name: /2 envíos/ });
    fireEvent.click(chip);
    expect(screen.getByTestId('reporte-fila-viejo')).toBeTruthy();
    fireEvent.click(chip);
    expect(screen.queryByTestId('reporte-fila-viejo')).toBeNull();
  });
});
