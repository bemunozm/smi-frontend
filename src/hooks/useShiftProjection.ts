import { useMemo } from 'react';

import {
  esActual,
  fechaHoraCorta,
  mapCardToTarjeta,
  primeroLasMias,
  SIN_CONDUCTOR,
  type TarjetaTurno,
} from './shift-register-helpers';
import type { CloseCardOp, HttpWriteOp, OpenCardOp, OutboxOp, RegisterClosedCardOp } from '../offline/db';
import { contextoTurno, esTurnoPasado, fechaDeTurno, turnoDe, type ContextoTurno } from '../lib/turno';
import type { Equipment } from '../types/equipment';
import type { Operator } from '../types/operator';
import type { ShiftCardResponse } from '../types/shift';

/** Apertura pendiente en el outbox → tarjeta sintética 'curso', con
 * `sinSincronizar: true`. Equipo/operador se resuelven contra los catálogos
 * ya cargados (`useEquipment`/`useOperators`) — si todavía no están (ej.
 * arranque en frío sin caché), se muestra un guion en vez de romper. */
function mapOpenOpToTarjeta(
  op: OpenCardOp,
  ctx: ContextoTurno,
  equipos: Equipment[],
  operadores: Operator[],
  supervisor: string,
  rolTemporal: boolean,
): TarjetaTurno {
  const equipo = equipos.find((e) => e.id === op.payload.equipoId);
  const operador = operadores.find((o) => o.id === op.payload.operatorId);
  const grupo = esActual(op.payload.shiftDate, op.payload.shiftType, ctx) ? 'actual' : 'anterior';
  const liviano = equipo?.equipmentClass === 'LIGHT';
  return {
    id: op.id,
    equipoId: op.payload.equipoId,
    equipo: equipo?.internalCode ?? '—',
    tipo: equipo?.type ?? '—',
    operador: operador?.name ?? (op.payload.operatorId ? 'Operador' : SIN_CONDUCTOR),
    operatorId: op.payload.operatorId ?? null,
    inicial: op.payload.valorInicial,
    adBlue: false,
    grupo,
    turnoFecha: op.payload.shiftDate,
    turnoTipo: op.payload.shiftType,
    estado: 'curso',
    supervisor,
    supervisorId: op.userId,
    sinSincronizar: true,
    arrastrada: !liviano && grupo === 'anterior',
    liviano,
    // Lo mismo que decidirá el servidor: del supervisor temporal es temporal,
    // salvo la camioneta que abrió desde «Mi camioneta».
    temporal: rolTemporal && op.payload.camioneta !== true,
    abiertaEl: fechaHoraCorta(op.payload.capturedAt),
    abiertaIso: op.payload.capturedAt,
  };
}

/** Superpone un cierre pendiente del outbox sobre la tarjeta base (servidor
 * o una apertura pendiente) — la tarjeta base "gana" en los campos que no
 * cambian (equipo, tipo, operador, supervisor, inicial). */
function overlayCloseOp(
  base: TarjetaTurno,
  op: CloseCardOp,
  ctx: ContextoTurno,
  supervisor: string,
  userId: string | undefined,
): TarjetaTurno {
  const { shiftDate, shiftType } = op.payload.input;
  return {
    ...base,
    estado: 'cerrada',
    final: op.payload.input.valorFinal,
    litros: op.payload.input.fuelLiters,
    adBlue: op.payload.input.adBlue ?? false,
    adBlueLitros: op.payload.input.adBlueLiters,
    observaciones: op.payload.input.observaciones ?? base.observaciones,
    motivoSinCarga: op.payload.input.noFuelReason,
    cerradaA: new Date(op.payload.input.capturedAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }),
    cerradaIso: op.payload.input.capturedAt,
    sinSincronizar: true,
    arrastrada: false,
    cerradaPor: supervisor,
    cerradaPorId: userId,
    cerradaEnActual: shiftDate != null && shiftType != null && esActual(shiftDate, shiftType, ctx),
  };
}

/** Backfill pendiente en el outbox (`registerClosedCard`) → tarjeta sintética
 * ya CERRADA de su día histórico, con `sinSincronizar: true`. Nunca pasa por
 * el estado 'curso': la tarjeta nace cerrada también en el servidor. */
