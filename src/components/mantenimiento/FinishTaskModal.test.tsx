import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import type { OrdenTrabajo } from '../../types/mantenimiento';

const mutateMock = vi.fn();

vi.mock('../../hooks/useIntervenciones', () => ({
  useFinishTask: () => ({ mutate: mutateMock, isPending: false }),
  useIntervenciones: () => ({ data: [], isPending: false, isError: false }),
}));

// Casa Matriz va PRIMERO a propósito: prueba que la regla elige la FAENA por
// nombre, no "la primera de la lista".
let branchesData = [
  { id: 'br-1', name: 'Casa Matriz', address: null, isActive: true },
  { id: 'br-2', name: 'Faena', address: null, isActive: true },
];

vi.mock('../../hooks/useBranches', () => ({ useBranches: () => ({ data: branchesData, isPending: false }) }));

vi.mock('../../hooks/useInventory', () => ({
  useItems: () => ({
    data: [
      {
        id: 'item-1',
        sku: 'AC-1540',
        name: 'Aceite motor 15W-40',
        description: null,
        unit: 'UNIT',
        type: 'SUPPLY',
        categoryId: null,
        category: null,
        partNumber: null,
        defaultSupplier: null,
        isCritical: false,
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        stocks: [],
      },
      {
        id: 'item-2',
        sku: 'FL-220',
        name: 'Filtro de aceite',
        description: null,
        unit: 'UNIT',
        type: 'PART',
        categoryId: null,
        category: null,
        partNumber: null,
        defaultSupplier: null,
        isCritical: false,
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        stocks: [{ branchId: 'br-2', quantity: 4, minimumQuantity: 0, branch: { id: 'br-2', name: 'Faena' } }],
      },
    ],
    isPending: false,
  }),
}));

import { mockObjectUrls } from '../../test/object-url';
import { FinishTaskModal } from './FinishTaskModal';
import type { EquipmentRef } from './workshop';

/** Una preventiva de la pauta (cuenta siempre: no se pregunta si es de pauta). */
const ORDEN: OrdenTrabajo = {
  id: 'ot-1',
  equipoId: 'CM-007',
  hallazgoId: null,
  pautaMilestone: 250,
  pautaCycle: 1,
  titulo: 'Cambio de aceite motor y filtro',
  estado: 'EN_PROCESO',
  prioridad: 'MEDIA',
  tipo: 'PREVENTIVA',
  origen: 'PREVENTIVO',
  origenDetalle: 'Pauta: 250 h · ciclo 1',
  asignadoA: null,
  tareas: [],
  createdAt: '2026-10-05T08:30:00.000Z',
  updatedAt: '2026-10-05T08:30:00.000Z',
};

afterEach(() => {
  cleanup();
  mutateMock.mockReset();
  branchesData = [
    { id: 'br-1', name: 'Casa Matriz', address: null, isActive: true },
    { id: 'br-2', name: 'Faena', address: null, isActive: true },
  ];
});

// El equipo de la OT apunta a una bodega FANTASMA (inactiva o borrada): el
// default debe caer a la primera bodega activa, nunca quedar en un id que el
// Select no puede mostrar.
const EQUIPMENT: EquipmentRef[] = [
  {
    id: 'eq-9',
    internalCode: 'CM-007',
    brand: 'Volvo',
    model: 'FMX',
    homeBranchId: 'br-fantasma',
    controlUnit: 'HOURS',
    currentHourmeter: 1250,
    currentMileage: null,
  },
];

const LECTURA_H = /Horómetro al momento de la mantención \(h\)/;

const CORRECTIVA: OrdenTrabajo = { ...ORDEN, tipo: 'CORRECTIVA' };

function openModal(orden: OrdenTrabajo = ORDEN, equipment: EquipmentRef[] = EQUIPMENT) {
  render(<FinishTaskModal equipment={equipment} orden={orden} />);
  fireEvent.click(screen.getByRole('button', { name: /Finalizar tarea/ }));
}

function fillDetalle() {
  fireEvent.change(screen.getByPlaceholderText('Describe el trabajo realizado...'), {
    target: { value: 'Drenaje de aceite y cambio de filtro.' },
  });
}

