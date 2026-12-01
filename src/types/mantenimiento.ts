import { z } from 'zod';

import { EQUIPMENT_STATUS, type EquipmentStatus } from './equipment';

/**
 * Schemas Zod del dominio Mantenimiento — espejo del contrato real de
 * `smi-backend` (endpoints `/api/mantenimiento/*`, en construcción en
 * paralelo). Sigue el mismo patrón que `types/user.ts`: enums con `z.enum`,
 * entidades, envolturas `{ data, message }` de lista/detalle, y schemas de
 * input para los forms (RHF + `zodResolver`).
 */

// ---------------------------------------------------------------------------
// Enums — mismo patrón que `types/roles.ts` (objeto + type derivado) en vez
// de strings mágicos repetidos en cada schema/select.
// ---------------------------------------------------------------------------

export const ESTADO_OT = {
  PENDIENTE: 'PENDIENTE',
  ASIGNADA: 'ASIGNADA',
  EN_PROCESO: 'EN_PROCESO',
  COMPLETADA: 'COMPLETADA',
  CANCELADA: 'CANCELADA',
} as const;
export type EstadoOT = (typeof ESTADO_OT)[keyof typeof ESTADO_OT];
export const ESTADOS_OT: readonly EstadoOT[] = Object.values(ESTADO_OT);

export const TIPO_OT = { CORRECTIVA: 'CORRECTIVA', PREVENTIVA: 'PREVENTIVA' } as const;
export type TipoOT = (typeof TIPO_OT)[keyof typeof TIPO_OT];
export const TIPOS_OT: readonly TipoOT[] = Object.values(TIPO_OT);

export const ORIGEN_OT = { MANUAL: 'MANUAL', PREVENTIVO: 'PREVENTIVO', HALLAZGO: 'HALLAZGO' } as const;
export type OrigenOT = (typeof ORIGEN_OT)[keyof typeof ORIGEN_OT];

export const PRIORIDAD_OT = { BAJA: 'BAJA', MEDIA: 'MEDIA', ALTA: 'ALTA', CRITICA: 'CRITICA' } as const;
export type PrioridadOT = (typeof PRIORIDAD_OT)[keyof typeof PRIORIDAD_OT];
export const PRIORIDADES_OT: readonly PrioridadOT[] = Object.values(PRIORIDAD_OT);

export const ESTADO_ACTIVIDAD = { PENDIENTE: 'PENDIENTE', COMPLETADA: 'COMPLETADA' } as const;
export type EstadoActividad = (typeof ESTADO_ACTIVIDAD)[keyof typeof ESTADO_ACTIVIDAD];
export const ESTADOS_ACTIVIDAD: readonly EstadoActividad[] = Object.values(ESTADO_ACTIVIDAD);

export const ORIGEN_ACTIVIDAD = { HALLAZGO: 'HALLAZGO', EQUIPO: 'EQUIPO', MANUAL: 'MANUAL' } as const;
export type OrigenActividad = (typeof ORIGEN_ACTIVIDAD)[keyof typeof ORIGEN_ACTIVIDAD];
export const ORIGENES_ACTIVIDAD: readonly OrigenActividad[] = Object.values(ORIGEN_ACTIVIDAD);

// ---------------------------------------------------------------------------
// Entidades compartidas
// ---------------------------------------------------------------------------

/** Persona asignada — subset de `User` que exponen los endpoints de Mantenimiento. */
export const AsignadoSchema = z.object({ id: z.string(), nombre: z.string() });
export type Asignado = z.infer<typeof AsignadoSchema>;

// ---------------------------------------------------------------------------
// Orden de trabajo (OT)
// ---------------------------------------------------------------------------

export const TareaSchema = z.object({
  id: z.string(),
  texto: z.string(),
  hecha: z.boolean(),
  posicion: z.number(),
  /** Qué se hizo (checklist del taller); null mientras no se complete. */
  notas: z.string().nullable(),
  /** URL firmada de la foto de respaldo — el backend nunca expone la key. */
  fotoUrl: z.string().nullable(),
  /** Quién y cuándo la completó — el "ver detalle" de la tarjeta. */
  hechaPorNombre: z.string().nullable(),
  hechaAt: z.string().nullable(),
});
export type Tarea = z.infer<typeof TareaSchema>;