function mapRegisterClosedOpToTarjeta(
  op: RegisterClosedCardOp,
  ctx: ContextoTurno,
  equipos: Equipment[],
  operadores: Operator[],
  supervisor: string,
): TarjetaTurno {
  const equipo = equipos.find((e) => e.id === op.payload.equipoId);
  const operador = operadores.find((o) => o.id === op.payload.operatorId);
  const actual = esActual(op.payload.shiftDate, op.payload.shiftType, ctx);
  const liviano = equipo?.equipmentClass === 'LIGHT';
  return {
    id: op.id,
    equipoId: op.payload.equipoId,
    equipo: equipo?.internalCode ?? '—',
    tipo: equipo?.type ?? '—',
    operador: operador?.name ?? (op.payload.operatorId ? 'Operador' : SIN_CONDUCTOR),
    operatorId: op.payload.operatorId ?? null,
    inicial: op.payload.valorInicial,
    final: op.payload.valorFinal,
    litros: op.payload.fuelLiters,
    adBlue: op.payload.adBlue ?? false,
    adBlueLitros: op.payload.adBlueLiters,
    observaciones: op.payload.observaciones,
    grupo: actual ? 'actual' : 'anterior',
    // El turno REAL de la tarjeta (histórico) — mismo criterio que la
    // apertura pendiente: el historial de cerradas rotula con esto.
    turnoFecha: op.payload.shiftDate,
    turnoTipo: op.payload.shiftType,
    estado: 'cerrada',
    supervisor,
    supervisorId: op.userId,
    sinSincronizar: true,
    arrastrada: false,
    liviano,
    temporal: false,
    abiertaEl: fechaHoraCorta(op.payload.capturedAt),
    abiertaIso: op.payload.capturedAt,
    cerradaA: new Date(op.payload.capturedAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }),
    cerradaIso: op.payload.capturedAt,
    cerradaPor: supervisor,
    cerradaPorId: op.userId,
    cerradaEnActual: actual,
  };
}

const numero = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

/** Superpone una edición pendiente (`PATCH /shift-cards/:id` en el outbox) sobre
 * la tarjeta: lo que se ve ya es lo que quedará cuando el servidor lo confirme.
 * Las ediciones llegan en orden `seq`, así la última gana. */
function overlayEditOp(base: TarjetaTurno, op: HttpWriteOp, operadores: Operator[]): TarjetaTurno {
  const { body } = op;
  const operatorId = typeof body.operatorId === 'string' ? body.operatorId : undefined;
  const adBlue = typeof body.adBlue === 'boolean' ? body.adBlue : (base.adBlue ?? false);
  return {
    ...base,
    ...(operatorId ? { operatorId, operador: operadores.find((o) => o.id === operatorId)?.name ?? base.operador } : {}),
    inicial: numero(body.valorInicial) ?? base.inicial,
    final: numero(body.valorFinal) ?? base.final,
    litros: numero(body.fuelLiters) ?? base.litros,
    adBlue,
    // `adBlue: false` sin litros los borra en el servidor.
    adBlueLitros: !adBlue ? undefined : (numero(body.adBlueLiters) ?? base.adBlueLitros),
    observaciones: typeof body.observaciones === 'string' ? body.observaciones || undefined : base.observaciones,
    edicionSinSincronizar: true,
    edicionRequiereAtencion: base.edicionRequiereAtencion || op.status === 'needs_attention',
  };
}

/** `SEM 03`, `SEM 03 y SEM 06`, `CA-1, CA-2 y CA-3`. */
function listaCodigos(codigos: string[]): string {
  if (codigos.length <= 1) return codigos.join('');
  return `${codigos.slice(0, -1).join(', ')} y ${codigos[codigos.length - 1]}`;
}

/**
 * Quién tiene cada equipo ocupado y desde cuándo, agrupado por supervisor:
 * «SEM 03 y SEM 06 están ocupados por Johan Ibaceta desde dom 13/12 21:51».
 * Si alguno es de un turno que ya terminó, se dice qué hacer: muchas veces ese
 * supervisor SÍ lo cerró, pero sin señal, y el cierre sigue en su teléfono
 * (SEM 03/06, 14-12-2026). Antes el selector solo decía «2 equipos no
 * aparecen porque están ocupados», sin decir de quién.
 */
