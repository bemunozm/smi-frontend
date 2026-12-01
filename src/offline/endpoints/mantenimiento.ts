import {
  ActividadSchema,
  FinalizarOrdenResultSchema,
  IntervencionSchema,
  OrdenTrabajoSchema,
  TareaSchema,
  UmbralSchema,
  type Actividad,
  type CreateActividadInput,
  type CreateIntervencionInput,
  type CreateOrdenInput,
  type CreateUmbralInput,
  type FinalizarOrdenInput,
  type FinalizarOrdenResult,
  type Intervencion,
  type OrdenFields,
  type OrdenTrabajo,
  type Tarea,
  type Umbral,
  type UpdateActividadInput,
} from '../../types/mantenimiento';
import {
  MaintenanceCycleViewSchema,
  MaintenancePlanViewSchema,
  type MaintenanceCycleView,
  type MaintenancePlanView,
  type SaveMaintenancePlanInput,
  type SetMaintenanceRecordInput,
} from '../../types/maintenance-plan';
import { LightConfigViewSchema, type LightConfig, type LightConfigView } from '../../types/vencimientos';
import type { EquipmentStatus } from '../../types/equipment';
import {
  DailyChecklistDetailSchema,
  type DailyChecklistDetail,
  type ResubmitDailyChecklistInput,
  type ReviewDailyChecklistInput,
  type SubmitDailyChecklistInput,
} from '../../types/daily-checklist';
import { cachedName } from '../cache-upserts';
import {
  actividadEntity,
  dailyChecklistEntity,
  equipmentEntity,
  hallazgoEntity,
  intervencionEntity,
  ordenEntity,
  umbralEntity,
} from '../db';
import {
  bodyText,
  defineDomain,
  entityOf,
  etiqueta,
  param,
  parseWith,
  referencias,
  type NoParams,
  type WithId,
} from './define';

export interface MantenimientoEndpointMap {
  'orden.create': { params: NoParams; body: WithId<CreateOrdenInput>; result: OrdenTrabajo };
  /** `equipmentStatus` (solo junto a `estado: COMPLETADA`): cómo queda la
   * unidad al cerrar — el backend la actualiza en Flota en la misma transacción.
   * `lecturaMantencion` (idem): la lectura de la mantención de una OT preventiva. */
  'orden.update': {
    params: { id: string };
    body: Partial<OrdenFields> & {
      equipmentStatus?: EquipmentStatus;
      lecturaMantencion?: number;
      /** PREVENTIVA manual declarada como la mantención de la pauta. */
      isScheduledService?: boolean;
    };
    result: OrdenTrabajo;
  };
  /** Marcar/desmarcar una tarea (`PATCH`, last-write-wins: sin precondición).
   * El chequeo preventivo agrega notas y foto (la cola la sube y la inyecta
   * como `fotoKey`). */
  'orden.toggleTarea': {
    params: { ordenId: string; tareaId: string };
    body: {
      hecha: boolean;
      notas?: string;
      fotoKey?: string;
      /** Insumos usados en ESTA tarea — el backend los descuenta del stock. */
      insumos?: { insumoId: string; cantidad: number }[];
      branchId?: string;
      /** Solo con la última tarea de una OT de pauta: la lectura de la mantención. */
      lecturaMantencion?: number;
    };
    result: Tarea;
  };
  'intervencion.create': { params: { ordenId: string }; body: WithId<CreateIntervencionInput>; result: Intervencion };
  /** «Finalizar tarea»: intervención de cierre + COMPLETADA + estado del equipo
   * + ancla de la mantención en UNA transacción del backend. El `id` del body
   * es el de la intervención (idempotencia); las fotos (hasta 10) viajan como
   * archivos y el replay las inyecta en `fotoKeys.<i>`. */
  'orden.finalizar': { params: { id: string }; body: FinalizarOrdenInput; result: FinalizarOrdenResult };
  'actividad.create': { params: NoParams; body: WithId<CreateActividadInput>; result: Actividad };
  'actividad.update': { params: { id: string }; body: Partial<UpdateActividadInput>; result: Actividad };
  'umbral.create': { params: NoParams; body: WithId<CreateUmbralInput>; result: Umbral };
  /** Pauta de mantención de un equipo: se guarda entera (`PUT`, last-write-wins). */
  'maintenancePlan.save': {
    params: { equipmentId: string };
    body: SaveMaintenancePlanInput;
    result: MaintenancePlanView;
  };
  /** Marcar o desmarcar una operación hecha en el ciclo (`PUT`, idempotente). */
  'maintenanceRecord.set': {
    params: { equipmentId: string };
    body: SetMaintenanceRecordInput;
    result: MaintenanceCycleView;
  };
  /** Chequeo diario de un equipo, enviado entero al supervisor. Las fotos
   * de cada ítem viajan como archivos y el replay las pone en
   * `entries.i.photoKeys.j`. */
  'dailyChecklist.submit': { params: NoParams; body: WithId<SubmitDailyChecklistInput>; result: DailyChecklistDetail };
  /** Corregir un chequeo rechazado y reenviarlo. Las fotos nuevas viajan
   * como archivos (`entries.i.photoKeys.j`); las conservadas, por su id. */
  'dailyChecklist.resubmit': {
    params: { id: string };
    body: ResubmitDailyChecklistInput;
    result: DailyChecklistDetail;
  };
  /** «Asignar mantenciones» de un liviano (`PUT`, last-write-wins). */
  'lightVehicleConfig.save': { params: { equipmentId: string }; body: LightConfig; result: LightConfigView };
  /** Módulo 3: el supervisor acepta (libera el equipo) o rechaza con comentario. */
  'dailyChecklist.review': { params: { id: string }; body: ReviewDailyChecklistInput; result: DailyChecklistDetail };
}