function submitForm() {
  const form = document.querySelector(`form#finish-task-${ORDEN.id}`);
  if (!form) throw new Error('form no encontrado');
  fireEvent.submit(form);
}

/** La declaración obligatoria de cómo queda la unidad al cerrar. */
function elegirComoQueda(opcion: 'Operativo' | 'Inoperativo' = 'Operativo') {
  fireEvent.click(screen.getByRole('button', { name: opcion }));
}

describe('FinishTaskModal', () => {
  it('un horómetro no tocado NO se envía (no inventa una lectura 0 del medidor)', async () => {
    // Correctiva: ahí el horómetro de cierre es opcional y parte vacío.
    openModal(CORRECTIVA);
    fillDetalle();
    elegirComoQueda();
    submitForm();

    await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
    const { intervencion } = mutateMock.mock.calls[0][0] as { intervencion: { horometro?: number } };
    expect(intervencion.horometro).toBeUndefined();
  });

  it('al agregar un insumo aparece la Bodega — el descuento sale de una bodega concreta', async () => {
    openModal();
    expect(screen.queryByText('Bodega')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Agregar insumo/ }));
    await waitFor(() => expect(screen.getByText('Bodega')).toBeTruthy());
  });

  it('la bodega queda FIJA en la faena: se muestra, pero no hay opción de cambiarla', async () => {
    openModal();
    fireEvent.click(screen.getByRole('button', { name: /Agregar insumo/ }));
    await waitFor(() => expect(screen.getByText('Bodega')).toBeTruthy());
    // La faena visible como dato fijo…
    expect(screen.getByText('Faena')).toBeTruthy();
    // …y Casa Matriz ni siquiera existe como opción en el DOM (sin selector).
    expect(screen.queryByText('Casa Matriz')).toBeNull();
    expect(screen.queryByText('Elige la bodega')).toBeNull();
  });

  it('el payload del cierre lleva la bodega de faena aunque no sea la primera de la lista', async () => {
    openModal();
    fillDetalle();
    elegirComoQueda();
    submitForm();

    await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
    const { intervencion } = mutateMock.mock.calls[0][0] as { intervencion: { branchId?: string } };
    expect(intervencion.branchId).toBe('br-2');
  });

  it('sin una bodega de faena activa, agrega insumo muestra el aviso y no se puede descontar', async () => {
    branchesData = [{ id: 'br-1', name: 'Casa Matriz', address: null, isActive: true }];
    openModal();
    fillDetalle();
    fireEvent.click(screen.getByRole('button', { name: /Agregar insumo/ }));

    await waitFor(() => expect(screen.getByText(/No hay una bodega de faena/)).toBeTruthy());
    submitForm();
    expect(mutateMock).not.toHaveBeenCalled();
  });

  it('ofrece adjuntar fotos de lo realizado (opcionales)', () => {
    openModal();
    expect(screen.getByText(/Fotos de lo realizado/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Agregar foto/ })).toBeTruthy();
  });

  describe('varias fotos', () => {
    let restaurarUrls: () => void;
    beforeEach(() => {
      restaurarUrls = mockObjectUrls();
    });
    afterEach(() => restaurarUrls());

    const fotosEnPantalla = () => screen.queryAllByRole('img', { name: /^Foto \d+$/ });

    const foto = (n: number) => new File([String(n)], `foto-${n}.jpg`, { type: 'image/jpeg' });

    /** Elegir de la galería (varias a la vez). */
    function elegirDeGaleria(fotos: File[]) {
      const galeria = document.querySelector('input[type="file"][multiple]');
      if (!galeria) throw new Error('input de galería no encontrado');
      fireEvent.change(galeria, { target: { files: fotos } });
    }

    it('se agregan de a varias, hasta 10: en la décima desaparece «Agregar otra foto»', async () => {
      openModal();
      // Se copian a memoria al elegirlas (asíncrono).
      elegirDeGaleria([foto(1), foto(2), foto(3)]);
      await waitFor(() => expect(fotosEnPantalla()).toHaveLength(3));
      expect(screen.getByRole('button', { name: /Agregar otra foto/ })).toBeTruthy();

      // De más se recortan al tope: nunca entra la 11.
      elegirDeGaleria(Array.from({ length: 8 }, (_, i) => foto(i + 4)));
      await waitFor(() => expect(fotosEnPantalla()).toHaveLength(10));
      expect(screen.queryByRole('button', { name: /Agregar otra foto/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /Elegir de la galería/ })).toBeNull();
    });

    it('cada una se quita con su botón y el cierre viaja con las que quedan, en orden', async () => {
      const fotos = [foto(1), foto(2), foto(3)];
      openModal(CORRECTIVA);
      fillDetalle();
      elegirDeGaleria(fotos);
      await waitFor(() => expect(fotosEnPantalla()).toHaveLength(3));
      fireEvent.click(screen.getByRole('button', { name: 'Quitar foto 2' }));
      expect(fotosEnPantalla()).toHaveLength(2);

      elegirComoQueda();
      submitForm();
      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      // Viajan las copias en memoria, no las referencias de la galería.
      const enviadas = (mutateMock.mock.calls[0][0] as { fotos: File[] }).fotos;
      expect(enviadas.map((f) => f.name)).toEqual(['foto-1.jpg', 'foto-3.jpg']);
      expect(enviadas[0]).not.toBe(fotos[0]);
    });

    it('sin fotos, el cierre viaja sin fotos', async () => {
      openModal(CORRECTIVA);
      fillDetalle();
      elegirComoQueda();
      submitForm();
      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      expect((mutateMock.mock.calls[0][0] as { fotos?: File[] }).fotos).toEqual([]);
    });
  });

  it('no pide horas hombre — el cierre es qué se hizo, foto e insumos', () => {
    openModal();
    expect(screen.queryByText(/Horas hombre/i)).toBeNull();
  });

  it('el insumo se busca ESCRIBIENDO: filtra por código/nombre y al elegir viaja su id', async () => {
    openModal();
    fillDetalle();
    fireEvent.click(screen.getByRole('button', { name: /Agregar insumo/ }));

    const buscador = await waitFor(() => screen.getByPlaceholderText('Busca por código o nombre…') as HTMLInputElement);
    // Abrir la lista (patrón OperatorPicker.test) y recién ahí escribir.
    const trigger = screen.getAllByRole('button', { name: 'Abrir Insumo' })[0] as HTMLButtonElement;
    fireEvent.click(trigger);
    await waitFor(() => screen.getByRole('option', { name: /AC-1540/ }));

    fireEvent.change(buscador, { target: { value: 'filtro' } });

    // Solo el que calza queda en la lista.
    const opcion = await waitFor(() => screen.getByRole('option', { name: /FL-220/ }));
    expect(screen.queryByRole('option', { name: /AC-1540/ })).toBeNull();
    fireEvent.click(opcion);

    elegirComoQueda();
    submitForm();
    await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
    const { intervencion } = mutateMock.mock.calls[0][0] as { intervencion: { insumos?: { insumoId: string }[] } };
    expect(intervencion.insumos?.[0]?.insumoId).toBe('item-2');
  });

  it('el desplegable separa Suministros de Repuestos (la distinción de Inventario)', async () => {
    openModal();
    fireEvent.click(screen.getByRole('button', { name: /Agregar insumo/ }));
    await waitFor(() => screen.getByPlaceholderText('Busca por código o nombre…'));
    const trigger = screen.getAllByRole('button', { name: 'Abrir Insumo' })[0] as HTMLButtonElement;
    fireEvent.click(trigger);

    // Cabeceras de grupo, con cada ítem bajo la suya.
    await waitFor(() => expect(screen.getByText('Suministros')).toBeTruthy());
    expect(screen.getByText('Repuestos')).toBeTruthy();
    expect(screen.getByRole('option', { name: /AC-1540/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /FL-220/ })).toBeTruthy();
  });

  it('cada opción muestra su stock en Faena, y sin stock queda apagada (formato Terreno)', async () => {
    openModal();
    fireEvent.click(screen.getByRole('button', { name: /Agregar insumo/ }));
    await waitFor(() => screen.getByPlaceholderText('Busca por código o nombre…'));
    const trigger = screen.getAllByRole('button', { name: 'Abrir Insumo' })[0] as HTMLButtonElement;
    fireEvent.click(trigger);

    // El filtro (4 u en Faena) se puede elegir y lo dice.
    const conStock = await waitFor(() => screen.getByRole('option', { name: /FL-220/ }));
    expect(conStock.textContent).toContain('4 u en Faena');
    // El aceite no tiene existencia en Faena: visible pero no elegible, con el motivo.
    const sinStock = screen.getByRole('option', { name: /AC-1540/ });
    expect(sinStock.textContent).toContain('Sin stock en Faena');
    expect(sinStock.getAttribute('aria-disabled')).toBe('true');
  });

  it('un insumo sin seleccionar bloquea el guardado CON mensaje visible (no en silencio)', async () => {
    openModal();
    fillDetalle();
    fireEvent.click(screen.getByRole('button', { name: /Agregar insumo/ }));
    submitForm();

    await waitFor(() => expect(screen.getByText('El insumo es obligatorio')).toBeTruthy());
    expect(mutateMock).not.toHaveBeenCalled();
  });

  it('cómo queda el equipo parte SIN elección: guardar sin declararlo muestra error y no cierra', async () => {
    openModal();
    fillDetalle();
    // Ninguna de las dos opciones viene marcada.
    expect(screen.getByRole('button', { name: 'Operativo' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Inoperativo' }).getAttribute('aria-pressed')).toBe('false');
    submitForm();

    await waitFor(() => expect(screen.getByText('Indica cómo queda el equipo.')).toBeTruthy());
    expect(mutateMock).not.toHaveBeenCalled();
  });

  it('con Inoperativo elegido, el cierre viaja con OUT_OF_SERVICE (sacar piezas deja la unidad abajo)', async () => {
    openModal();
    fillDetalle();
    elegirComoQueda('Inoperativo');
    submitForm();

    await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
    const call = mutateMock.mock.calls[0][0] as { equipmentStatus?: string };
    expect(call.equipmentStatus).toBe('OUT_OF_SERVICE');
  });

  it('con Operativo elegido, el cierre viaja con OPERATIONAL', async () => {
    openModal();
    fillDetalle();
    elegirComoQueda('Operativo');
    submitForm();

    await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
    const call = mutateMock.mock.calls[0][0] as { equipmentStatus?: string };
    expect(call.equipmentStatus).toBe('OPERATIONAL');
  });

  it('aunque el equipo de la OT no resuelva en Flota, la declaración aparece, se exige y viaja', async () => {
    // `equipoId` es texto libre y la lista de Flota puede no haber cargado:
    // quien resuelve la unidad es el BACKEND (por id o código interno). La
    // declaración no puede desaparecer en silencio del formulario.
    render(<FinishTaskModal equipment={[]} orden={ORDEN} />);
    fireEvent.click(screen.getByRole('button', { name: /Finalizar tarea/ }));
    fillDetalle();
    // Sin la unidad en Flota no hay lectura que prellenar: se escribe a mano.
    fireEvent.change(screen.getByLabelText(LECTURA_H), { target: { value: '1300' } });

    expect(screen.getByText('¿Cómo queda el equipo?')).toBeTruthy();
    elegirComoQueda('Inoperativo');
    submitForm();

    await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
    const call = mutateMock.mock.calls[0][0] as { equipmentStatus?: string };
    expect(call.equipmentStatus).toBe('OUT_OF_SERVICE');
  });

  describe('lectura de la mantención (OT preventiva)', () => {
    it('reemplaza al horómetro de cierre: UN solo campo, prellenado con el horómetro actual', () => {
      openModal();
      expect(screen.queryByText('Horómetro de cierre')).toBeNull();
      const campo = screen.getByLabelText(LECTURA_H) as HTMLInputElement;
      expect(campo.value).toBe('1250');
    });

    it('acepta coma decimal y viaja como lecturaMantencion (y como horómetro de la intervención)', async () => {
      openModal();
      fillDetalle();
      fireEvent.change(screen.getByLabelText(LECTURA_H), { target: { value: '1248,5' } });
      elegirComoQueda();
      submitForm();

      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      const call = mutateMock.mock.calls[0][0] as { lecturaMantencion?: number; intervencion: { horometro?: number } };
      expect(call.lecturaMantencion).toBe(1248.5);
      expect(call.intervencion.horometro).toBe(1248.5);
    });

    it('es obligatoria: vacía muestra el error y no cierra', async () => {
      openModal(ORDEN, [{ ...EQUIPMENT[0]!, currentHourmeter: null }]);
      fillDetalle();
      elegirComoQueda();
      expect((screen.getByLabelText(LECTURA_H) as HTMLInputElement).value).toBe('');
      submitForm();

      await waitFor(() => expect(screen.getByText('Indica la lectura al momento de la mantención.')).toBeTruthy());
      expect(mutateMock).not.toHaveBeenCalled();
    });

    it('un liviano por km la pide en kilómetros', () => {
      openModal(ORDEN, [{ ...EQUIPMENT[0]!, controlUnit: 'KM', currentHourmeter: null, currentMileage: 84306 }]);
      const campo = screen.getByLabelText(/Kilometraje al momento de la mantención \(km\)/) as HTMLInputElement;
      expect(campo.value).toBe('84306');
    });

    it('en km la lectura viaja solo como lecturaMantencion: NO como horómetro de la intervención', async () => {
      openModal(ORDEN, [{ ...EQUIPMENT[0]!, controlUnit: 'KM', currentHourmeter: null, currentMileage: 84306 }]);
      fillDetalle();
      elegirComoQueda();
      submitForm();

      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      const call = mutateMock.mock.calls[0][0] as { lecturaMantencion?: number; intervencion: object };
      expect(call.lecturaMantencion).toBe(84306);
      expect(call.intervencion).not.toHaveProperty('horometro');
    });

    it('en km el punto es de miles: «264.582» viaja como 264582 km (caso TLJD77)', async () => {
      openModal(ORDEN, [{ ...EQUIPMENT[0]!, controlUnit: 'KM', currentHourmeter: null, currentMileage: 268617 }]);
      fillDetalle();
      fireEvent.change(screen.getByLabelText(/Kilometraje al momento de la mantención/), {
        target: { value: '264.582' },
      });
      elegirComoQueda();
      submitForm();

      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      expect((mutateMock.mock.calls[0][0] as { lecturaMantencion?: number }).lecturaMantencion).toBe(264582);
    });

    it('una lectura mayor que la última conocida solo se avisa: la caché puede estar atrasada y decide el backend', async () => {
      openModal(ORDEN, [{ ...EQUIPMENT[0]!, controlUnit: 'KM', currentHourmeter: null, currentMileage: 268617 }]);
      fillDetalle();
      fireEvent.change(screen.getByLabelText(/Kilometraje al momento de la mantención/), {
        target: { value: '268.700' },
      });
      expect(screen.getByText(/mayor que la última lectura conocida del equipo \(268\.617 km\)/)).toBeTruthy();
      elegirComoQueda();
      submitForm();

      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      expect((mutateMock.mock.calls[0][0] as { lecturaMantencion?: number }).lecturaMantencion).toBe(268700);
    });

    it('una lectura actual con decimales se prellena hacia abajo y cierra sin errores', async () => {
      openModal(ORDEN, [{ ...EQUIPMENT[0]!, controlUnit: 'KM', currentHourmeter: null, currentMileage: 264582.5 }]);
      expect((screen.getByLabelText(/Kilometraje al momento de la mantención/) as HTMLInputElement).value).toBe(
        '264582',
      );
      fillDetalle();
      elegirComoQueda();
      submitForm();

      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      expect((mutateMock.mock.calls[0][0] as { lecturaMantencion?: number }).lecturaMantencion).toBe(264582);
    });

    it('una correctiva no la pide ni la envía', async () => {
      openModal(CORRECTIVA);
      expect(screen.queryByLabelText(LECTURA_H)).toBeNull();
      expect(screen.getByText('Horómetro de cierre')).toBeTruthy();
      fillDetalle();
      elegirComoQueda();
      submitForm();

      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      expect(mutateMock.mock.calls[0][0]).not.toHaveProperty('lecturaMantencion');
    });
  });
  describe('preventiva hecha a mano: «¿Es la mantención de pauta?»', () => {
    /** Lo que crea la bitácora: PREVENTIVA sin hito de la pauta ni tareas. */
    const MANUAL: OrdenTrabajo = {
      ...ORDEN,
      titulo: 'Chequeo general',
      pautaCycle: null,
      pautaMilestone: null,
      origenDetalle: null,
    };
    const PREGUNTA = '¿Es la mantención de pauta (cambio de aceite y filtros)?';
    const responder = (respuesta: 'Sí' | 'No') => {
      const grupo = screen.getByRole('group', { name: PREGUNTA });
      fireEvent.click(within(grupo).getByRole('button', { name: respuesta }));
    };

    it('parte en «No»: sin lectura de la mantención y el cierre no la declara', async () => {
      openModal(MANUAL);
      expect(screen.getByText(PREGUNTA)).toBeTruthy();
      expect(screen.queryByLabelText(LECTURA_H)).toBeNull();
      // Queda el horómetro de cierre opcional, como en cualquier operación.
      expect(screen.getByText('Horómetro de cierre')).toBeTruthy();
      fillDetalle();
      elegirComoQueda();
      submitForm();

      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      const call = mutateMock.mock.calls[0][0] as object;
      expect(call).not.toHaveProperty('lecturaMantencion');
      expect(call).not.toHaveProperty('isScheduledService');
    });

    it('con «Sí» pide la lectura (prellenada) y envía isScheduledService + lecturaMantencion', async () => {
      openModal(MANUAL);
      responder('Sí');
      const campo = screen.getByLabelText(LECTURA_H) as HTMLInputElement;
      expect(campo.value).toBe('1250');
      fillDetalle();
      fireEvent.change(campo, { target: { value: '1240' } });
      elegirComoQueda();
      submitForm();

      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      const call = mutateMock.mock.calls[0][0] as { lecturaMantencion?: number; isScheduledService?: boolean };
      expect(call.isScheduledService).toBe(true);
      expect(call.lecturaMantencion).toBe(1240);
    });

    it('con «Sí» la lectura es obligatoria', async () => {
      openModal(MANUAL, [{ ...EQUIPMENT[0]!, currentHourmeter: null }]);
      responder('Sí');
      fillDetalle();
      elegirComoQueda();
      submitForm();

      await waitFor(() => expect(screen.getByText('Indica la lectura al momento de la mantención.')).toBeTruthy());
      expect(mutateMock).not.toHaveBeenCalled();
    });

    it('«Sí» y luego «No»: la lectura desaparece y no viaja', async () => {
      openModal(MANUAL, [{ ...EQUIPMENT[0]!, controlUnit: 'KM', currentHourmeter: null, currentMileage: 84306 }]);
      responder('Sí');
      expect(screen.getByLabelText(/Kilometraje al momento de la mantención/)).toBeTruthy();
      responder('No');
      expect(screen.queryByLabelText(/Kilometraje al momento de la mantención/)).toBeNull();
      fillDetalle();
      elegirComoQueda();
      submitForm();

      await waitFor(() => expect(mutateMock).toHaveBeenCalledTimes(1));
      const call = mutateMock.mock.calls[0][0] as { intervencion: { horometro?: number } };
      expect(call).not.toHaveProperty('lecturaMantencion');
      expect(call).not.toHaveProperty('isScheduledService');
      // El km prellenado con «Sí» no queda como horómetro de la intervención.
      expect(call.intervencion.horometro).toBeUndefined();
    });

    it('a una orden de la pauta o del servicio del liviano no se le pregunta: cuentan siempre', () => {
      openModal(ORDEN);
      expect(screen.queryByText(PREGUNTA)).toBeNull();
      cleanup();
      openModal({ ...MANUAL, origenDetalle: 'Livianos: mantención de 30.000 km' }, [
        { ...EQUIPMENT[0]!, controlUnit: 'KM', currentHourmeter: null, currentMileage: 84306 },
      ]);
      expect(screen.queryByText(PREGUNTA)).toBeNull();
      expect(screen.getByLabelText(/Kilometraje al momento de la mantención/)).toBeTruthy();
    });

    it('a una correctiva no se le pregunta', () => {
      openModal({ ...MANUAL, tipo: 'CORRECTIVA' });
      expect(screen.queryByText(PREGUNTA)).toBeNull();
    });
  });
});