function frasesOcupados(ocupados: Equipment[], ahora: Date): string[] {
  const reloj = contextoTurno(ahora);
  const grupos = new Map<string, { quien: string | null; codigos: string[]; desde: Date | null; viejo: boolean }>();
  for (const equipo of ocupados) {
    const turno = equipo.openShift!;
    const quien = turno.supervisorName ?? null;
    const fecha = new Date(turno.fecha);
    // Sin fecha legible no se puede decir desde cuándo ni si es de otro turno.
    const desde = Number.isNaN(fecha.getTime()) ? null : fecha;
    const viejo = desde != null && esTurnoPasado(fechaDeTurno(desde), turnoDe(desde), reloj);
    const clave = `${quien ?? ''}|${viejo}`;
    const grupo = grupos.get(clave);
    if (grupo) {
      grupo.codigos.push(equipo.internalCode);
      if (desde && (grupo.desde == null || desde < grupo.desde)) grupo.desde = desde;
    } else {
      grupos.set(clave, { quien, codigos: [equipo.internalCode], desde, viejo });
    }
  }
  const frases = [...grupos.values()].map(({ quien, codigos, desde }) => {
    const verbo = codigos.length === 1 ? 'está ocupado' : 'están ocupados';
    const cuando = desde ? ` desde ${fechaHoraCorta(desde.toISOString())}` : '';
    return `${listaCodigos(codigos)} ${verbo}${quien ? ` por ${quien}` : ''}${cuando}.`;
  });
  if ([...grupos.values()].some((g) => g.viejo)) {
    frases.push(
      'Si es de un turno que ya terminó, puede que lo hayan cerrado sin señal: pídele a ese supervisor que abra la app con internet para que se envíe.',
    );
  }
  return frases;
}

function construirHintEquipo(enTaller: Equipment[], ocupados: Equipment[], ahora: Date = new Date()): string {
  const partes: string[] = [];
  if (enTaller.length === 1) {
    partes.push(`${enTaller[0]!.internalCode} no aparece porque no está operativo.`);
  } else if (enTaller.length > 1) {
    partes.push(`${enTaller.length} equipos no aparecen porque no están operativos.`);
  }

  if (ocupados.length > 0) partes.push(...frasesOcupados(ocupados, ahora));

  return partes.length > 0
    ? `Solo equipos operativos y libres. ${partes.join(' ')}`
    : 'Solo equipos operativos y libres.';
}

export interface UseShiftProjectionParams {
  ctx: ContextoTurno;
  equipos: Equipment[];
  operadores: Operator[];
  tarjetasServidor: ShiftCardResponse[];
  ops: OutboxOp[];
  supervisor: string;
  userId: string | undefined;
  /** Carga histórica de un día de negocio PASADO: el estado ACTUAL del
   * equipo no dice nada de ese día, así que los pesados no operativos
   * también entran en `disponibles` (misma relajación que hace el backend) y
   * un equipo con tarjeta abierta HOY tampoco se excluye — el backfill crea
   * la tarjeta ya cerrada (`POST /shift-cards/closed`), nunca compite por el
   * "slot" de tarjeta abierta del equipo. */
  modoDiaPasado?: boolean;
  /** Quien mira es supervisor temporal: sus aperturas pendientes son
   * temporales (van al informe) salvo las de «Mi camioneta». */
  rolTemporal?: boolean;
}

export interface UseShiftProjectionResult {
  tarjetas: TarjetaTurno[];
  abiertasActual: TarjetaTurno[];
  abiertasAnterior: TarjetaTurno[];
  cerradas: TarjetaTurno[];
  /** Los pesados abiertos en este turno — los que entran en el reporte de
   * salida (las camionetas no van). */
  enCurso: TarjetaTurno[];
  /** Livianos: van aparte, abiertos sin importar el turno (se cierran cuando
   * se carga combustible, a veces 24 o 48 h después y por otro supervisor). */
  livianosAbiertos: TarjetaTurno[];
  livianosCerrados: TarjetaTurno[];
  /** Pesados operativos y libres. */
  disponibles: Equipment[];
  /** Livianos operativos y libres. */
  disponiblesLivianos: Equipment[];
  enTaller: Equipment[];
  /** Texto único ya armado para el `hint` del selector de equipo — junta
   * "en taller" y "ocupado" en una sola frase. */
  equipoHint: string;
}

/**
 * Proyección offline-first: servidor (`tarjetasServidor`) + outbox
 * (`ops`), merge por id, MÁS los equipos disponibles para abrir una tarjeta
 * nueva (operativos y sin turno abierto). Sub-hook de `useShiftRegister`.
 */
