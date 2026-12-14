import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { lineaEstadoCorreo, mapCardToTarjeta, useShiftRegister } from './useShiftRegister';
import { contextoTurno, toDateOnly } from '../lib/turno';
import { ROLES } from '../types/roles';
import type { OutboxOp } from '../offline/db';
import type { ShiftCardResponse } from '../types/shift';

// --- Mocks de las dependencias del hook -------------------------------------

let mockUser: { id: string; name: string; email: string } | null = {
  id: 'u1',
  name: 'Ana Soto',
  email: 'ana@smi.local',
};
let mockRole: (typeof ROLES)[keyof typeof ROLES] | null = ROLES.SUPERVISOR;

vi.mock('./useCurrentUser', () => ({ useCurrentUser: () => ({ user: mockUser, role: mockRole }) }));

const {
  equipmentListMock,
  operatorListMock,
  listMineMock,
  enqueueOpenCardMock,
  enqueueCloseCardMock,
  enqueueExitReportMock,
  resetPhotoMock,
} = vi.hoisted(() => ({
  equipmentListMock: vi.fn(),
  operatorListMock: vi.fn(),
  listMineMock: vi.fn(),
  enqueueOpenCardMock: vi.fn(),
  enqueueCloseCardMock: vi.fn(),
  enqueueExitReportMock: vi.fn(),
  resetPhotoMock: vi.fn(),
}));

vi.mock('../api/EquipmentAPI', () => ({ EquipmentAPI: { list: equipmentListMock } }));
vi.mock('../api/OperatorAPI', () => ({ OperatorAPI: { list: operatorListMock } }));
vi.mock('../api/ShiftCardAPI', () => ({ ShiftCardAPI: { listMine: listMineMock } }));
vi.mock('../api/ShiftReportAPI', () => ({
  ShiftReportAPI: { fileUrl: (id: string) => `/api/shift-reports/${id}/file` },
}));
vi.mock('../offline/outbox', () => ({
  enqueueOpenCard: enqueueOpenCardMock,
  enqueueCloseCard: enqueueCloseCardMock,
  enqueueExitReport: enqueueExitReportMock,
}));

// El outbox EN VIVO se controla con esta variable de módulo — cada test la
// puebla con los `OutboxOp` que necesite antes de renderizar el hook.
let mockOps: OutboxOp[] = [];
vi.mock('../offline/useOutboxOps', () => ({ useOutboxOps: () => mockOps }));

// El flujo foto→OCR→subida ya tiene sus propios tests (Flota) — acá se
// mockea entero para controlar `file`/`captureDate` sin simular una
// selección de archivo real. `upload` ya NO lo llama `useShiftRegister`
// (la subida pasa al replay) — sigue en el doble por si algún test lo
// inspecciona, pero nada lo invoca.
let mockFotoFile: File | null = null;
vi.mock('../lib/usePhotoCaptureFlow', () => ({
  usePhotoCaptureFlow: () => ({
    file: mockFotoFile,
    isReadingPhoto: false,
    captureDate: null,
    ocr: null,
    handleSelectPhoto: vi.fn(),
    handleClearPhoto: vi.fn(),
    resetPhoto: resetPhotoMock,
  }),
}));

