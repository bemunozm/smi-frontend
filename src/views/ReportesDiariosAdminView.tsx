import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertDialog, Button, Card, Modal, Spinner, Table } from '@heroui/react';
import { Chip } from '../components/ui/Chip';
import { MonthHeaderRow } from '../components/ui/MonthHeader';
import { SortControl } from '../components/ui/SortControl';
import { sortableHeader } from '../components/ui/SortableHeader';
import { DESKTOP_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { useMonthGroups } from '../hooks/useMonthGroups';

import { usePermissions } from '../hooks/usePermissions';
import { usePastShiftSummary } from '../hooks/usePastShiftSummary';
import { useEliminarReporteDiario, useReportesDiarios } from '../hooks/useReporteDiario';
import { canDeleteReporteDiario } from '../lib/permissions';
import { ROLES } from '../types/roles';
import { RESPONSIVE_SHEET_DIALOG_WIDE_CLASS } from '../components/flota/modal-styles';
import { NUM_CL } from '../lib/dashboard-format';
import { isAscendingDateSort, monthKeyOfDay } from '../lib/month-groups';
import { describeSort, type SortMeta } from '../lib/sort-description';
import { compareText, sortRows, toTimestamp, type SortColumn, type TableSort } from '../lib/table-sort';
import { fromDateOnly } from '../lib/turno';
import { SECCIONES, SECCION_LABEL, TRASPASO_LABEL } from '../types/reporte-diario';
import type { ReporteDiario } from '../types/reporte-diario';

const TURNO_LABEL: Record<string, string> = { DIURNO: 'Diurno', NOCTURNO: 'Nocturno' };

/** `fecha` es un `@db.Date` serializado (T00:00:00.000Z): el día válido es el
 * de la parte de fecha, nunca `new Date(iso)` directo (corre el día en Chile). */
function diaDe(reporte: ReporteDiario): string {
  return reporte.fecha.slice(0, 10);
}

function formatFechaReporte(reporte: ReporteDiario): string {
  return new Intl.DateTimeFormat('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }).format(
    fromDateOnly(diaDe(reporte)),
  );
}

/** Vueltas totales del reporte: Σ camiones × vueltas por camión de cada sección. */
function vueltasTotales(reporte: ReporteDiario): number {
  return reporte.produccion.reduce((acc, p) => acc + p.camiones * p.vueltasPorCamion, 0);
}

/** Encabezado corto de cada sección en la tabla (el largo vive en `SECCION_LABEL`). */
const SECCION_COLUMNA: Record<(typeof SECCIONES)[number], string> = {
  INTERNOS: 'Internos',
  MINA_CALETA: 'Mina Caleta',
  MINERAS: 'Mineras',
};

/** Mes (`YYYY-MM`) del día del reporte: texto puro, sin pasar por Date. */
const mesDe = (reporte: ReporteDiario): string => monthKeyOfDay(diaDe(reporte));

/** Orden real de los turnos dentro de un día: el diurno va antes que el nocturno. */
const TURNO_ORDEN: Record<string, number> = { DIURNO: 0, NOCTURNO: 1 };
const turnoOrden = (turno: string): number => TURNO_ORDEN[turno] ?? 9;

/** Desempate cronológico: día del reporte, luego turno (Diurno antes que Nocturno), luego supervisor. */
const porTurnoReportado = (a: ReporteDiario, b: ReporteDiario): number =>
  (toTimestamp(diaDe(a)) ?? 0) - (toTimestamp(diaDe(b)) ?? 0) ||
  turnoOrden(a.turno) - turnoOrden(b.turno) ||
  compareText(a.supervisorNombre, b.supervisorNombre);

/** Vueltas de una sección; sin vueltas (la celda muestra «—») = vacío, siempre al final. */
function vueltasSeccion(reporte: ReporteDiario, seccion: (typeof SECCIONES)[number]): number | null {
  const p = reporte.produccion.find((x) => x.seccion === seccion);
  const vueltas = p ? p.camiones * p.vueltasPorCamion : 0;
  return vueltas > 0 ? vueltas : null;
}

/** Columnas ordenables (el `id` es el de `Table.Column`). */
const COLUMNAS_ORDEN: Record<string, SortColumn<ReporteDiario>> = {
  fecha: { kind: 'date', value: (r) => diaDe(r), tiebreak: porTurnoReportado },
  turno: { kind: 'number', value: (r) => turnoOrden(r.turno), tiebreak: porTurnoReportado },
  supervisor: { kind: 'text', value: (r) => r.supervisorNombre, tiebreak: porTurnoReportado },
  INTERNOS: { kind: 'number', value: (r) => vueltasSeccion(r, 'INTERNOS'), tiebreak: porTurnoReportado },
  MINA_CALETA: { kind: 'number', value: (r) => vueltasSeccion(r, 'MINA_CALETA'), tiebreak: porTurnoReportado },
  MINERAS: { kind: 'number', value: (r) => vueltasSeccion(r, 'MINERAS'), tiebreak: porTurnoReportado },
  total: { kind: 'number', value: vueltasTotales, tiebreak: porTurnoReportado },
  observaciones: { kind: 'text', value: (r) => r.observaciones, tiebreak: porTurnoReportado },
};

const OPCIONES_ORDEN: SortMeta[] = [
  { id: 'fecha', label: 'Fecha', reading: 'date' },
  { id: 'turno', label: 'Turno', reading: ['diurno primero', 'nocturno primero'] },
  { id: 'supervisor', label: 'Supervisor', reading: 'text' },
  { id: 'INTERNOS', label: 'Internos', reading: 'number' },
  { id: 'MINA_CALETA', label: 'Mina Caleta', reading: 'number' },
  { id: 'MINERAS', label: 'Mineras', reading: 'number' },
  { id: 'total', label: 'Total vueltas', reading: 'number' },
  { id: 'observaciones', label: 'Observaciones', reading: 'text' },
];

/** Por defecto: el turno más reciente primero. */
const ORDEN_INICIAL: TableSort = { column: 'fecha', direction: 'descending' };

/** Celda de una sección: las vueltas y, abajo, camiones × vueltas por camión.
 * Pedido del cliente (16/11/2026): ver el desglose sin abrir el reporte. */
function CeldaSeccion({ reporte, seccion }: { reporte: ReporteDiario; seccion: (typeof SECCIONES)[number] }) {
  const p = reporte.produccion.find((x) => x.seccion === seccion);
  if (!p || p.camiones * p.vueltasPorCamion === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-col items-end leading-tight">
      <span className="font-mono text-sm font-semibold text-foreground">
        {NUM_CL.format(p.camiones * p.vueltasPorCamion)}
      </span>
      <span className="font-mono text-[11.5px] text-muted-foreground">
        {NUM_CL.format(p.camiones)} × {NUM_CL.format(p.vueltasPorCamion)}
      </span>
    </span>
  );
}

function Dato({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3.5 border-t border-separator py-2.5">
      <span className="shrink-0 text-[11px] font-bold tracking-wider text-(--label-color) uppercase">{label}</span>
      <span className="text-right text-sm text-foreground">{value}</span>
    </div>
  );
}

function Bloque({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-bold tracking-wider text-(--label-color) uppercase">{titulo}</span>
      {children}
    </div>
  );
}

/** Popup con el reporte completo. «Corregir» lleva al formulario de carga con
 * este reporte abierto (ahí vive la edición con su historial de cambios);
 * «Eliminar» pide confirmación en la vista. */
function DetalleReporteModal({
  reporte,
  onClose,
  onEditar,
  onEliminar,
  operadores,
}: {
  reporte: ReporteDiario | null;
  onClose: () => void;
  /** Presente solo cuando el rol puede corregir reportes (ADMIN y SECRETARIA). */
  onEditar?: () => void;
  /** Presente solo cuando el rol puede eliminarlos (ADMIN). */
  onEliminar?: () => void;
  /** Operadores del turno según el Informe diario equipos (no viven en el
   * reporte). `undefined` mientras cargan o si el rol no puede consultarlos
   * (SECRETARIA recibe 403): la sección no se muestra. */
  operadores?: { id: string; nombre: string; equipo: string }[];
}) {
  const personal = reporte ? [...reporte.personal].sort((a, b) => a.orden - b.orden) : [];
  return (
    <Modal.Backdrop
      isDismissable
      isOpen={reporte !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Container>
        <Modal.Dialog className={`${RESPONSIVE_SHEET_DIALOG_WIDE_CLASS} sm:w-full`}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading className="font-display text-xl font-semibold tracking-[-0.02em]">
              {reporte
                ? `Reporte diario · ${formatFechaReporte(reporte)} · ${TURNO_LABEL[reporte.turno] ?? reporte.turno}`
                : 'Reporte diario'}
            </Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            {reporte ? (
              <div className="flex flex-col gap-5">
                <div className="grid grid-cols-1 gap-x-7 sm:grid-cols-2 [&>*:first-child]:border-t-0 sm:[&>*:nth-child(2)]:border-t-0">
                  <Dato label="Supervisor" value={reporte.supervisorNombre} />
                  <Dato label="Turno" value={TURNO_LABEL[reporte.turno] ?? reporte.turno} />
                  <Dato label="Vueltas totales" value={NUM_CL.format(vueltasTotales(reporte))} />
                  <Dato
                    label="Empresas externas"
                    value={
                      reporte.empresas.length > 0
                        ? reporte.empresas.map((e) => e.empresa.nombre).join(', ')
                        : '—'
                    }
                  />
                </div>

                <Bloque titulo="Producción por sección">
                  {reporte.produccion.map((p) => (
                    <div
                      className="flex flex-wrap items-center gap-2 border-t border-border py-2 first:border-t-0"
                      data-testid={`detalle-seccion-${p.seccion}`}
                      key={p.seccion}
                    >
                      <span className="text-sm text-foreground">{SECCION_LABEL[p.seccion] ?? p.seccion}</span>
                      <span className="ms-auto font-mono text-sm text-muted-foreground">
                        {NUM_CL.format(p.camiones)} {p.camiones === 1 ? 'camión' : 'camiones'} ×{' '}
                        {NUM_CL.format(p.vueltasPorCamion)} vueltas
                      </span>
                      <span className="w-24 text-end font-mono text-sm font-semibold text-foreground">
                        {NUM_CL.format(p.camiones * p.vueltasPorCamion)}
                      </span>
                    </div>
                  ))}
                </Bloque>

                {reporte.tolvas.length > 0 ? (
                  <Bloque titulo="Cargas por tolva">
                    <div className="flex flex-wrap gap-2">
                      {reporte.tolvas.map((t) => (
                        <Chip color="default" key={t.tolva} size="sm" variant="soft">
                          Tolva {t.tolva}: {NUM_CL.format(t.cargas)}
                        </Chip>
                      ))}
                    </div>
                  </Bloque>
                ) : null}

                {reporte.plantas.length > 0 ? (
                  <Bloque titulo="Plantas">
                    {reporte.plantas.map((p) => (
                      <div
                        className="flex items-center justify-between gap-3 border-t border-border py-2 first:border-t-0"
                        key={p.plantaId}
                      >
                        <span className="text-sm text-foreground">{p.planta.nombre}</span>
                        <span className="text-sm text-muted-foreground">{p.producto}</span>
                      </div>
                    ))}
                  </Bloque>
                ) : null}

                {reporte.traspasos.length > 0 ? (
                  <Bloque titulo="Traspasos">
                    {reporte.traspasos.map((t) => (
                      <div
                        className="flex items-center justify-between gap-3 border-t border-border py-2 first:border-t-0"
                        key={t.tipo}
                      >
                        <span className="text-sm text-foreground">{TRASPASO_LABEL[t.tipo] ?? t.tipo}</span>
                        <span className="font-mono text-sm font-semibold text-foreground">
                          {NUM_CL.format(t.cantidad)}
                        </span>
                      </div>
                    ))}
                  </Bloque>
                ) : null}

                {personal.length > 0 ? (
                  <Bloque titulo="Personal del turno">
                    {personal.map((p) => (
                      <div
                        className="flex items-center justify-between gap-3 border-t border-border py-2 first:border-t-0"
                        key={`${p.rol}-${p.orden}`}
                      >
                        <span className="text-sm text-muted-foreground">{p.rol}</span>
                        <span className="text-sm text-foreground">{p.nombre}</span>
                      </div>
                    ))}
                  </Bloque>
                ) : null}

                {operadores !== undefined ? (
                  <Bloque titulo="Operadores del turno">
                    {operadores.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5" data-testid="detalle-operadores">
                        {operadores.map((o) => (
                          <Chip color="default" key={o.id} size="sm" variant="soft">
                            {`${o.nombre} · ${o.equipo}`}
                          </Chip>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Ese turno no tiene equipos registrados en Informe diario equipos.
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Automático: salen de las tarjetas del Informe diario equipos de ese turno, no se guardan en el
                      reporte.
                    </p>
                  </Bloque>
                ) : null}

                {reporte.observaciones ? (
                  <Bloque titulo="Observaciones">
                    <p className="text-sm text-foreground">{reporte.observaciones}</p>
                  </Bloque>
                ) : null}
              </div>
            ) : null}
          </Modal.Body>
          {onEditar || onEliminar ? (
            <Modal.Footer>
              {onEliminar ? (
                <Button onPress={onEliminar} variant="danger">
                  Eliminar reporte
                </Button>
              ) : null}
              {onEditar ? (
                <Button onPress={onEditar} variant="secondary">
                  Corregir reporte
                </Button>
              ) : null}
            </Modal.Footer>
          ) : null}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

const SELECT_FILTRO = 'rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-foreground';

/**
 * Vista de reportes diarios del panel (`/reportes-diarios`, ADMIN y
 * SECRETARIA): todos los reportes que los supervisores envían desde Terreno,
 * con filtros por día y por supervisor; cada fila abre el detalle completo en
 * un popup. «Cargar o corregir» lleva al formulario de Terreno con fecha y
 * turno a elección (`/reportes-diarios/cargar`), con su historial de cambios.
 * Desde el detalle, «Corregir reporte» abre ese mismo reporte en el formulario
 * y «Eliminar reporte» (solo ADMIN) lo borra previa confirmación, con traza en
 * el Registro de actividad.
 */
export function ReportesDiariosAdminView() {
  const { data, isPending, isError, error } = useReportesDiarios();
  const [dia, setDia] = useState('');
  const [supervisorFiltro, setSupervisorFiltro] = useState('TODOS');
  const [orden, setOrden] = useState<TableSort>(ORDEN_INICIAL);
  // La tabla es la misma en todos los anchos; en tablet y celular el selector ayuda a ordenar sin recorrerla.
  const esEscritorio = useMediaQuery(DESKTOP_QUERY);
  const [detalle, setDetalle] = useState<ReporteDiario | null>(null);
  /** Reporte con la confirmación de borrado abierta; null si no hay ninguna. */
  const [eliminando, setEliminando] = useState<ReporteDiario | null>(null);
  const navigate = useNavigate();
  const permisos = usePermissions();
  const puedeCargar = permisos.can('reporteDiario.create');
  const puedeCorregir = permisos.can('reporteDiario.edit');
  const puedeEliminar = canDeleteReporteDiario(permisos.role);
  const eliminar = useEliminarReporteDiario();

  /** Abre el formulario de carga con ESTE reporte a la vista para corregirlo. */
  const corregir = (reporte: ReporteDiario) => {
    setDetalle(null);
    void navigate('/reportes-diarios/cargar', {
      state: { fecha: diaDe(reporte), turno: reporte.turno, reporteId: reporte.id },
    });
  };

  /**
   * Operadores del turno del reporte abierto: las tarjetas del Informe diario
   * equipos de ese día y turno (no viven en el reporte; misma fuente «viva»
   * que el formulario de Terreno). Solo ADMIN puede consultar el resumen —
   * SECRETARIA recibe 403 y queda sin la sección, igual que en el formulario.
   */
  const puedeConsultarTurno = permisos.role === ROLES.ADMIN;
  const { data: resumenTurno } = usePastShiftSummary(
    detalle && puedeConsultarTurno ? { fecha: fromDateOnly(diaDe(detalle)), turno: detalle.turno } : null,
  );
  const operadoresDetalle = useMemo(() => {
    if (!detalle || !resumenTurno) return undefined;
    // Primero las tarjetas del supervisor del reporte («los que trabajaron con
    // él»); si el turno no tiene un grupo suyo (reporte backfilleado por el
    // panel a nombre de quien lo cargó), se muestran las de todo el turno.
    const suyos = resumenTurno.filter((s) => s.supervisorId === detalle.supervisorId);
    return (suyos.length > 0 ? suyos : resumenTurno)
      .flatMap((s) => s.cards)
      .filter((c) => c.equipo.equipmentClass !== 'LIGHT')
      .map((c) => ({ id: c.id, nombre: c.operatorName, equipo: c.equipo.internalCode }));
  }, [detalle, resumenTurno]);

  // El backend entrega fecha desc, turno asc; el orden elegido se aplica después de los filtros.
  const reportes = useMemo(() => data ?? [], [data]);

  const supervisores = useMemo(() => {
    const porId = new Map<string, string>();
    for (const r of reportes) porId.set(r.supervisorId, r.supervisorNombre);
    return [...porId.entries()]
      .map(([id, nombre]) => ({ id, nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [reportes]);

  const lista = useMemo(
    () =>
      sortRows(
        reportes.filter((r) => {
          if (supervisorFiltro !== 'TODOS' && r.supervisorId !== supervisorFiltro) return false;
          if (dia && diaDe(r) !== dia) return false;
          return true;
        }),
        orden,
        COLUMNAS_ORDEN,
      ),
    [reportes, supervisorFiltro, dia, orden],
  );

  // Separados por mes (clicable); con un filtro de día activo, todo desplegado.
  const { sections, toggle: toggleMes } = useMonthGroups(lista, mesDe, {
    ascending: isAscendingDateSort(orden, 'fecha'),
    forceOpen: dia !== '',
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium tracking-[0.14em] text-(--eyebrow-color) uppercase">
            SMI · Informe de producción diaria
          </span>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.03em] text-foreground">
            Informe de producción diaria
          </h1>
          <p className="text-sm text-muted-foreground">
            Los reportes de producción que envían los supervisores desde terreno — cada supervisor del turno envía el
            suyo. Abre uno para ver su detalle, corregirlo o eliminarlo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip color="accent" data-testid="total-reportes" size="md" variant="soft">
            {NUM_CL.format(lista.length)} {lista.length === 1 ? 'reporte' : 'reportes'}
          </Chip>
          {puedeCargar ? (
            <Button onPress={() => void navigate('/reportes-diarios/cargar')}>Cargar o corregir reporte</Button>
          ) : null}
        </div>
      </div>

      <Card>
        <Card.Header>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <Card.Title>Listado</Card.Title>
              <Card.Description>
                {describeSort(orden, OPCIONES_ORDEN)} Toca el título de una columna para cambiar el orden.
              </Card.Description>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                Supervisor
                <select
                  className={SELECT_FILTRO}
                  onChange={(event) => setSupervisorFiltro(event.target.value)}
                  value={supervisorFiltro}
                >
                  <option value="TODOS">Todos</option>
                  {supervisores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nombre}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                Día
                <input
                  className={SELECT_FILTRO}
                  onChange={(event) => setDia(event.target.value)}
                  type="date"
                  value={dia}
                />
              </label>
            </div>
          </div>
        </Card.Header>
        <Card.Content>
          {isPending ? (
            <div className="flex justify-center py-10">
              <Spinner color="accent" size="sm" />
            </div>
          ) : null}

          {isError ? (
            <p className="text-sm text-danger-soft-foreground" role="alert">
              {error instanceof Error ? error.message : 'No se pudo cargar los reportes diarios.'}
            </p>
          ) : null}

          {!isPending && !isError && lista.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              {reportes.length === 0 ? 'No hay reportes diarios registrados.' : 'Ningún reporte calza con el filtro.'}
            </p>
          ) : null}

          {!isPending && !isError && lista.length > 0 && !esEscritorio ? (
            <SortControl onChange={setOrden} options={OPCIONES_ORDEN} sort={orden} />
          ) : null}

          {!isPending && !isError && lista.length > 0 ? (
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content
                  aria-label="Reportes diarios"
                  className="min-w-full"
                  onSortChange={(d) => setOrden({ column: d.column, direction: d.direction })}
                  sortDescriptor={orden}
                >
                  <Table.Header>
                    <Table.Column allowsSorting id="fecha" isRowHeader>
                      {sortableHeader('Fecha')}
                    </Table.Column>
                    <Table.Column allowsSorting id="turno">
                      {sortableHeader('Turno')}
                    </Table.Column>
                    <Table.Column allowsSorting id="supervisor">
                      {sortableHeader('Supervisor')}
                    </Table.Column>
                    {SECCIONES.map((seccion) => (
                      <Table.Column allowsSorting className="text-right" id={seccion} key={seccion}>
                        {sortableHeader(SECCION_COLUMNA[seccion])}
                      </Table.Column>
                    ))}
                    <Table.Column allowsSorting className="text-right" id="total">
                      {sortableHeader('Total vueltas')}
                    </Table.Column>
                    <Table.Column allowsSorting className="w-full" id="observaciones">
                      {sortableHeader('Observaciones')}
                    </Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {sections.flatMap(({ group, isOpen }) => [
                      <MonthHeaderRow
                        colSpan={8}
                        count={group.rows.length}
                        isOpen={isOpen}
                        key={`mes-${group.key}`}
                        label={group.label}
                        onToggle={() => toggleMes(group.key)}
                      />,
                      ...(isOpen ? group.rows : []).map((r) => (
                      <Table.Row
                        className="cursor-pointer"
                        data-testid={`reporte-fila-${r.id}`}
                        key={r.id}
                        onAction={() => setDetalle(r)}
                      >
                        <Table.Cell className="text-sm whitespace-nowrap text-muted-foreground">
                          {formatFechaReporte(r)}
                        </Table.Cell>
                        <Table.Cell className="text-sm whitespace-nowrap">
                          {TURNO_LABEL[r.turno] ?? r.turno}
                        </Table.Cell>
                        <Table.Cell className="text-sm whitespace-nowrap">{r.supervisorNombre}</Table.Cell>
                        {SECCIONES.map((seccion) => (
                          <Table.Cell
                            className="text-right whitespace-nowrap"
                            data-testid={`reporte-${r.id}-${seccion}`}
                            key={seccion}
                          >
                            <CeldaSeccion reporte={r} seccion={seccion} />
                          </Table.Cell>
                        ))}
                        <Table.Cell className="text-right font-mono text-sm font-semibold whitespace-nowrap">
                          {NUM_CL.format(vueltasTotales(r))}
                        </Table.Cell>
                        <Table.Cell className="max-w-0 truncate text-sm text-muted-foreground">
                          {r.observaciones ?? '—'}
                        </Table.Cell>
                      </Table.Row>
                    )),
                    ])}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          ) : null}
        </Card.Content>
      </Card>

      <DetalleReporteModal
        reporte={detalle}
        onClose={() => setDetalle(null)}
        operadores={operadoresDetalle}
        onEditar={puedeCorregir && detalle ? () => corregir(detalle) : undefined}
        onEliminar={
          puedeEliminar && detalle
            ? () => {
                setEliminando(detalle);
                setDetalle(null);
              }
            : undefined
        }
      />

      <AlertDialog.Backdrop
        isOpen={eliminando !== null}
        onOpenChange={(open) => {
          if (!open) setEliminando(null);
        }}
      >
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-105">
            {({ close }) => (
              <>
                <AlertDialog.CloseTrigger />
                <AlertDialog.Header>
                  <AlertDialog.Icon status="danger" />
                  <AlertDialog.Heading>¿Eliminar reporte?</AlertDialog.Heading>
                </AlertDialog.Header>
                <AlertDialog.Body>
                  <p>
                    El reporte del {eliminando ? formatFechaReporte(eliminando) : ''} (
                    {eliminando ? (TURNO_LABEL[eliminando.turno] ?? eliminando.turno) : ''}) de{' '}
                    {eliminando?.supervisorNombre ?? 'este supervisor'} se eliminará definitivamente y el borrado
                    quedará anotado en el Registro de actividad. Esta acción no se puede deshacer.
                  </p>
                </AlertDialog.Body>
                <AlertDialog.Footer>
                  <Button onPress={close} variant="tertiary">
                    Cancelar
                  </Button>
                  <Button
                    isPending={eliminar.isPending}
                    onPress={() => {
                      if (!eliminando) return;
                      eliminar.mutate(eliminando.id, {
                        onSuccess: () => {
                          close();
                          setEliminando(null);
                        },
                      });
                    }}
                    variant="danger"
                  >
                    {eliminar.isPending ? <Spinner color="current" size="sm" /> : 'Eliminar'}
                  </Button>
                </AlertDialog.Footer>
              </>
            )}
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </div>
  );
}