export function useShiftProjection({
  ctx,
  equipos,
  operadores,
  tarjetasServidor,
  ops,
  supervisor,
  userId,
  modoDiaPasado = false,
  rolTemporal = false,
}: UseShiftProjectionParams): UseShiftProjectionResult {
  const opsAbrir = useMemo(() => ops.filter((op): op is OpenCardOp => op.type === 'openCard'), [ops]);
  // Un cierre que el servidor RECHAZÓ (`needs_attention`) no se superpone: la
  // tarjeta sigue abierta en el servidor y el equipo sigue ocupado. Pintarla
  // cerrada hacía creer al supervisor que ya la había cerrado, mientras el
  // siguiente turno veía el equipo tomado a su nombre (SEM 03/06, 14-12).
  const opsCerrarTodos = useMemo(() => ops.filter((op): op is CloseCardOp => op.type === 'closeCard'), [ops]);
  const opsCerrar = useMemo(() => opsCerrarTodos.filter((op) => op.status !== 'needs_attention'), [opsCerrarTodos]);
  const opsCerrarRechazados = useMemo(
    () => opsCerrarTodos.filter((op) => op.status === 'needs_attention'),
    [opsCerrarTodos],
  );
  const opsRegistrarCerrada = useMemo(
    () => ops.filter((op): op is RegisterClosedCardOp => op.type === 'registerClosedCard'),
    [ops],
  );

  const opsEditar = useMemo(
    () => ops.filter((op): op is HttpWriteOp => op.type === 'httpWrite' && op.endpoint === 'shiftCard.edit'),
    [ops],
  );

  const tarjetas = useMemo(() => {
    const porId = new Map<string, TarjetaTurno>();
    tarjetasServidor.forEach((card) => porId.set(card.id, mapCardToTarjeta(card, ctx)));
    // El servidor gana: una apertura pendiente cuyo id YA tiene tarjeta de
    // servidor es una que el replay ya confirmó pero cuyo `delete` en Dexie
    // todavía no se reflejó en este render — se ignora la sintética.
    opsAbrir.forEach((op) => {
      if (porId.has(op.id)) return;
      porId.set(op.id, mapOpenOpToTarjeta(op, ctx, equipos, operadores, supervisor, rolTemporal));
    });
    // Backfill pendiente: mismo criterio que la apertura (el servidor gana).
    opsRegistrarCerrada.forEach((op) => {
      if (porId.has(op.id)) return;
      porId.set(op.id, mapRegisterClosedOpToTarjeta(op, ctx, equipos, operadores, supervisor));
    });
    // Un cierre pendiente se superpone sobre la que ya esté en el mapa
    // (servidor o apertura pendiente) — si no hay base (no debería pasar,
    // el orden FIFO garantiza la apertura antes), se ignora en silencio.
    opsCerrar.forEach((op) => {
      const base = porId.get(op.payload.cardId);
      if (!base) return;
      porId.set(op.payload.cardId, overlayCloseOp(base, op, ctx, supervisor, userId));
    });
    opsCerrarRechazados.forEach((op) => {
      const base = porId.get(op.payload.cardId);
      if (!base) return;
      porId.set(op.payload.cardId, {
        ...base,
        cierreRequiereAtencion: true,
        cierreError: op.lastError?.message,
      });
    });
    opsEditar.forEach((op) => {
      const id = op.params.id;
      const base = id ? porId.get(id) : undefined;
      if (id && base) porId.set(id, overlayEditOp(base, op, operadores));
    });
    return Array.from(porId.values());
  }, [
    tarjetasServidor,
    opsAbrir,
    opsRegistrarCerrada,
    opsCerrar,
    opsCerrarRechazados,
    opsEditar,
    ctx,
    equipos,
    operadores,
    supervisor,
    userId,
    rolTemporal,
  ]);

  const pesadas = tarjetas.filter((t) => !t.liviano);
  const abiertas = pesadas.filter((t) => t.estado === 'curso');
  const cerradas = pesadas.filter((t) => t.estado === 'cerrada');
  const abiertasActual = abiertas.filter((t) => t.grupo === 'actual');
  const abiertasAnterior = abiertas.filter((t) => t.grupo === 'anterior');
  // Las camionetas que abrió este supervisor van primero (y se destacan en la vista).
  const livianosAbiertos = primeroLasMias(
    tarjetas.filter((t) => t.liviano && t.estado === 'curso'),
    userId,
  );
  const livianosCerrados = tarjetas.filter((t) => t.liviano && t.estado === 'cerrada');
  // Solo pesados: las camionetas no «salen» por turno (quedan abiertas hasta
  // la carga de combustible) y no van al reporte de salida (13/11/2026).
  const enCurso = abiertasActual;

  // Ids de cierre pendientes, por el id de la tarjeta que cierran — usado
  // para las dos correcciones de `disponibles` de abajo.
  const cierreCardIds = useMemo(() => new Set(opsCerrar.map((op) => op.payload.cardId)), [opsCerrar]);

  /**
   * Solo equipos operativos y SIN turno abierto. `e.openShift` (server)
   * sigue siendo la fuente para "ocupado por OTRO supervisor" — `GET
   * /shift-cards/mine` de un SUPERVISOR no trae las tarjetas ajenas, así que
   * un outbox local no podría reconstruir esa señal. Encima:
   * - se excluye el equipo de una apertura MÍA todavía pendiente en el
   *   outbox (el servidor no la conoce todavía, `openShift` seguiría null);
   * - se libera el equipo de una tarjeta MÍA con un cierre pendiente: el
   *   servidor la sigue viendo abierta, pero el orden FIFO del replay
   *   garantiza que ese cierre viaja antes que cualquier apertura nueva.
   */
  const pendingOpenEquipoIds = useMemo(
    () => new Set(opsAbrir.filter((op) => !cierreCardIds.has(op.id)).map((op) => op.payload.equipoId)),
    [opsAbrir, cierreCardIds],
  );
  const pendingClosedEquipoIds = useMemo(() => {
    const ids = new Set<string>();
    tarjetasServidor.forEach((card) => {
      if (card.closedAt == null && cierreCardIds.has(card.id)) ids.add(card.equipoId);
    });
    return ids;
  }, [tarjetasServidor, cierreCardIds]);

  const libres = useMemo(
    () =>
      equipos.filter(
        (e) =>
          (e.status === 'OPERATIONAL' || (modoDiaPasado && e.equipmentClass !== 'LIGHT')) &&
          // El presente no interfiere en el pasado: una tarjeta abierta HOY
          // (del servidor o pendiente en el outbox) no excluye al equipo del
          // backfill — su tarjeta histórica nace cerrada y no la toca.
          (modoDiaPasado || e.openShift == null || pendingClosedEquipoIds.has(e.id)) &&
          (modoDiaPasado || !pendingOpenEquipoIds.has(e.id)),
      ),
    [equipos, modoDiaPasado, pendingClosedEquipoIds, pendingOpenEquipoIds],
  );
  const disponibles = useMemo(() => libres.filter((e) => e.equipmentClass !== 'LIGHT'), [libres]);
  const disponiblesLivianos = useMemo(() => libres.filter((e) => e.equipmentClass === 'LIGHT'), [libres]);
  const enTaller = useMemo(
    () => equipos.filter((e) => e.status !== 'OPERATIONAL' && e.equipmentClass !== 'LIGHT'),
    [equipos],
  );

  // Equipos que YA aparecen en mis propias tarjetas abiertas (`tarjetasServidor`
  // — para SUPERVISOR es "mías", para ADMIN es "todas", ver `ShiftsService.
  // mine`). Solo afecta el HINT de "ocupado": decir "CN-007 está ocupado por
  // Supervisor SMI" cuando el que mira la pantalla ES Supervisor SMI es
  // redundante — la tarjeta ya está listada a la derecha. `disponibles` los
  // sigue excluyendo igual (la regla no distingue de quién es el turno abierto).
  const equipoIdsConTarjetaPropiaAbierta = useMemo(
    () => new Set(tarjetasServidor.filter((c) => c.closedAt == null).map((c) => c.equipoId)),
    [tarjetasServidor],
  );
  const ocupados = useMemo(
    () =>
      equipos.filter(
        (e) =>
          e.equipmentClass !== 'LIGHT' &&
          e.status === 'OPERATIONAL' &&
          e.openShift != null &&
          !equipoIdsConTarjetaPropiaAbierta.has(e.id),
      ),
    [equipos, equipoIdsConTarjetaPropiaAbierta],
  );
  // Con los no operativos Y los ocupados ya elegibles en modo día pasado, el
  // hint de "no aparecen" mentiría.
  const equipoHint = useMemo(
    () => construirHintEquipo(modoDiaPasado ? [] : enTaller, modoDiaPasado ? [] : ocupados),
    [modoDiaPasado, enTaller, ocupados],
  );

  return {
    tarjetas,
    abiertasActual,
    abiertasAnterior,
    cerradas,
    enCurso,
    livianosAbiertos,
    livianosCerrados,
    disponibles,
    disponiblesLivianos,
    enTaller,
    equipoHint,
  };
}