vi.mock('@heroui/react', () => ({ toast: { danger: vi.fn(), success: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  mockUser = { id: 'u1', name: 'Ana Soto', email: 'ana@smi.local' };
  mockRole = ROLES.SUPERVISOR;
  mockFotoFile = null;
  mockOps = [];
  window.localStorage.clear();
});

const EQUIPO: {
  id: string;
  internalCode: string;
  type: string;
  status: string;
  currentHourmeter: number | null;
  openShift: { supervisorName: string | null } | null;
} = {
  id: 'eq_1',
  internalCode: 'EX-005',
  type: 'Excavadora',
  status: 'OPERATIONAL',
  currentHourmeter: 4218.7,
  openShift: null,
};

const CARD_ABIERTA_ACTUAL: ShiftCardResponse = {
  id: 'c1',
  equipoId: 'eq_1',
  equipo: { internalCode: 'EX-005', type: 'Excavadora', controlUnit: 'HOURS' },
  operatorId: 'op_1',
  operatorName: 'Patricio Rojas',
  supervisorId: 'u1',
  supervisorName: 'Ana Soto',
  shift: { id: 'sh_1', date: '2026-09-24', type: 'DIURNO', exitReports: [] },
  valorInicial: 100,
  valorFinal: null,
  horasMaquina: null,
  fuelLiters: null,
  pumpPhotoUrl: null,
  observaciones: null,
  adBlue: false,
  adBlueLiters: null,
  belowPreviousReading: false,
  fecha: '2026-09-24T09:00:00.000Z',
  fechaSalida: null,
  createdAt: '2026-09-24T09:00:00.000Z',
  closedAt: null,
};

function withQueryClient() {
  const queryClient = new QueryClient();
  return {
    queryClient,
    Wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  };
}

function mockApis({
  equipos = [EQUIPO],
  operadores = [{ id: 'op_1', name: 'Patricio Rojas', rut: null, isActive: true, createdAt: '', updatedAt: '' }],
  tarjetas = [] as ShiftCardResponse[],
} = {}) {
  equipmentListMock.mockResolvedValue(equipos);
  operatorListMock.mockResolvedValue(operadores);
  listMineMock.mockResolvedValue(tarjetas);
}

function openOp(overrides: Partial<OutboxOp> = {}): OutboxOp {
  return {
    id: 'pend-open-1',
    type: 'openCard',
    v: 1,
    userId: 'u1',
    status: 'pending',
    attempts: 0,
    createdAt: Date.now(),
    seq: Date.now(),
    updatedAt: Date.now(),
    payload: {
      id: 'pend-open-1',
      equipoId: 'eq_1',
      operatorId: 'op_1',
      valorInicial: 4300,
      shiftDate: '2026-09-24',
      shiftType: 'DIURNO',
      capturedAt: '2026-09-24T09:30:00.000Z',
    },
    ...overrides,
  } as OutboxOp;
}

function closeOp(cardId: string, overrides: Partial<OutboxOp> = {}): OutboxOp {
  return {
    id: 'pend-close-1',
    type: 'closeCard',
    v: 1,
    userId: 'u1',
    status: 'pending_upload',
    attempts: 0,
    photoId: 'pend-close-1',
    createdAt: Date.now(),
    seq: Date.now(),
    updatedAt: Date.now(),
    payload: {
      cardId,
      input: { closeClientId: 'pend-close-1', valorFinal: 130, fuelLiters: 20, capturedAt: '2026-09-24T16:00:00.000Z' },
    },
    ...overrides,
  } as OutboxOp;
}

function registerClosedOp(overrides: Partial<OutboxOp> = {}): OutboxOp {
  return {
    id: 'pend-closed-1',
    type: 'registerClosedCard',
    v: 1,
    userId: 'u1',
    status: 'pending_upload',
    attempts: 0,
    photoId: 'pend-closed-1',
    createdAt: Date.now(),
    seq: Date.now(),
    updatedAt: Date.now(),
    payload: {
      id: 'pend-closed-1',
      equipoId: 'eq_1',
      operatorId: 'op_1',
      valorInicial: 1000,
      valorFinal: 1010,
      shiftDate: '2026-09-22',
      shiftType: 'DIURNO',
      capturedAt: '2026-09-24T09:30:00.000Z',
      closeClientId: 'pend-closed-1-cc',
      fuelLiters: 60,
    },
    ...overrides,
  } as OutboxOp;
}

// --- mapCardToTarjeta --------------------------------------------------------

describe('mapCardToTarjeta', () => {
  const ctx = contextoTurno(new Date(2026, 8, 24, 10, 0)); // DIURNO, 2026-09-24

  it('una tarjeta del shift/tipo del ctx cae en el grupo "actual"', () => {
    const t = mapCardToTarjeta(CARD_ABIERTA_ACTUAL, ctx);
    expect(t.grupo).toBe('actual');
    expect(t.estado).toBe('curso');
    expect(t.arrastrada).toBe(false);
  });

  it('sin `shift` (dato legacy), cae en "anterior" — nunca puede ser "actual"', () => {
    const sinShift: ShiftCardResponse = { ...CARD_ABIERTA_ACTUAL, shift: null };
    expect(mapCardToTarjeta(sinShift, ctx).grupo).toBe('anterior');
  });

  it('sin supervisorName (dato legacy), cae a "Sin identificar"', () => {
    const sinSupervisor: ShiftCardResponse = { ...CARD_ABIERTA_ACTUAL, supervisorName: null };
    expect(mapCardToTarjeta(sinSupervisor, ctx).supervisor).toBe('Sin identificar');
  });
});

// --- lineaEstadoCorreo ---------------------------------------------------------

describe('lineaEstadoCorreo', () => {
  it.each([
    ['SENT', 'Aviso y PDF enviados por correo a la administración'],
    ['PENDING', 'Enviando correo…'],
    ['SKIPPED', 'Aviso enviado en el sistema; el correo no está configurado'],
    ['FAILED', 'Aviso enviado en el sistema; el correo falló'],
    ['ALGO_NUEVO', 'Aviso enviado en el sistema.'],
  ])('%s → %s', (status, esperado) => {
    expect(lineaEstadoCorreo(status)).toBe(esperado);
  });
});

// --- useShiftRegister (integración) -----------------------------------------

describe('useShiftRegister', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 8, 24, 10, 0)); // DIURNO, 2026-09-24
  });

  describe('modo "registrar un turno pasado"', () => {
    const EQUIPO_TALLER = { ...EQUIPO, id: 'eq_2', internalCode: 'BD-001', status: 'IN_WORKSHOP' };

    it('elegirTurnoPasado fija el ctx al par elegido y volverTurnoActual lo limpia', async () => {
      mockApis();
      const { Wrapper } = withQueryClient();
      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
      await waitFor(() => expect(result.current.disponibles).toHaveLength(1));

      act(() => result.current.elegirTurnoPasado(new Date(2026, 8, 22), 'NOCTURNO'));
      expect(result.current.turnoSeleccion).toBe('pasado');
      expect(toDateOnly(result.current.ctx.fecha)).toBe('2026-09-22');
      expect(result.current.ctx.turno).toBe('NOCTURNO');
      expect(result.current.esDiaPasado).toBe(true);

      act(() => result.current.volverTurnoActual());
      expect(result.current.turnoSeleccion).toBe('reloj');
      expect(toDateOnly(result.current.ctx.fecha)).toBe('2026-09-24');
    });

    it('elegirTurnoPasado ignora el turno vigente (no-op)', async () => {
      mockApis();
      const { Wrapper } = withQueryClient();
      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
      await waitFor(() => expect(result.current.disponibles).toHaveLength(1));

      act(() => result.current.elegirTurnoPasado(new Date(2026, 8, 24), 'DIURNO'));
      expect(result.current.turnoSeleccion).toBe('reloj');
    });

    it('en un día pasado, los equipos no operativos entran en disponibles', async () => {
      mockApis({ equipos: [EQUIPO, EQUIPO_TALLER] });
      const { Wrapper } = withQueryClient();
      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
      await waitFor(() => expect(result.current.disponibles).toHaveLength(1));

      act(() => result.current.elegirTurnoPasado(new Date(2026, 8, 22), 'DIURNO'));

      await waitFor(() => expect(result.current.disponibles).toHaveLength(2));
      expect(result.current.esDiaPasado).toBe(true);
    });

    it('en un día pasado, un equipo con tarjeta abierta HOY también entra en disponibles', async () => {
      const EQUIPO_EN_USO = {
        ...EQUIPO,
        id: 'eq_3',
        internalCode: 'CF-002',
        openShift: { supervisorName: 'Otro Supervisor' },
      };
      mockApis({ equipos: [EQUIPO, EQUIPO_EN_USO] });
      const { Wrapper } = withQueryClient();
      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
      // Hoy: el equipo en uso queda fuera, como siempre.
      await waitFor(() => expect(result.current.disponibles).toHaveLength(1));

      act(() => result.current.elegirTurnoPasado(new Date(2026, 8, 22), 'DIURNO'));

      await waitFor(() => expect(result.current.disponibles).toHaveLength(2));
      expect(result.current.disponibles.map((e) => e.id)).toContain('eq_3');
    });

    it('una op registerClosedCard pendiente de un día pasado NO altera los disponibles de hoy', async () => {
      mockOps = [registerClosedOp()];
      mockApis();
      const { Wrapper } = withQueryClient();
      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.disponibles).toHaveLength(1));
      expect(result.current.disponibles[0]!.id).toBe('eq_1');
    });

    it('una op registerClosedCard pendiente aparece como tarjeta cerrada en el ctx de su día', async () => {
      mockOps = [registerClosedOp()];
      mockApis();
      const { Wrapper } = withQueryClient();
      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
      await waitFor(() => expect(result.current.disponibles).toHaveLength(1));

      act(() => result.current.elegirTurnoPasado(new Date(2026, 8, 22), 'DIURNO'));

      await waitFor(() => {
        const cerrada = result.current.cerradas.find((t) => t.id === 'pend-closed-1');
        expect(cerrada).toBeTruthy();
        expect(cerrada).toMatchObject({
          estado: 'cerrada',
          sinSincronizar: true,
          grupo: 'actual',
          inicial: 1000,
          final: 1010,
          litros: 60,
          equipo: 'EX-005',
        });
      });
    });

    it('en el DIURNO de hoy ya pasado (reloj NOCTURNO), los no operativos siguen fuera', async () => {
      vi.setSystemTime(new Date(2026, 8, 24, 21, 0)); // NOCTURNO del 24-09
      mockApis({ equipos: [EQUIPO, EQUIPO_TALLER] });
      const { Wrapper } = withQueryClient();
      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
      await waitFor(() => expect(result.current.disponibles).toHaveLength(1));

      act(() => result.current.elegirTurnoPasado(new Date(2026, 8, 24), 'DIURNO'));

      expect(result.current.turnoSeleccion).toBe('pasado');
      expect(result.current.esDiaPasado).toBe(false);
      expect(result.current.disponibles).toHaveLength(1);
    });
  });

  it('abrir() SIEMPRE encola vía enqueueOpenCard (online u offline, un único camino) con un uuid nuevo', async () => {
    mockApis();
    enqueueOpenCardMock.mockResolvedValueOnce(undefined);
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.disponibles).toHaveLength(1));
    act(() => {
      result.current.setApertura((a) => ({ ...a, equipoId: 'eq_1', operatorId: 'op_1', horometro: '4300' }));
    });
    await waitFor(() => expect(result.current.equipoElegido?.id).toBe('eq_1'));

    act(() => result.current.abrir());

    await waitFor(() => expect(enqueueOpenCardMock).toHaveBeenCalledTimes(1));
    const [userId, payload] = enqueueOpenCardMock.mock.calls[0]!;
    expect(userId).toBe('u1');
    expect(payload.equipoId).toBe('eq_1');
    expect(payload.operatorId).toBe('op_1');
    expect(payload.valorInicial).toBe(4300);
    expect(payload.shiftDate).toBe('2026-09-24');
    expect(payload.shiftType).toBe('DIURNO');
    expect(payload.id).toMatch(/^[0-9a-f-]{36}$/i);
    // Tras abrir, el selector vuelve a quedar sin equipo (no salta al primero).
    await waitFor(() => expect(result.current.apertura.equipoId).toBe(''));
    expect(result.current.equipoElegido).toBeUndefined();
  });

  describe('horómetro inicial de la apertura', () => {
    async function conEquipo(horometro: string) {
      mockApis();
      const { Wrapper } = withQueryClient();
      const hook = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
      await waitFor(() => expect(hook.result.current.disponibles).toHaveLength(1));
      act(() => {
        hook.result.current.setApertura((a) => ({ ...a, equipoId: 'eq_1', operatorId: 'op_1', horometro }));
      });
      await waitFor(() => expect(hook.result.current.equipoElegido?.id).toBe('eq_1'));
      return hook.result;
    }

    it('vacío conserva la última lectura del equipo', async () => {
      const result = await conEquipo('');
      expect(result.current.valorInicialApertura).toBe(4218.7);
      expect(result.current.horometroInvalido).toBe(false);
    });

    it('un texto que no es un número es un error y NO cae a la última lectura', async () => {
      const result = await conEquipo('2.130.5');
      expect(result.current.horometroInvalido).toBe(true);
      expect(result.current.valorInicialApertura).toBeNull();
    });

    it('menor que la última lectura avisa (bajoUltimaLectura), pero el valor sigue siendo válido', async () => {
      const result = await conEquipo('2.130');
      expect(result.current.valorInicialApertura).toBe(2.13);
      expect(result.current.bajoUltimaLectura).toBe(true);
      expect(result.current.horometroInvalido).toBe(false);
    });

    it('igual o mayor que la última lectura no avisa', async () => {
      expect((await conEquipo('4218,7')).current.bajoUltimaLectura).toBe(false);
      expect((await conEquipo('4300')).current.bajoUltimaLectura).toBe(false);
    });
  });

  it('no preselecciona equipo: sin elegir uno no hay equipo ni valor, y abrir() no hace nada', async () => {
    mockApis();
    const { Wrapper } = withQueryClient();
    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.disponibles).toHaveLength(1));
    act(() => result.current.setApertura((a) => ({ ...a, operatorId: 'op_1' })));
    expect(result.current.equipoElegido).toBeUndefined();
    expect(result.current.valorInicialApertura).toBeNull();

    act(() => result.current.abrir());
    expect(enqueueOpenCardMock).not.toHaveBeenCalled();
  });

  it('abrir() no hace nada sin operador elegido (guardia silenciosa)', async () => {
    mockApis();
    const { Wrapper } = withQueryClient();
    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.disponibles).toHaveLength(1));
    act(() => result.current.abrir());

    expect(enqueueOpenCardMock).not.toHaveBeenCalled();
  });

  it('cerrar() encola vía enqueueCloseCard (SIN subir la foto en la vista) y resetea el formulario', async () => {
    mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
    mockFotoFile = new File(['x'], 'surtidor.jpg', { type: 'image/jpeg' });
    enqueueCloseCardMock.mockResolvedValueOnce(undefined);
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
    act(() => result.current.abrirCierre('c1'));
    await waitFor(() => expect(result.current.cerrando?.id).toBe('c1'));

    act(() => result.current.setCierre((c) => ({ ...c, final: '130', litros: '20' })));
    await waitFor(() => expect(result.current.finalNum).toBe(130));

    await act(async () => {
      await result.current.cerrar();
    });

    expect(enqueueCloseCardMock).toHaveBeenCalledTimes(1);
    const [userId, cardId, input, file] = enqueueCloseCardMock.mock.calls[0]!;
    expect(userId).toBe('u1');
    expect(cardId).toBe('c1');
    expect(input.valorFinal).toBe(130);
    expect(input.fuelLiters).toBe(20);
    expect(input.closeClientId).toMatch(/^[0-9a-f-]{36}$/i);
    expect('tmpPhotoKey' in input).toBe(false);
    expect(file).toBe(mockFotoFile);
    expect(result.current.cerrandoId).toBeNull();
    expect(resetPhotoMock).toHaveBeenCalled();
  });

  describe('AdBlue al cerrar', () => {
    const prepararCierre = async () => {
      mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
      mockFotoFile = new File(['x'], 'surtidor.jpg', { type: 'image/jpeg' });
      enqueueCloseCardMock.mockResolvedValue(undefined);
      const { Wrapper } = withQueryClient();
      const hook = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
      await waitFor(() => expect(hook.result.current.abiertasActual).toHaveLength(1));
      act(() => hook.result.current.abrirCierre('c1'));
      await waitFor(() => expect(hook.result.current.cerrando?.id).toBe('c1'));
      return hook;
    };

    it('sin AdBlue: manda adBlue:false y ningún litro de AdBlue', async () => {
      const { result } = await prepararCierre();
      act(() => result.current.setCierre((c) => ({ ...c, final: '130', litros: '20' })));
      await waitFor(() => expect(result.current.finalNum).toBe(130));

      await act(async () => {
        await result.current.cerrar();
      });

      const input = enqueueCloseCardMock.mock.calls[0]![2];
      expect(input.adBlue).toBe(false);
      expect('adBlueLiters' in input).toBe(false);
    });

    it('litros: 1.000 cierra, 1.001 lo bloquea con el tope de pesados', async () => {
      const { result } = await prepararCierre();
      act(() => result.current.setCierre((c) => ({ ...c, final: '130', litros: '1000' })));
      await waitFor(() => expect(result.current.finalNum).toBe(130));
      expect(result.current.litrosError).toBeNull();

      act(() => result.current.setCierre((c) => ({ ...c, litros: '1001' })));
      await waitFor(() => expect(result.current.litrosError).toMatch(/más de lo que carga un equipo/));
    });

    it('con AdBlue: manda adBlue:true y los litros', async () => {
      const { result } = await prepararCierre();
      act(() =>
        result.current.setCierre((c) => ({ ...c, final: '130', litros: '20', adBlue: true, adBlueLitros: '12,5' })),
      );
      await waitFor(() => expect(result.current.adBlueCierre.litros).toBe(12.5));

      await act(async () => {
        await result.current.cerrar();
      });

      const input = enqueueCloseCardMock.mock.calls[0]![2];
      expect(input.adBlue).toBe(true);
      expect(input.adBlueLiters).toBe(12.5);
    });

    it('AdBlue marcado sin litros, en 0 o sobre 1000 L: no cierra', async () => {
      const { result } = await prepararCierre();

      for (const litros of ['', '0', '1001']) {
        act(() =>
          result.current.setCierre((c) => ({ ...c, final: '130', litros: '20', adBlue: true, adBlueLitros: litros })),
        );
        await waitFor(() => expect(result.current.adBlueIncompletoCierre).toBe(true));
        await act(async () => {
          await result.current.cerrar();
        });
      }

      expect(enqueueCloseCardMock).not.toHaveBeenCalled();
    });

    it('más de 30 L avisa pero NO bloquea el cierre', async () => {
      const { result } = await prepararCierre();
      act(() =>
        result.current.setCierre((c) => ({ ...c, final: '130', litros: '20', adBlue: true, adBlueLitros: '45' })),
      );
      await waitFor(() => expect(result.current.adBlueCierre.aviso).toContain('30 L'));
      expect(result.current.adBlueIncompletoCierre).toBe(false);

      await act(async () => {
        await result.current.cerrar();
      });

      expect(enqueueCloseCardMock.mock.calls[0]![2].adBlueLiters).toBe(45);
    });
  });

  it('cerrar() con litros y sin foto no hace nada (guardia silenciosa)', async () => {
    mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
    mockFotoFile = null;
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
    act(() => result.current.abrirCierre('c1'));
    act(() => result.current.setCierre((c) => ({ ...c, final: '130', litros: '40' })));
    expect(result.current.fotoRequerida).toBe(true);

    await act(async () => {
      await result.current.cerrar();
    });

    expect(enqueueCloseCardMock).not.toHaveBeenCalled();
  });

  it('sin combustible no cierra hasta escribir el motivo', async () => {
    mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
    mockFotoFile = null;
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
    act(() => result.current.abrirCierre('c1'));
    act(() => result.current.setCierre((c) => ({ ...c, final: '130', motivoSinCarga: '   ' })));
    expect(result.current.motivoRequerido).toBe(true);
    expect(result.current.faltaMotivo).toBe(true);

    await act(async () => {
      await result.current.cerrar();
    });

    expect(enqueueCloseCardMock).not.toHaveBeenCalled();
  });

  it('con litros no pide motivo ni lo manda', async () => {
    mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
    act(() => result.current.abrirCierre('c1'));
    act(() => result.current.setCierre((c) => ({ ...c, final: '130', litros: '40', motivoSinCarga: 'Corte de luz' })));
    expect(result.current.motivoRequerido).toBe(false);
    expect(result.current.faltaMotivo).toBe(false);
  });

  it('sin combustible (corte de luz) cierra sin foto: 0 L y sin archivo', async () => {
    mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
    mockFotoFile = null;
    enqueueCloseCardMock.mockResolvedValueOnce(undefined);
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
    act(() => result.current.abrirCierre('c1'));
    act(() => result.current.setCierre((c) => ({ ...c, final: '130', motivoSinCarga: '  Corte de luz ' })));
    expect(result.current.fotoRequerida).toBe(false);

    await act(async () => {
      await result.current.cerrar();
    });

    const [, cardId, input, foto] = enqueueCloseCardMock.mock.calls[0]!;
    expect(cardId).toBe('c1');
    expect(input).toMatchObject({ valorFinal: 130, fuelLiters: 0, noFuelReason: 'Corte de luz' });
    expect(foto).toBeNull();
  });

  it('veTodo es true solo para ADMIN', async () => {
    mockApis();
    mockRole = ROLES.ADMIN;
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.veTodo).toBe(true));
  });

  describe('proyección offline-first (outbox)', () => {
    it('una apertura pendiente aparece como tarjeta sintética "curso" con sinSincronizar', async () => {
      mockApis();
      mockOps = [openOp()];
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
      const t = result.current.abiertasActual[0]!;
      expect(t.id).toBe('pend-open-1');
      expect(t.estado).toBe('curso');
      expect(t.sinSincronizar).toBe(true);
      expect(t.equipo).toBe('EX-005');
      expect(t.operador).toBe('Patricio Rojas');
      expect(t.inicial).toBe(4300);
    });

    it('un cierre pendiente superpone una tarjeta del SERVIDOR (estado cerrada, sinSincronizar)', async () => {
      mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
      mockOps = [closeOp('c1')];
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.cerradas).toHaveLength(1));
      const t = result.current.cerradas[0]!;
      expect(t.id).toBe('c1');
      expect(t.final).toBe(130);
      expect(t.litros).toBe(20);
      expect(t.sinSincronizar).toBe(true);
      expect(result.current.abiertasActual).toHaveLength(0);
    });

    it('el servidor gana: una apertura pendiente cuyo id YA tiene tarjeta de servidor se ignora (evita duplicado)', async () => {
      mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
      mockOps = [openOp({ id: 'c1' })];
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
      expect(result.current.abiertasActual[0]!.sinSincronizar).toBeUndefined();
    });

    it('disponibles excluye el equipo de una apertura pendiente propia', async () => {
      mockApis();
      mockOps = [openOp()]; // equipoId: eq_1, el único equipo
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
      expect(result.current.disponibles).toHaveLength(0);
    });

    it('disponibles LIBERA el equipo de una tarjeta con un cierre pendiente (FIFO garantiza el orden)', async () => {
      const ocupado = { ...EQUIPO, id: 'eq_1', openShift: { supervisorName: 'Ana Soto' } };
      mockApis({ equipos: [ocupado], tarjetas: [CARD_ABIERTA_ACTUAL] });
      mockOps = [closeOp('c1')];
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.cerradas).toHaveLength(1));
      expect(result.current.disponibles.map((e) => e.id)).toEqual(['eq_1']);
    });

    describe('hint de equipos ocupados por otro supervisor', () => {
      const ocupado = (id: string, code: string, supervisorName: string, fecha: string) => ({
        ...EQUIPO,
        id,
        internalCode: code,
        openShift: {
          id: `card_${id}`,
          valorInicial: 100,
          operador: 'Op',
          operatorId: null,
          turno: 'NOCTURNO',
          fecha,
          supervisorName,
          shiftId: null,
        },
      });

      it('dice quién y desde cuándo, agrupado por supervisor, y qué hacer si es de un turno terminado', async () => {
        mockApis({
          equipos: [
            ocupado('eq_3', 'SEM 03', 'Johan Ibaceta', '2020-12-14T00:51:00.000Z'),
            ocupado('eq_6', 'SEM 06', 'Johan Ibaceta', '2020-12-14T00:51:00.000Z'),
          ],
        });
        const { Wrapper } = withQueryClient();

        const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

        await waitFor(() => expect(result.current.equipoHint).toContain('SEM 03 y SEM 06 están ocupados por Johan Ibaceta desde'));
        expect(result.current.equipoHint).toContain('pídele a ese supervisor que abra la app con internet');
      });

      it('un equipo ocupado en el turno que corre no lleva la sugerencia', async () => {
        mockApis({ equipos: [ocupado('eq_3', 'SEM 03', 'Ana Soto', new Date().toISOString())] });
        const { Wrapper } = withQueryClient();

        const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

        await waitFor(() => expect(result.current.equipoHint).toContain('SEM 03 está ocupado por Ana Soto desde'));
        expect(result.current.equipoHint).not.toContain('pídele');
      });
    });

    describe('cierre RECHAZADO por el servidor (needs_attention)', () => {
      const rechazado = () =>
        closeOp('c1', {
          status: 'needs_attention',
          lastError: { code: 'ALREADY_CLOSED', status: 409, message: 'La tarjeta ya fue cerrada.' },
        });

      it('la tarjeta sigue en curso (no se pinta cerrada) y lleva el motivo', async () => {
        mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
        mockOps = [rechazado()];
        const { Wrapper } = withQueryClient();

        const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

        await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
        const t = result.current.abiertasActual[0]!;
        expect(t.estado).toBe('curso');
        expect(t.cierreRequiereAtencion).toBe(true);
        expect(t.cierreError).toBe('La tarjeta ya fue cerrada.');
        expect(result.current.cerradas).toHaveLength(0);
      });

      it('no ofrece cerrarla de nuevo: manda a Sincronización con el motivo', async () => {
        mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
        mockOps = [rechazado()];
        const { Wrapper } = withQueryClient();

        const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

        await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
        const motivo = result.current.motivoSinCierre(result.current.abiertasActual[0]!);
        expect(motivo).toContain('no se pudo enviar (La tarjeta ya fue cerrada)');
        expect(motivo).toContain('Sincronización');
      });

      it('NO libera el equipo: para el servidor sigue ocupado', async () => {
        const ocupado = { ...EQUIPO, id: 'eq_1', openShift: { supervisorName: 'Ana Soto' } };
        mockApis({ equipos: [ocupado], tarjetas: [CARD_ABIERTA_ACTUAL] });
        mockOps = [rechazado()];
        const { Wrapper } = withQueryClient();

        const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

        await waitFor(() => expect(result.current.abiertasActual).toHaveLength(1));
        expect(result.current.disponibles).toHaveLength(0);
      });
    });
  });

  describe('reporte de salida (conectado al outbox)', () => {
    it('sin nada, es "sin-enviar"', async () => {
      mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.enCurso).toHaveLength(1));
      expect(result.current.reporteEstado).toBe('sin-enviar');
    });

    it('enviarReporte() encola vía enqueueExitReport con los ids de enCurso', async () => {
      mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
      enqueueExitReportMock.mockResolvedValueOnce(undefined);
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
      await waitFor(() => expect(result.current.enCurso).toHaveLength(1));

      act(() => result.current.enviarReporte());

      await waitFor(() => expect(enqueueExitReportMock).toHaveBeenCalledTimes(1));
      const [userId, payload] = enqueueExitReportMock.mock.calls[0]!;
      expect(userId).toBe('u1');
      expect(payload.cardIds).toEqual(['c1']);
      expect(payload.shiftDate).toBe('2026-09-24');
      expect(payload.shiftType).toBe('DIURNO');
      expect(payload.id).toMatch(/^[0-9a-f-]{36}$/i);
    });

    /**
     * Doble-toque: sin el guard, dos toques
     * antes de que `liveQuery` alcance a reflejar el primer encolado
     * generaban DOS operaciones con uuids distintos — dos PDF, dos rondas
     * de correo.
     */
    it('un segundo toque mientras el primero sigue en vuelo (isEnviandoReporte) NO duplica la operación', async () => {
      mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
      let resolveEnqueue: () => void = () => {};
      enqueueExitReportMock.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveEnqueue = resolve;
          }),
      );
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
      await waitFor(() => expect(result.current.enCurso).toHaveLength(1));

      // Primer toque: queda "en vuelo" (el mock todavía no resuelve).
      act(() => result.current.enviarReporte());
      await waitFor(() => expect(result.current.isEnviandoReporte).toBe(true));

      // Segundo toque MIENTRAS el primero sigue en vuelo — el guard debe
      // cortarlo antes de llamar a `enqueueExitReport` de nuevo (si no,
      // el mock por defecto de la segunda llamada no devuelve una promesa
      // y el `.catch()` de adentro explota).
      act(() => result.current.enviarReporte());
      expect(enqueueExitReportMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveEnqueue();
        await Promise.resolve();
      });
      await waitFor(() => expect(result.current.isEnviandoReporte).toBe(false));
    });

    it('con una operación sendExitReport pendiente del turno actual, es "en-cola"', async () => {
      mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
      mockOps = [
        {
          id: 'rep-1',
          type: 'sendExitReport',
          v: 1,
          userId: 'u1',
          status: 'pending',
          attempts: 0,
          createdAt: Date.now(),
          seq: Date.now(),
          updatedAt: Date.now(),
          payload: {
            id: 'rep-1',
            shiftDate: '2026-09-24',
            shiftType: 'DIURNO',
            cardIds: ['c1'],
            requestedAt: '2026-09-24T20:00:00.000Z',
          },
        } as OutboxOp,
      ];
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.reporteEstado).toBe('en-cola'));

      // Ya hay una operación de reporte para ESTE turno — `enviarReporte()`
      // no debe encolar una segunda (mismo bug del doble-toque, pero vía la
      // proyección del outbox en vez del estado local).
      act(() => result.current.enviarReporte());
      expect(enqueueExitReportMock).not.toHaveBeenCalled();
    });

    it('con esa operación en needs_attention, es "requiere-atencion" y expone el error', async () => {
      mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
      mockOps = [
        {
          id: 'rep-1',
          type: 'sendExitReport',
          v: 1,
          userId: 'u1',
          status: 'needs_attention',
          attempts: 1,
          lastError: { message: 'SHIFT_NOT_FOUND', code: 'SHIFT_NOT_FOUND' },
          createdAt: Date.now(),
          seq: Date.now(),
          updatedAt: Date.now(),
          payload: {
            id: 'rep-1',
            shiftDate: '2026-09-24',
            shiftType: 'DIURNO',
            cardIds: ['c1'],
            requestedAt: '2026-09-24T20:00:00.000Z',
          },
        } as OutboxOp,
      ];
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.reporteEstado).toBe('requiere-atencion'));
      expect(result.current.reporteError?.message).toBe('SHIFT_NOT_FOUND');
    });

    it('con `shift.exitReports` del servidor para el turno actual, es "enviado" y no puede reenviar si todo va en el reporte', async () => {
      // El reporte se pidió DESPUÉS de abrir la tarjeta (09:00): la cubre.
      const conReporte: ShiftCardResponse = {
        ...CARD_ABIERTA_ACTUAL,
        shift: {
          ...CARD_ABIERTA_ACTUAL.shift!,
          exitReports: [{ id: 'rep-1', requestedAt: '2026-09-24T09:10:00.000Z', cardCount: 1, emailStatus: 'SENT' }],
        },
      };
      mockApis({ tarjetas: [conReporte] });
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.reporteEstado).toBe('enviado'));
      expect(result.current.reporteUltimo?.id).toBe('rep-1');
      expect(result.current.reportePuedeReenviar).toBe(false);
      expect(result.current.motivoSinCierre(result.current.enCurso[0]!)).toBeNull();
      expect(result.current.reporteUrl('rep-1')).toBe('/api/shift-reports/rep-1/file');
    });

    it('el reporte se lee de cualquier tarjeta del turno: una camioneta más reciente sin la copia al día no lo vuelve «sin enviar»', async () => {
      const reporte = { id: 'rep-1', requestedAt: '2026-09-24T09:10:00.000Z', cardCount: 1, emailStatus: 'SENT' as const };
      // La camioneta va primero (la más reciente) y su copia del turno no trae el reporte.
      const camioneta: ShiftCardResponse = {
        ...CARD_ABIERTA_ACTUAL,
        id: 'cam-1',
        equipoId: 'eq_cam',
        equipo: { internalCode: 'CM-001', type: 'Camioneta', controlUnit: 'KM', equipmentClass: 'LIGHT' },
        fecha: '2026-09-24T09:30:00.000Z',
      };
      const pesado: ShiftCardResponse = {
        ...CARD_ABIERTA_ACTUAL,
        shift: { ...CARD_ABIERTA_ACTUAL.shift!, exitReports: [reporte] },
      };
      mockApis({ tarjetas: [camioneta, pesado] });
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.reporteEstado).toBe('enviado'));
      expect(result.current.reporteUltimo?.id).toBe('rep-1');
    });

    it('"enviado" pero con MÁS equipos en curso que `cardCount` del último reporte: puede reenviar', async () => {
      const otraTarjeta: ShiftCardResponse = { ...CARD_ABIERTA_ACTUAL, id: 'c2', equipoId: 'eq_2' };
      const conReporte: ShiftCardResponse = {
        ...CARD_ABIERTA_ACTUAL,
        shift: {
          ...CARD_ABIERTA_ACTUAL.shift!,
          exitReports: [{ id: 'rep-1', requestedAt: '2026-09-24T08:00:00.000Z', cardCount: 1, emailStatus: 'SENT' }],
        },
      };
      const otraConMismoShift: ShiftCardResponse = { ...otraTarjeta, shift: conReporte.shift };
      mockApis({ tarjetas: [conReporte, otraConMismoShift] });
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.enCurso).toHaveLength(2));
      expect(result.current.reportePuedeReenviar).toBe(true);
    });

    it('sin reporte enviado, el pesado del turno no se puede cerrar (el reporte es obligatorio)', async () => {
      mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.enCurso).toHaveLength(1));
      expect(result.current.reporteEstado).toBe('sin-enviar');
      expect(result.current.motivoSinCierre(result.current.enCurso[0]!)).toMatch(/Primero envía el reporte de salida/);
    });

    it('un pesado abierto DESPUÉS del reporte enviado pide reenviarlo antes de cerrarlo', async () => {
      const conReporte: ShiftCardResponse = {
        ...CARD_ABIERTA_ACTUAL,
        shift: {
          ...CARD_ABIERTA_ACTUAL.shift!,
          exitReports: [{ id: 'rep-1', requestedAt: '2026-09-24T08:30:00.000Z', cardCount: 1, emailStatus: 'SENT' }],
        },
      };
      mockApis({ tarjetas: [conReporte] });
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.reporteEstado).toBe('enviado'));
      expect(result.current.reportePuedeReenviar).toBe(true);
      expect(result.current.motivoSinCierre(result.current.enCurso[0]!)).toMatch(/reenvíalo antes de cerrarlo/);
    });

    it('con el reporte en cola (sin señal) que incluye la tarjeta, ya se puede cerrar', async () => {
      mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
      mockOps = [
        {
          id: 'rep-1',
          type: 'sendExitReport',
          v: 1,
          userId: 'u1',
          status: 'pending',
          attempts: 0,
          createdAt: Date.now(),
          seq: Date.now(),
          updatedAt: Date.now(),
          payload: {
            id: 'rep-1',
            shiftDate: '2026-09-24',
            shiftType: 'DIURNO',
            cardIds: ['c1'],
            requestedAt: '2026-09-24T09:10:00.000Z',
          },
        } as OutboxOp,
      ];
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.reporteEstado).toBe('en-cola'));
      expect(result.current.motivoSinCierre(result.current.enCurso[0]!)).toBeNull();
    });

    it('"enviado" sin tarjetas en curso (todas cerradas, p. ej. turno pasado): NO ofrece reenviar', async () => {
      // `enviarReporte()` no tendría qué mandar (manda los ids de `enCurso`):
      // antes el botón aparecía como «Reenviar con 0 equipos» y no hacía nada.
      const cerradaConReporte: ShiftCardResponse = {
        ...CARD_ABIERTA_ACTUAL,
        valorFinal: 130,
        horasMaquina: 30,
        closedAt: '2026-09-24T16:00:00.000Z',
        shift: {
          ...CARD_ABIERTA_ACTUAL.shift!,
          exitReports: [{ id: 'rep-1', requestedAt: '2026-09-24T08:00:00.000Z', cardCount: 2, emailStatus: 'SENT' }],
        },
      };
      mockApis({ tarjetas: [cerradaConReporte] });
      const { Wrapper } = withQueryClient();

      const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.reporteEstado).toBe('enviado'));
      expect(result.current.enCurso).toHaveLength(0);
      expect(result.current.reportePuedeReenviar).toBe(false);
    });
  });
});