export const OrdenTrabajoSchema = z.object({
  id: z.string(),
  equipoId: z.string(),
  /** Hallazgo de Terreno que originó la operación, si aplica. */
  hallazgoId: z.string().nullable(),
  titulo: z.string(),
  estado: z.enum(ESTADO_OT),
  prioridad: z.enum(PRIORIDAD_OT),
  tipo: z.enum(TIPO_OT),
  origen: z.enum(ORIGEN_OT),
  origenDetalle: z.string().nullable(),
  /** Hito y vuelta de la pauta que originó la orden (solo las PREVENTIVAS que
   * crea el aviso del backend) — la tarjeta-checklist del tablero los usa. */
  pautaMilestone: z.number().nullable(),
  pautaCycle: z.number().nullable(),
  asignadoA: AsignadoSchema.nullable(),
  tareas: z.array(TareaSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OrdenTrabajo = z.infer<typeof OrdenTrabajoSchema>;

/** Envoltura `{ data, message }` — todas las respuestas del backend la usan. */
export const OrdenTrabajoListResponseSchema = z.object({ data: z.array(OrdenTrabajoSchema), message: z.string() });

export const OrdenTrabajoResponseSchema = z.object({ data: OrdenTrabajoSchema, message: z.string() });

/**
 * `POST /api/mantenimiento/ordenes` body (ADMIN/SUPERVISOR). `equipoId` y
 * `asignadoAId` son texto libre a propósito: Flota (selector de equipo) e
 * Inventario/Usuarios (selector de asignado) no exponen todavía un endpoint
 * consumible acá — ver TODOs en `OrdenesTrabajoView`.
 */
export const CreateOrdenSchema = z.object({
  equipoId: z.string().min(1, 'El equipo es obligatorio'),
  /** Al crear desde un hallazgo real: la OT nace ligada y el backend pasa el
   * hallazgo a EN_PROCESO en la misma transacción. */
  hallazgoId: z.string().optional(),
  titulo: z.string().min(1, 'El título es obligatorio'),
  prioridad: z.enum(PRIORIDAD_OT),
  tipo: z.enum(TIPO_OT),
  origen: z.enum(ORIGEN_OT),
  origenDetalle: z.string().optional(),
  asignadoAId: z.string().optional(),
});
export type CreateOrdenInput = z.infer<typeof CreateOrdenSchema>;

/**
 * `POST /api/mantenimiento/ordenes/historica` body (solo ADMIN) — mantención
 * hecha ANTES de usar la aplicación (historia previa de un equipo antiguo).
 * El backend crea una OT ya COMPLETADA con la tarea fechada en `fecha`, así
 * la ficha (`ultimaMantencion`) y el registro «Mantenciones» la tratan igual
 * que una mantención real del taller.
 */
export const CreateMantencionHistoricaSchema = z.object({
  /** Id de Flota o código interno — el backend acepta ambos. */
  equipoId: z.string().min(1, 'El equipo es obligatorio'),
  /** `YYYY-MM-DD`; el backend rechaza fechas futuras. */
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Indicá la fecha'),
  tipo: z.enum(TIPO_OT).optional(),
  titulo: z.string().min(1, 'Indicá qué mantención fue'),
  /** Quién la hizo — texto libre (puede ser un taller externo, no un usuario). */
  realizadaPor: z.string().optional(),
  /** Lectura al momento de la mantención: km si el equipo es liviano,
   * horómetro si es pesado (la unidad la decide el backend por `controlUnit`). */
  lectura: z.number().nonnegative().optional(),
  observaciones: z.string().optional(),
  /** Hito de la pauta que se hizo (la pizarra cuenta el próximo cambio desde
   * ahí). Con pauta el backend exige además `lectura` y que el hito exista. */
  milestone: z.number().int().min(1).optional(),
});
export type CreateMantencionHistoricaInput = z.infer<typeof CreateMantencionHistoricaSchema>;

/** Mismo rango que valida el backend (0 a 1.000.000). */
const LecturaMantencionSchema = z.number().min(0).max(1_000_000);

/** `PATCH /api/mantenimiento/ordenes/:id` body — parcial. Un campo omitido es
 * "sin cambio"; `asignadoAId: null` desasigna la orden (el DTO del backend acepta
 * `null` en un campo opcional). */
export const UpdateOrdenSchema = z.object({
  estado: z.enum(ESTADO_OT).optional(),
  asignadoAId: z.string().nullable().optional(),
  prioridad: z.enum(PRIORIDAD_OT).optional(),
  titulo: z.string().optional(),
  /** Cómo queda la unidad al cerrar ("Finalizar tarea"): el backend la
   * actualiza en Flota en la misma transacción. Solo junto a `estado:
   * COMPLETADA` — fuera de ese cruce responde 400. */
  equipmentStatus: z.enum(EQUIPMENT_STATUS).optional(),
  /** Lectura (h o km) al momento de la mantención de una OT PREVENTIVA: el
   * backend cuenta el próximo cambio desde ahí. Igual que `equipmentStatus`,
   * solo junto a `estado: COMPLETADA`. */
  lecturaMantencion: LecturaMantencionSchema.optional(),
});
export type UpdateOrdenInput = z.infer<typeof UpdateOrdenSchema>;

/** `PATCH /api/mantenimiento/ordenes/:ordenId/tareas/:tareaId` body. `notas`
 * y la foto (que la cola inyecta como `fotoKey`) son del checklist del
 * taller: al completar una tarea de una orden preventiva de la pauta. */
export const ToggleTareaSchema = z.object({
  hecha: z.boolean(),
  notas: z.string().optional(),
  /** Con la última tarea de una OT de pauta (la que la completa). */
  lecturaMantencion: LecturaMantencionSchema.optional(),
});

// ---------------------------------------------------------------------------
// Intervención (bitácora de una OT)
// ---------------------------------------------------------------------------

/**
 * Insumo consumido en una intervención. El backend todavía NO decrementa
 * stock ni devuelve el stock del insumo acá (solo `insumoId` + `cantidad`) —
 * la UI muestra la cantidad y marca el stock como "pendiente de Inventario",
 * nunca simula un stock antes/después.
 */
export const InsumoUsadoSchema = z.object({ id: z.string(), insumoId: z.string(), cantidad: z.number() });

export const IntervencionSchema = z.object({
  id: z.string(),
  ordenId: z.string(),
  tipo: z.enum(TIPO_OT),
  detalle: z.string(),
  horasHombre: z.number(),
  horometro: z.number().nullable(),
  /** URL firmada de la PRIMERA foto del cierre (el backend nunca expone la
   * key) — se mantiene por compatibilidad; la galería usa `fotoUrls`. */
  fotoUrl: z.string().nullable(),
  /** Todas las fotos del cierre (hasta 10), firmadas y en orden. `[]` si el
   * backend todavía no manda el campo. */
  fotoUrls: z.array(z.string()).default([]),
  soloLectura: z.boolean(),
  /** Nombre de quien la realizó — null en filas viejas o cuenta borrada;
   * opcional para tolerar un backend que aún no manda el campo. */
  realizadaPor: z.string().nullable().optional(),
  insumos: z.array(InsumoUsadoSchema),
  fecha: z.string(),
});
export type Intervencion = z.infer<typeof IntervencionSchema>;

export const IntervencionListResponseSchema = z.object({ data: z.array(IntervencionSchema), message: z.string() });

/**
 * `POST /api/mantenimiento/ordenes/:id/intervenciones` body (MANTENEDOR).
 * `insumoId` es texto libre — Inventario no expone todavía un selector de
 * insumos consumible acá (el cierre real usa el selector de `FinishTaskModal`).
 */
export const CreateIntervencionInsumoSchema = z.object({
  insumoId: z.string().min(1, 'El insumo es obligatorio'),
  // El backend valida `@IsInt() @Min(1)`.
  cantidad: z.number().int('La cantidad debe ser un número entero').min(1, 'La cantidad debe ser mayor a 0'),
});

export const CreateIntervencionSchema = z
  .object({
    tipo: z.enum(TIPO_OT),
    detalle: z.string().min(1, 'El detalle es obligatorio'),
    /** Opcional: el cierre del taller ya no lo pide (el backend lo deja en 0). */
    horasHombre: z.number().min(0, 'Debe ser 0 o mayor').optional(),
    horometro: z.number().min(0, 'Debe ser 0 o mayor').optional(),
    /** Bodega de la que salen los insumos — el backend descuenta stock REAL
     * de ella (`StockService.issue`), por eso es obligatoria si hay insumos. */
    branchId: z.string().optional(),
    insumos: z.array(CreateIntervencionInsumoSchema).optional(),
  })
  .superRefine((values, ctx) => {
    if ((values.insumos?.length ?? 0) > 0 && !values.branchId) {
      ctx.addIssue({ code: 'custom', path: ['branchId'], message: 'Elige la bodega de la que salen los insumos' });
    }
  });
export type CreateIntervencionInput = z.infer<typeof CreateIntervencionSchema>;

/**
 * `POST /api/mantenimiento/ordenes/:id/finalizar` — «Finalizar tarea» en una
 * sola transacción: la intervención de cierre (con su descuento de stock), el
 * paso a COMPLETADA, el estado en que queda el equipo y el ancla de la
 * mantención se guardan juntos o no se guarda nada. El `id` es el de la
 * intervención y hace idempotente el reenvío de la cola.
 */
export type FinalizarOrdenInput = CreateIntervencionInput & {
  id: string;
  /** Cómo queda la unidad (Operativo/Inoperativo). */
  equipmentStatus?: EquipmentStatus;
  /** Solo OT PREVENTIVA: la lectura al momento de la mantención. */
  lecturaMantencion?: number;
  /** PREVENTIVA hecha a mano que el mantenedor declara como la mantención de
   * la pauta: solo así el backend la cuenta como la próxima (ver
   * `preguntaSiEsPauta`). */
  isScheduledService?: boolean;
  /** Las fotos del cierre (hasta 10), ya subidas: las pone el replay de la
   * cola (`fotoKeys.<i>`), nunca el formulario. */
  fotoKeys?: string[];
};

/** Respuesta de `/finalizar`: la orden ya COMPLETADA y su intervención de cierre. */
export const FinalizarOrdenResultSchema = z.object({ orden: OrdenTrabajoSchema, intervencion: IntervencionSchema });
export type FinalizarOrdenResult = z.infer<typeof FinalizarOrdenResultSchema>;

// ---------------------------------------------------------------------------
// Bitácora del taller — form "Nueva operación" (diseño Mantenedor Taller)
// ---------------------------------------------------------------------------

/**
 * Lo que pide el formulario de la Bitácora: equipo + tipo + nombre, y el
 * hallazgo asociado solo cuando es correctiva. La prioridad no se pide (el
 * diseño no la muestra); `toCreateOrdenInput` fija MEDIA.
 */
export const LogOperationFormSchema = z.object({
  equipoId: z.string().min(1, 'El equipo es obligatorio'),
  tipo: z.enum(TIPO_OT),
  hallazgo: z.string().optional(),
  titulo: z.string().min(1, 'El nombre es obligatorio'),
});
export type LogOperationFormValues = z.infer<typeof LogOperationFormSchema>;

/**
 * Traduce el form al body real de `POST /ordenes`: correctiva con hallazgo →
 * origen HALLAZGO (con el texto como `origenDetalle`); correctiva sin
 * hallazgo → MANUAL; preventiva → PREVENTIVO (el hallazgo no aplica y se
 * descarta). `origenDetalle` se omite en vez de mandarse vacío — el backend
 * corre con `forbidNonWhitelisted`.
 */
export function toCreateOrdenInput(values: LogOperationFormValues): CreateOrdenInput {
  const hallazgo = values.hallazgo?.trim();
  const base = {
    equipoId: values.equipoId,
    titulo: values.titulo.trim(),
    prioridad: PRIORIDAD_OT.MEDIA,
    tipo: values.tipo,
  };
  if (values.tipo === TIPO_OT.PREVENTIVA) {
    return { ...base, origen: ORIGEN_OT.PREVENTIVO };
  }
  return hallazgo
    ? { ...base, origen: ORIGEN_OT.HALLAZGO, origenDetalle: hallazgo }
    : { ...base, origen: ORIGEN_OT.MANUAL };
}

// ---------------------------------------------------------------------------
// Umbral preventivo
// ---------------------------------------------------------------------------

export const UmbralSchema = z.object({
  id: z.string(),
  tipoEquipo: z.string(),
  tipoMantencion: z.string(),
  umbralHoras: z.number(),
});
export type Umbral = z.infer<typeof UmbralSchema>;

export const UmbralListResponseSchema = z.object({ data: z.array(UmbralSchema), message: z.string() });

/** `POST /api/mantenimiento/umbrales` body (ADMIN). */
export const CreateUmbralSchema = z.object({
  tipoEquipo: z.string().min(1, 'El tipo de equipo es obligatorio'),
  tipoMantencion: z.string().min(1, 'El tipo de mantención es obligatorio'),
  // El backend valida `@IsInt()`.
  umbralHoras: z.number().int('El umbral debe ser un número entero').min(1, 'El umbral debe ser mayor a 0'),
});
export type CreateUmbralInput = z.infer<typeof CreateUmbralSchema>;

// ---------------------------------------------------------------------------
// Actividad (tarea asignada fuera de una OT)
// ---------------------------------------------------------------------------

export const ActividadSchema = z.object({
  id: z.string(),
  descripcion: z.string(),
  origen: z.enum(ORIGEN_ACTIVIDAD),
  referencia: z.string().nullable(),
  asignadoA: AsignadoSchema.nullable(),
  equipoId: z.string().nullable(),
  hallazgoId: z.string().nullable(),
  estado: z.enum(ESTADO_ACTIVIDAD),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Actividad = z.infer<typeof ActividadSchema>;

export const ActividadListResponseSchema = z.object({ data: z.array(ActividadSchema), message: z.string() });

/**
 * `POST /api/mantenimiento/actividades` body (ADMIN/SUPERVISOR). `equipoId`/
 * `hallazgoId` quedan como texto libre (Flota/Hallazgos aún no exponen un
 * selector real) y `asignadoAId` también, ver TODOs en `ActividadesView`.
 */
export const CreateActividadSchema = z.object({
  descripcion: z.string().min(1, 'La descripción es obligatoria'),
  origen: z.enum(ORIGEN_ACTIVIDAD),
  referencia: z.string().optional(),
  asignadoAId: z.string().optional(),
  equipoId: z.string().optional(),
  hallazgoId: z.string().optional(),
});
export type CreateActividadInput = z.infer<typeof CreateActividadSchema>;

/** `PATCH /api/mantenimiento/actividades/:id` body. */
export const UpdateActividadSchema = z.object({ estado: z.enum(ESTADO_ACTIVIDAD) });
export type UpdateActividadInput = z.infer<typeof UpdateActividadSchema>;

/** Los campos editables de una orden tal como los guarda el servidor: la forma de
 * la base de una edición (sin asignado es `null`). */
export interface OrdenFields {
  estado: EstadoOT;
  asignadoAId: string | null;
  prioridad: PrioridadOT;
  titulo: string;
}

/** `DELETE /api/mantenimiento/ordenes/:id`. */
export const EliminarOrdenResponseSchema = z.object({
  data: z.object({ registradaComoHecha: z.boolean() }),
  message: z.string(),
});

/** Opciones al eliminar: una preventiva de la pauta que ya se hizo se
 * registra como hecha (con su lectura, o la actual del equipo). */
export interface EliminarOrdenOpciones {
  yaHecha?: boolean;
  lecturaMantencion?: number;
}