export const MANTENIMIENTO_ENDPOINTS = defineDomain<MantenimientoEndpointMap>({
  'orden.create': {
    method: 'POST',
    path: () => '/api/mantenimiento/ordenes',
    failMessage: 'No se pudo crear la orden de trabajo.',
    parse: parseWith(OrdenTrabajoSchema),
    // 'hallazgos': crear desde un hallazgo lo pasa a EN_PROCESO (sale de la bandeja).
    invalidate: ['ordenes', 'hallazgos'],
    label: (_params, body) => etiqueta('Nueva orden de trabajo', bodyText(body, 'titulo')),
    notFoundIsDone: false,
    carriesFiles: false,
    creates: true,
    entity: (_params, body) => entityOf(ordenEntity, bodyText(body, 'id')),
    parents: (_params, body) => referencias(entityOf(equipmentEntity, bodyText(body, 'equipoId'))),
  },
  'orden.update': {
    method: 'PATCH',
    path: (params) => `/api/mantenimiento/ordenes/${param(params, 'id')}`,
    failMessage: 'No se pudo actualizar la orden de trabajo.',
    parse: parseWith(OrdenTrabajoSchema),
    // 'hallazgos': completar cierra el hallazgo ligado; cancelar lo reabre.
    // 'equipment': el cierre puede dejar la unidad Operativa/Inoperativa.
    // 'maintenancePlans': cerrar una preventiva escribe el último cambio real
    // (el ancla) — la pizarra, la próxima mantención y el pronóstico cambian.
    invalidate: ['ordenes', 'hallazgos', 'equipment', 'maintenancePlans'],
    label: (params) => etiqueta('Edición de orden de trabajo', cachedName('orden', params.id)),
    notFoundIsDone: false,
    carriesFiles: false,
    entity: (params) => entityOf(ordenEntity, params.id),
  },
  'orden.toggleTarea': {
    method: 'PATCH',
    path: (params) => `/api/mantenimiento/ordenes/${param(params, 'ordenId')}/tareas/${param(params, 'tareaId')}`,
    failMessage: 'No se pudo actualizar la tarea.',
    parse: parseWith(TareaSchema),
    // `maintenancePlans`: completar una tarea preventiva escribe el registro
    // del ciclo en el backend — la grilla de la ficha debe refrescarse.
    invalidate: ['ordenes', 'maintenancePlans'],
    label: (params) => etiqueta('Tarea de orden de trabajo', cachedName('orden', params.ordenId)),
    notFoundIsDone: false,
    carriesFiles: true,
    entity: (params) => entityOf(ordenEntity, params.ordenId),
  },
  'intervencion.create': {
    method: 'POST',
    path: (params) => `/api/mantenimiento/ordenes/${param(params, 'ordenId')}/intervenciones`,
    failMessage: 'No se pudo registrar la intervención.',
    parse: parseWith(IntervencionSchema),
    // 'inventory': el cierre descuenta stock real (salidas INTERVENTION).
    invalidate: ['intervenciones', 'ordenes', 'inventory'],
    label: (params) => etiqueta('Intervención', cachedName('orden', params.ordenId)),
    notFoundIsDone: false,
    // Las fotos del cierre viajan como archivos y el replay inyecta `fotoKeys`.
    carriesFiles: true,
    creates: true,
    entity: (_params, body) => entityOf(intervencionEntity, bodyText(body, 'id')),
    parents: (params) => referencias(entityOf(ordenEntity, params.ordenId)),
  },
  'orden.finalizar': {
    method: 'POST',
    path: (params) => `/api/mantenimiento/ordenes/${param(params, 'id')}/finalizar`,
    failMessage: 'No se pudo finalizar la operación.',
    parse: parseWith(FinalizarOrdenResultSchema),
    // Lo de la intervención y lo del cierre de la orden, juntos:
    // 'inventory': descuenta stock real (salidas INTERVENTION).
    // 'hallazgos': completar cierra el hallazgo ligado.
    // 'equipment': la unidad queda Operativa/Inoperativa.
    // 'maintenancePlans': una preventiva escribe el último cambio real (el ancla).
    invalidate: ['intervenciones', 'ordenes', 'inventory', 'hallazgos', 'equipment', 'maintenancePlans'],
    label: (params) => etiqueta('Cierre de orden de trabajo', cachedName('orden', params.id)),
    notFoundIsDone: false,
    // Las fotos del cierre viajan como archivos y el replay inyecta `fotoKeys`.
    carriesFiles: true,
    // Actúa sobre la orden: se serializa con sus otras escrituras y, si su
    // creación sigue en la cola, va detrás de ella.
    entity: (params) => entityOf(ordenEntity, params.id),
  },
  'actividad.create': {
    method: 'POST',
    path: () => '/api/mantenimiento/actividades',
    failMessage: 'No se pudo crear la actividad.',
    parse: parseWith(ActividadSchema),
    invalidate: ['actividades'],
    label: (_params, body) => etiqueta('Nueva actividad', bodyText(body, 'descripcion')),
    notFoundIsDone: false,
    carriesFiles: false,
    creates: true,
    entity: (_params, body) => entityOf(actividadEntity, bodyText(body, 'id')),
    parents: (_params, body) =>
      referencias(
        entityOf(equipmentEntity, bodyText(body, 'equipoId')),
        entityOf(hallazgoEntity, bodyText(body, 'hallazgoId')),
      ),
  },
  'actividad.update': {
    method: 'PATCH',
    path: (params) => `/api/mantenimiento/actividades/${param(params, 'id')}`,
    failMessage: 'No se pudo actualizar la actividad.',
    parse: parseWith(ActividadSchema),
    invalidate: ['actividades'],
    label: (params) => etiqueta('Edición de actividad', cachedName('actividad', params.id)),
    notFoundIsDone: false,
    carriesFiles: false,
    entity: (params) => entityOf(actividadEntity, params.id),
  },
  'umbral.create': {
    method: 'POST',
    path: () => '/api/mantenimiento/umbrales',
    failMessage: 'No se pudo crear el umbral.',
    parse: parseWith(UmbralSchema),
    invalidate: ['umbrales'],
    label: (_params, body) => etiqueta('Nuevo umbral', bodyText(body, 'tipoEquipo')),
    notFoundIsDone: false,
    carriesFiles: false,
    creates: true,
    entity: (_params, body) => entityOf(umbralEntity, bodyText(body, 'id')),
  },
  'maintenancePlan.save': {
    method: 'PUT',
    path: (params) => `/api/maintenance-plans/${param(params, 'equipmentId')}`,
    failMessage: 'No se pudo guardar la pauta de mantención.',
    parse: parseWith(MaintenancePlanViewSchema),
    invalidate: ['maintenancePlans'],
    label: (params) => etiqueta('Pauta de mantención', cachedName('equipment', params.equipmentId)),
    notFoundIsDone: false,
    carriesFiles: false,
    entity: (params) => entityOf(equipmentEntity, params.equipmentId),
  },
  'maintenanceRecord.set': {
    method: 'PUT',
    path: (params) => `/api/maintenance-plans/${param(params, 'equipmentId')}/records`,
    failMessage: 'No se pudo registrar la mantención.',
    parse: parseWith(MaintenanceCycleViewSchema),
    invalidate: ['maintenancePlans'],
    label: (params, body) =>
      etiqueta(
        body.done ? 'Mantención registrada' : 'Registro de mantención quitado',
        cachedName('equipment', params.equipmentId),
      ),
    notFoundIsDone: false,
    carriesFiles: false,
    entity: (params) => entityOf(equipmentEntity, params.equipmentId),
  },
  'dailyChecklist.submit': {
    method: 'POST',
    path: () => '/api/daily-checklists',
    failMessage: 'No se pudo enviar el chequeo.',
    parse: parseWith(DailyChecklistDetailSchema),
    // 'inventory': los insumos de las mantenciones salen del stock de faena.
    invalidate: ['dailyChecklists', 'inventory'],
    label: (_params, body) => etiqueta('Chequeo diario', cachedName('equipment', body.equipmentId)),
    notFoundIsDone: false,
    carriesFiles: true,
    creates: true,
    entity: (_params, body) => entityOf(dailyChecklistEntity, bodyText(body, 'id')),
    parents: (_params, body) => referencias(entityOf(equipmentEntity, bodyText(body, 'equipmentId'))),
  },
  'dailyChecklist.resubmit': {
    method: 'PUT',
    path: (params) => `/api/daily-checklists/${param(params, 'id')}`,
    failMessage: 'No se pudo reenviar el chequeo.',
    parse: parseWith(DailyChecklistDetailSchema),
    // 'inventory': devuelve a bodega los insumos anteriores y descuenta los nuevos.
    invalidate: ['dailyChecklists', 'inventory'],
    label: () => 'Chequeo corregido',
    notFoundIsDone: false,
    carriesFiles: true,
    entity: (params) => entityOf(dailyChecklistEntity, params.id),
  },
  'lightVehicleConfig.save': {
    method: 'PUT',
    path: (params) => `/api/vencimientos/livianos/${param(params, 'equipmentId')}`,
    failMessage: 'No se pudo guardar la mantención del liviano.',
    parse: parseWith(LightConfigViewSchema),
    // Cambian los días de aviso de sus papeles (y el calendario, que cuelga de
    // esa key); con un aviso en km más amplio puede aparecer una orden.
    invalidate: ['equipmentDocuments', 'ordenes'],
    label: (params) => etiqueta('Mantención del liviano', cachedName('equipment', params.equipmentId)),
    notFoundIsDone: false,
    carriesFiles: false,
    entity: (params) => entityOf(equipmentEntity, params.equipmentId),
  },
  'dailyChecklist.review': {
    method: 'POST',
    path: (params) => `/api/daily-checklists/${param(params, 'id')}/review`,
    failMessage: 'No se pudo guardar la validación del chequeo.',
    parse: parseWith(DailyChecklistDetailSchema),
    invalidate: ['dailyChecklists'],
    label: (_params, body) => (body.decision === 'ACCEPTED' ? 'Chequeo aceptado' : 'Chequeo rechazado'),
    notFoundIsDone: false,
    carriesFiles: false,
    entity: (params) => entityOf(dailyChecklistEntity, params.id),
  },
});