describe('useShiftRegister — AdBlue y ediciones pendientes en la proyección', () => {
  const CERRADA_SERVIDOR: ShiftCardResponse = {
    ...CARD_ABIERTA_ACTUAL,
    valorFinal: 130,
    horasMaquina: 30,
    fuelLiters: 20,
    adBlue: true,
    adBlueLiters: 12,
    closedAt: '2026-09-24T16:00:00.000Z',
  };

  function ediciones(body: Record<string, unknown>, overrides: Partial<OutboxOp> = {}): OutboxOp {
    return {
      id: 'w-1',
      type: 'httpWrite',
      v: 1,
      userId: 'u1',
      status: 'pending',
      attempts: 0,
      seq: Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      endpoint: 'shiftCard.edit',
      params: { id: 'c1' },
      body,
      label: 'Edición de tarjeta',
      ...overrides,
    } as OutboxOp;
  }

  it('una tarjeta cerrada trae su AdBlue del servidor', () => {
    const t = mapCardToTarjeta(CERRADA_SERVIDOR, contextoTurno(new Date(2026, 8, 24, 10, 0)));

    expect(t).toMatchObject({ adBlue: true, adBlueLitros: 12, operatorId: 'op_1' });
  });

  it('un cierre pendiente superpone su AdBlue sobre la tarjeta', async () => {
    mockApis({ tarjetas: [CARD_ABIERTA_ACTUAL] });
    mockOps = [
      closeOp('c1', {
        payload: {
          cardId: 'c1',
          input: {
            closeClientId: 'x',
            valorFinal: 130,
            fuelLiters: 20,
            adBlue: true,
            adBlueLiters: 8,
            capturedAt: '2026-09-24T16:00:00.000Z',
          },
        },
      } as Partial<OutboxOp>),
    ];
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.cerradas).toHaveLength(1));
    expect(result.current.cerradas[0]).toMatchObject({ adBlue: true, adBlueLitros: 8 });
  });

  it('una edición pendiente se superpone, marca "edición sin sincronizar" y no toca sinSincronizar', async () => {
    mockApis({ tarjetas: [CERRADA_SERVIDOR] });
    mockOps = [ediciones({ valorFinal: 140, fuelLiters: 25, adBlue: false, observaciones: 'Revisado' })];
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.cerradas).toHaveLength(1));
    expect(result.current.cerradas[0]).toMatchObject({
      final: 140,
      litros: 25,
      adBlue: false,
      adBlueLitros: undefined,
      observaciones: 'Revisado',
      edicionSinSincronizar: true,
    });
    expect(result.current.cerradas[0]!.sinSincronizar).toBeUndefined();
  });

  it('una edición en atención marca la tarjeta y deja a la UI explicar por qué no se puede editar de nuevo', async () => {
    mockApis({ tarjetas: [CERRADA_SERVIDOR] });
    mockOps = [ediciones({ valorFinal: 140 }, { status: 'needs_attention' })];
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.cerradas).toHaveLength(1));
    expect(result.current.cerradas[0]!.edicionRequiereAtencion).toBe(true);
    expect(result.current.edicion.motivoSinEdicion(result.current.cerradas[0]!)).toMatch(/Sincronización/);
  });

  it('el detalle de una cerrada se lee en vivo: tras una edición muestra el valor nuevo', async () => {
    mockApis({ tarjetas: [CERRADA_SERVIDOR] });
    mockOps = [];
    const { Wrapper } = withQueryClient();

    const { result, rerender } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.cerradas).toHaveLength(1));
    act(() => result.current.setDetalleCerrada(result.current.cerradas[0]!));
    expect(result.current.detalleCerrada?.final).toBe(130);

    mockOps = [ediciones({ valorFinal: 150 })];
    rerender();

    await waitFor(() => expect(result.current.detalleCerrada?.final).toBe(150));
  });
});

// --- Livianos (camionetas) ------------------------------------------------------

describe('useShiftRegister — livianos', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 8, 24, 10, 0)); // DIURNO, 2026-09-24
  });

  const CAMIONETA = {
    ...EQUIPO,
    id: 'eq_l1',
    internalCode: 'CM-001',
    type: 'Camioneta',
    equipmentClass: 'LIGHT',
    currentHourmeter: null,
    currentMileage: 45120,
  };

  /** Abierta por OTRA supervisora dos días antes: no es "arrastrada". */
  const LIVIANO_AJENO: ShiftCardResponse = {
    ...CARD_ABIERTA_ACTUAL,
    id: 'l1',
    equipoId: 'eq_l1',
    equipo: { internalCode: 'CM-001', type: 'Camioneta', controlUnit: 'KM', equipmentClass: 'LIGHT' },
    operatorId: null,
    operatorName: '',
    supervisorId: 'u2',
    supervisorName: 'Marta Díaz',
    shift: { id: 'sh_0', date: '2026-09-22', type: 'DIURNO', exitReports: [] },
    valorInicial: 45120,
  };

  it('mapCardToTarjeta: un liviano sin operador dice "Sin conductor" y nunca queda arrastrado', () => {
    const t = mapCardToTarjeta(LIVIANO_AJENO, contextoTurno(new Date(2026, 8, 24, 10, 0)));

    expect(t).toMatchObject({ liviano: true, operador: 'Sin conductor', arrastrada: false, grupo: 'anterior' });
  });

  it('los livianos van en su propia lista, y sus equipos no aparecen entre los pesados', async () => {
    mockApis({ equipos: [EQUIPO, CAMIONETA], tarjetas: [CARD_ABIERTA_ACTUAL, LIVIANO_AJENO] });
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.livianosAbiertos).toHaveLength(1));
    expect(result.current.abiertasActual.map((t) => t.id)).toEqual(['c1']);
    expect(result.current.abiertasAnterior).toHaveLength(0);
    expect(result.current.disponibles.map((e) => e.id)).toEqual(['eq_1']);
    expect(result.current.disponiblesLivianos.map((e) => e.id)).toEqual(['eq_l1']);
  });

  it('abrir un liviano: sin operador y con el kilometraje de la camioneta', async () => {
    mockApis({ equipos: [CAMIONETA] });
    enqueueOpenCardMock.mockResolvedValueOnce(undefined);
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.disponiblesLivianos).toHaveLength(1));

    // Sin preselección: hasta elegir la camioneta no hay nada que abrir.
    expect(result.current.aperturaLiviano.equipoElegido).toBeUndefined();
    expect(result.current.aperturaLiviano.valorInicialApertura).toBeNull();
    act(() => result.current.aperturaLiviano.abrir());
    expect(enqueueOpenCardMock).not.toHaveBeenCalled();

    act(() => result.current.aperturaLiviano.setApertura((a) => ({ ...a, equipoId: 'eq_l1' })));
    await waitFor(() => expect(result.current.aperturaLiviano.valorInicialApertura).toBe(45120));

    act(() => result.current.aperturaLiviano.abrir());

    await waitFor(() => expect(enqueueOpenCardMock).toHaveBeenCalledTimes(1));
    const [, payload] = enqueueOpenCardMock.mock.calls[0]!;
    expect(payload).toMatchObject({ equipoId: 'eq_l1', valorInicial: 45120 });
    expect('operatorId' in payload).toBe(false);
    // Tras abrir, el formulario vuelve a quedar sin camioneta elegida.
    await waitFor(() => expect(result.current.aperturaLiviano.apertura.equipoId).toBe(''));
    expect(result.current.aperturaLiviano.equipoElegido).toBeUndefined();
  });

  it('las camionetas abiertas por el usuario van primero', async () => {
    const mia: ShiftCardResponse = { ...LIVIANO_AJENO, id: 'l2', equipoId: 'eq_l2', supervisorId: 'u1' };
    mockApis({ equipos: [CAMIONETA], tarjetas: [LIVIANO_AJENO, mia] });
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.livianosAbiertos).toHaveLength(2));
    expect(result.current.livianosAbiertos.map((t) => t.id)).toEqual(['l2', 'l1']);
  });

  it('cerrar manda el turno de quien cierra', async () => {
    mockApis({ equipos: [CAMIONETA], tarjetas: [LIVIANO_AJENO] });
    mockFotoFile = new File(['x'], 'surtidor.jpg', { type: 'image/jpeg' });
    enqueueCloseCardMock.mockResolvedValueOnce(undefined);
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.livianosAbiertos).toHaveLength(1));
    act(() => result.current.abrirCierre('l1'));
    act(() => result.current.setCierre((c) => ({ ...c, final: '45300', litros: '40' })));
    await waitFor(() => expect(result.current.finalNum).toBe(45300));

    await act(async () => {
      await result.current.cerrar();
    });

    const [, cardId, input] = enqueueCloseCardMock.mock.calls[0]!;
    expect(cardId).toBe('l1');
    expect(input).toMatchObject({ valorFinal: 45300, fuelLiters: 40, shiftDate: '2026-09-24', shiftType: 'DIURNO' });
  });

  it('los livianos cerrados en este turno NO entran en el reporte de salida (solo pesados)', async () => {
    const cerradoPorMi: ShiftCardResponse = {
      ...LIVIANO_AJENO,
      valorFinal: 45300,
      fuelLiters: 40,
      closedAt: '2026-09-24T09:30:00.000Z',
      closedById: 'u1',
      closedByName: 'Ana Soto',
      closedShift: { id: 'sh_1', date: '2026-09-24', type: 'DIURNO' },
    };
    const cerradoPorOtro: ShiftCardResponse = {
      ...cerradoPorMi,
      id: 'l2',
      supervisorId: 'u1',
      closedById: 'u2',
      closedByName: 'Marta Díaz',
    };
    mockApis({ equipos: [CAMIONETA], tarjetas: [CARD_ABIERTA_ACTUAL, cerradoPorMi, cerradoPorOtro] });
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.livianosCerrados).toHaveLength(2));
    expect(result.current.enCurso.map((t) => t.id)).toEqual(['c1']);
    expect(result.current.cerradas).toHaveLength(0);
  });

  it('un cierre pendiente de un liviano se ve cerrado, pero no pide reporte de salida', async () => {
    mockApis({ equipos: [CAMIONETA], tarjetas: [LIVIANO_AJENO] });
    mockOps = [
      closeOp('l1', {
        payload: {
          cardId: 'l1',
          input: {
            closeClientId: 'pend-close-1',
            valorFinal: 45300,
            fuelLiters: 40,
            capturedAt: '2026-09-24T09:30:00.000Z',
            shiftDate: '2026-09-24',
            shiftType: 'DIURNO',
          },
        },
      } as Partial<OutboxOp>),
    ];
    const { Wrapper } = withQueryClient();

    const { result } = renderHook(() => useShiftRegister(), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.livianosCerrados).toHaveLength(1));
    expect(result.current.livianosCerrados[0]).toMatchObject({ cerradaPor: 'Ana Soto', sinSincronizar: true });
    expect(result.current.enCurso).toHaveLength(0);
  });
});
