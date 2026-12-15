import { useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Spinner, Table } from '@heroui/react';
import { Chip } from '../components/ui/Chip';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { useCurrentUser } from '../hooks/useCurrentUser';
import { usePermissions } from '../hooks/usePermissions';
import { canOpenPath } from '../lib/permissions';
import { useItems } from '../hooks/useInventory';
import { DESKTOP_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { useMaintenanceStatusByEquipment } from '../hooks/useMaintenancePlans';
import { useTrabajosExtraList } from '../hooks/useTrabajosExtra';
import { turnoLabel } from '../config/flota-colors';
import {
  useDashboardEquipos,
  useDashboardMantenedores,
  useDashboardSupervisores,
  useDashboardVueltas,
  useHallazgosAbiertosRecientes,
  useHallazgosAbiertosResumen,
  useHallazgosRecientes,
} from '../hooks/useDashboard';
import {
  CHART_NEUTRAL,
  NIVEL_PROMEDIO_COLOR,
  NIVEL_PROMEDIO_LABEL,
  criticidadChipColor,
  nivelRespectoPromedio,
  hallazgoEstadoChipColor,
  hallazgoEstadoLabel,
  hallazgosCriticidadHint,
  seriesColor,
} from '../config/dashboard-colors';
import { UNIT_SYMBOLS } from '../types/inventory';
import { SECCION_LABEL } from '../types/reporte-diario';
import type { HallazgoResumen, MetricasEquipo, RangoDashboard } from '../types/dashboard';
import { mantencionesProximas } from '../lib/mantenciones-proximas';
import { ChequeosHoyCard } from '../components/dashboard/ChequeosHoyCard';
import { ResumenDia } from '../components/dashboard/ResumenDia';
import { KpiDetailModal } from '../components/dashboard/KpiDetailModal';
import { NUM_CL, NUM_CL_1, formatDia } from '../lib/dashboard-format';
import { mesValue, opcionesMes, rangoDeMes, rangoSemanas } from '../lib/dashboard-rango';
import { fromDateOnly, toDateOnly } from '../lib/turno';
import { horasSemanales } from '../lib/horas-semanales';
import { currentMonthKey, groupTrabajosByMonth, monthKeyLabel } from '../lib/trabajos-extra-mensual';

/**
 * Specs compartidas por los 3 gráficos (Recharts) — ejes recesivos (hairline,
 * sin línea de eje) y tooltip estilizado con los tokens de `index.css` en vez
 * del look por defecto de Recharts. Un solo lugar para mantener los 3
 * gráficos visualmente consistentes entre sí.
 *
 * Usan hex literales (`CHART_NEUTRAL`), no `var(--token)`: para los props que
 * Recharts pinta como atributo SVG (`fill`/`stroke` de ejes y grid) el custom
 * property podía no resolverse a tiempo para el primer paint — ver la nota
 * larga en `config/dashboard-colors.ts`. `TOOLTIP_*` renderiza en un `<div>`
 * HTML normal (sí soporta `var()`), pero se deja igual en hex por
 * consistencia con el resto del archivo.
 */
/** Recharts espera `SVGProps<SVGTextElement>` para `tick`, no `CSSProperties`
 * (comparten `fontSize`/`fill` pero no todo el resto) — se deja sin anotar
 * para que la inferencia contextual resuelva el tipo correcto en cada uso. */
const AXIS_TICK_STYLE = { fontSize: 11, fill: CHART_NEUTRAL.muted };

const TOOLTIP_CONTENT_STYLE: CSSProperties = {
  background: CHART_NEUTRAL.surface,
  border: `1px solid ${CHART_NEUTRAL.border}`,
  borderRadius: 8,
  boxShadow: CHART_NEUTRAL.overlayShadow,
  fontSize: 12,
  fontFamily: '"IBM Plex Sans Variable", ui-sans-serif, system-ui, sans-serif',
  padding: '8px 12px',
};

const TOOLTIP_LABEL_STYLE: CSSProperties = {
  color: CHART_NEUTRAL.muted,
  fontSize: 11,
  fontWeight: 600,
  marginBottom: 4,
};

const TOOLTIP_ITEM_STYLE: CSSProperties = {
  color: CHART_NEUTRAL.foreground,
  fontSize: 12,
  padding: 0,
};

interface ChartLegendItem {
  key: string;
  label: string;
  color: string;
  value?: string;
}

/**
 * Leyenda propia (no la `<Legend>` de Recharts): un swatch de color por
 * identidad + texto en tono neutro — el texto nunca lleva el color de la
 * serie (regla de accesibilidad de la guía dataviz), la identidad la carga
 * el punto de color.
 */
function ChartLegendRow({ items }: { items: ChartLegendItem[] }) {
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 pt-2">
      {items.map((item) => (
        <div className="flex items-center gap-1.5" key={item.key}>
          <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
          <span className="text-xs text-muted-foreground">
            {item.label}
            {item.value !== undefined ? <span className="ms-1 font-mono text-foreground">{item.value}</span> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

function ChartSkeleton() {
  return (
    <div className="flex h-64 items-center justify-center">
      <Spinner color="accent" size="sm" />
    </div>
  );
}

function formatFecha(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CL', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    date,
  );
}

function formatHoras(horas: number): string {
  return `${NUM_CL_1.format(horas)} h`;
}

interface KpiCardProps {
  label: string;
  value: string;
  hint: string;
  hintTone?: 'muted' | 'warning';
  /** Abre el popup de detalle: con `onOpen` la card entera es un botón
   * (requiere `ariaLabel`); sin él es una card informativa estática. */
  onOpen?: () => void;
  ariaLabel?: string;
}

function KpiCard({ label, value, hint, hintTone = 'muted', onOpen, ariaLabel }: KpiCardProps) {
  const interactiva = Boolean(onOpen);
  const contenido = (
    <Card
      className={`h-full ${interactiva ? 'transition-colors hover:bg-surface-secondary active:bg-surface-secondary' : ''}`}
    >
        <Card.Header>
          <div className="flex items-center justify-between gap-2">
            <Card.Description className="text-[11px] font-semibold tracking-wider text-(--eyebrow-color) uppercase">
              {label}
            </Card.Description>
          </div>
          <Card.Title className="font-display text-[26px] font-semibold tracking-[-0.02em] text-foreground">
            {value}
          </Card.Title>
        </Card.Header>
        <Card.Content>
          <p className={`text-xs ${hintTone === 'warning' ? 'text-warning-soft-foreground' : 'text-muted-foreground'}`}>
            {hint}
          </p>
        </Card.Content>
      </Card>
  );
  if (!interactiva) return contenido;
  return (
    <button
      aria-label={ariaLabel}
      className="block h-full w-full rounded-(--radius) text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus)"
      onClick={onOpen}
      type="button"
    >
      {contenido}
    </button>
  );
}

/** Fila de hallazgo (equipo, criticidad, estado, fecha, descripción): la usan la
 * card «Hallazgos recientes» y el popup de «Hallazgos abiertos». */
const FILA_HALLAZGO = 'flex w-full flex-col gap-1.5 border-t border-border py-3 first:border-t-0 first:pt-0';

function HallazgoRow({ hallazgo, onOpen }: { hallazgo: HallazgoResumen; onOpen?: () => void }) {
  const contenido = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-muted-foreground">{hallazgo.equipo}</span>
        <Chip color={criticidadChipColor(hallazgo.criticidad)} size="sm" variant="soft">
          {hallazgo.criticidad}
        </Chip>
        <Chip color={hallazgoEstadoChipColor(hallazgo.estado)} size="sm" variant="secondary">
          {hallazgoEstadoLabel(hallazgo.estado)}
        </Chip>
        <span className="ms-auto font-mono text-xs text-muted-foreground">{formatFecha(hallazgo.fecha)}</span>
      </div>
      <p className="text-sm text-foreground">{hallazgo.descripcion}</p>
    </>
  );

  if (!onOpen) return <div className={FILA_HALLAZGO}>{contenido}</div>;

  return (
    <button
      aria-label={`Ver detalle del hallazgo de ${hallazgo.equipo}`}
      className={`${FILA_HALLAZGO} rounded-md text-left transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus)`}
      onClick={onOpen}
      type="button"
    >
      {contenido}
    </button>
  );
}

/** Detalle de UN hallazgo dentro del popup de «Hallazgos recientes»: misma
 * info de la fila más la foto adjunta (si la tiene), mismo patrón de imagen
 * firmada que `StartFromHallazgoModal`. */
function HallazgoDetalle({ hallazgo }: { hallazgo: HallazgoResumen }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm text-foreground">{hallazgo.equipo}</span>
        <Chip color={criticidadChipColor(hallazgo.criticidad)} size="sm" variant="soft">
          {hallazgo.criticidad}
        </Chip>
        <Chip color={hallazgoEstadoChipColor(hallazgo.estado)} size="sm" variant="secondary">
          {hallazgoEstadoLabel(hallazgo.estado)}
        </Chip>
        <span className="ms-auto font-mono text-xs text-muted-foreground">{formatFecha(hallazgo.fecha)}</span>
      </div>
      <p className="text-base text-foreground">{hallazgo.descripcion}</p>
      {hallazgo.fotoUrl ? (
        <a href={hallazgo.fotoUrl} rel="noreferrer" target="_blank">
          <img
            alt={`Foto del hallazgo de ${hallazgo.equipo}`}
            className="max-h-72 w-fit rounded-2xl border border-border object-cover"
            src={hallazgo.fotoUrl}
          />
        </a>
      ) : (
        <p className="text-xs text-muted-foreground">Sin foto adjunta.</p>
      )}
    </div>
  );
}

function KpiCardSkeleton() {
  return (
    <Card>
      <Card.Content className="flex items-center justify-center py-6">
        <Spinner color="accent" size="sm" />
      </Card.Content>
    </Card>
  );
}

/** ← Terreno (real): horas máquina de los trabajos extraordinarios del MES
 * ACTUAL (día local de `fecha`). El popup desglosa por mes (el actual primero)
 * y cada mes se despliega para ver sus trabajos; «Ver todo» abre la vista del
 * administrador (`/trabajos-extra`) con sus filtros. */
function TrabajosExtraKpiCard() {
  const { data, isPending, isError, error } = useTrabajosExtraList();
  const [abierto, setAbierto] = useState(false);
  const mesActual = currentMonthKey();
  const [expandidos, setExpandidos] = useState<ReadonlySet<string>>(() => new Set([mesActual]));
  // Un report NULO (papel anulado) no es trabajo: lo descarta la agrupación.
  const meses = useMemo(() => {
    const grupos = groupTrabajosByMonth(data ?? []);
    return grupos.some((g) => g.monthKey === mesActual)
      ? grupos
      : [{ monthKey: mesActual, horas: 0, count: 0, trabajos: [] }, ...grupos];
  }, [data, mesActual]);

  if (isPending) return <KpiCardSkeleton />;

  if (isError) {
    return (
      <Card>
        <Card.Content className="py-6">
          <p className="text-sm text-danger-soft-foreground" role="alert">
            {error instanceof Error ? error.message : 'No se pudo cargar los trabajos extraordinarios.'}
          </p>
        </Card.Content>
      </Card>
    );
  }

  const actual = meses.find((g) => g.monthKey === mesActual);
  const horasMes = actual?.horas ?? 0;
  const countMes = actual?.count ?? 0;
  const alternar = (key: string) =>
    setExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return (
    <>
      <KpiCard
        hint={`${monthKeyLabel(mesActual)} · ${NUM_CL.format(countMes)} ${countMes === 1 ? 'trabajo' : 'trabajos'}`}
        ariaLabel="Ver trabajos extraordinarios recientes"
        label="HM Trabajos extraordinarios"
        onOpen={() => setAbierto(true)}
        value={`${NUM_CL_1.format(horasMes)} h`}
      />
      <KpiDetailModal
        isOpen={abierto}
        onOpenChange={setAbierto}
        title="Trabajos extraordinarios por mes"
        verTodoTo="/trabajos-extra"
      >
        {meses.map((mes) => {
          const abiertoMes = expandidos.has(mes.monthKey);
          return (
            <div className="border-t border-border first:border-t-0" key={mes.monthKey}>
              <button
                aria-expanded={abiertoMes}
                className="flex w-full items-center gap-2 py-2.5 text-start"
                onClick={() => alternar(mes.monthKey)}
                type="button"
              >
                <span aria-hidden="true" className="text-xs text-muted-foreground">
                  {abiertoMes ? '▾' : '▸'}
                </span>
                <span className="text-sm font-semibold text-foreground">{monthKeyLabel(mes.monthKey)}</span>
                <span className="text-xs text-muted-foreground">
                  {NUM_CL.format(mes.count)} {mes.count === 1 ? 'trabajo' : 'trabajos'}
                </span>
                <span className="ms-auto font-mono text-sm font-semibold text-foreground">
                  {NUM_CL_1.format(mes.horas)} h
                </span>
              </button>
              {abiertoMes ? (
                <div className="pb-2 ps-5">
                  {mes.trabajos.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Sin trabajos este mes.</p>
                  ) : (
                    mes.trabajos.map((t) => (
                      <div
                        className="flex flex-wrap items-center gap-2 py-1.5"
                        data-testid={`kpi-trabajo-${t.id}`}
                        key={t.id}
                      >
                        <span className="font-mono text-sm text-foreground">{t.equipo?.internalCode ?? '—'}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatFecha(t.fecha)} · {turnoLabel(t.turno)} · {t.faena}
                        </span>
                        <span className="ms-auto font-mono text-sm text-foreground">
                          {NUM_CL_1.format(t.totalHoras)} h
                        </span>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </KpiDetailModal>
    </>
  );
}

/** ← Mantenimiento (real): equipos dentro de su ventana de aviso; misma regla
 * del popup de mantenciones. */
function ProximasMantencionesKpiCard() {
  const { data, isPending, isError, error } = useMaintenanceStatusByEquipment();
  // Mismos códigos que `MantencionesProximasCard`: el estado de mantención no trae `internalCode`.
  // El rango solo sirve para mapear equipmentId → internalCode; el mes actual basta
  // (si un equipo no operó este mes, cae al placeholder «…»).
  const rangoActual = useMemo(() => rangoDeMes(mesValue(new Date())), []);
  const { data: equipos } = useDashboardEquipos(rangoActual);
  const [abierto, setAbierto] = useState(false);

  if (isPending) return <KpiCardSkeleton />;

  if (isError) {
    return (
      <Card>
        <Card.Content className="py-6">
          <p className="text-sm text-danger-soft-foreground" role="alert">
            {error instanceof Error ? error.message : 'No se pudo cargar el estado de mantención.'}
          </p>
        </Card.Content>
      </Card>
    );
  }

  const proximas = mantencionesProximas(data?.values() ?? []);
  const cantidad = proximas.length;
  const porHorometro = proximas.filter((p) => p.unit === 'h');
  const codigos = new Map((equipos ?? []).map((e) => [e.equipmentId, e.internalCode]));
  return (
    <>
      <KpiCard
        hint="Dentro de su ventana de aviso"
        hintTone={cantidad > 0 ? 'warning' : 'muted'}
        ariaLabel="Ver próximas mantenciones"
        label="Próximas mantenciones"
        onOpen={() => setAbierto(true)}
        value={String(cantidad)}
      />
      {/* «Ver todo» → órdenes del taller: la vista Preventivo se retiró en
         main (la reemplazó el checklist diario) y las mantenciones que tocan
         viven como OTs. */}
      <KpiDetailModal
        isOpen={abierto}
        onOpenChange={setAbierto}
        title="Próximas mantenciones"
        verTodoTo="/mantenimiento/ordenes"
      >
        {porHorometro.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin mantenciones próximas por horómetro.</p>
        ) : (
          porHorometro.map((p) => {
            const hito = data?.get(p.equipmentId)?.status.next?.milestone;
            return (
              <div
                className="flex items-center gap-2 border-t border-border py-2.5 first:border-t-0 first:pt-0"
                data-testid={`kpi-mantencion-${p.equipmentId}`}
                key={p.equipmentId}
              >
                <span className="font-mono text-sm text-foreground">{codigos.get(p.equipmentId) ?? '…'}</span>
                {hito !== undefined ? (
                  <span className="text-xs text-muted-foreground">Pauta {NUM_CL.format(hito)} h</span>
                ) : null}
                <Chip className="ms-auto" color={p.remaining <= 0 ? 'danger' : 'warning'} size="sm" variant="soft">
                  {p.remaining <= 0 ? 'Toca ahora' : `Quedan ${NUM_CL_1.format(p.remaining)} h`}
                </Chip>
              </div>
            );
          })
        )}
        {cantidad > porHorometro.length ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Solo se listan las mantenciones por horómetro; las de kilometraje están en «Ver todo».
          </p>
        ) : null}
      </KpiDetailModal>
    </>
  );
}

/**
 * Filas (ítem × bodega) cuya existencia cruzó el mínimo DE ESA BODEGA.
 *
 * Con el modelo multi-sucursal no hay un "bajo mínimo" global: el mismo
 * ítem puede estar sobrado en una bodega y en falta en otra. El KPI cuenta pares
 * ítem-bodega, y la tabla los nombra con su sucursal — un aviso que no dice
 * dónde no le sirve a quien tiene que reponer.
 *
 * `minimumQuantity = 0` es "esa bodega no fijó umbral" y no cuenta.
 */
function useLowStockRows() {
  const { data, isPending, isError, error } = useItems({ isActive: true });

  const rows = (data ?? []).flatMap((item) =>
    item.stocks
      .filter(
        (stock) =>
          stock.minimumQuantity > 0 && stock.quantity <= stock.minimumQuantity,
      )
      .map((stock) => ({ item, stock })),
  );

  return { rows, isPending, isError, error };
}

/** ← Inventario (real): pares ítem-bodega bajo el mínimo de su sucursal. */
function InsumosBajoMinimoKpiCard() {
  const { rows, isPending, isError, error } = useLowStockRows();
  const [abierto, setAbierto] = useState(false);

  if (isPending) return <KpiCardSkeleton />;

  if (isError) {
    return (
      <Card>
        <Card.Content className="py-6">
          <p className="text-sm text-danger-soft-foreground" role="alert">
            {error instanceof Error ? error.message : 'No se pudo cargar el inventario.'}
          </p>
        </Card.Content>
      </Card>
    );
  }

  // Peor primero: menor proporción existencia/mínimo (0 de N = sin stock).
  const peorPrimero = [...rows].sort(
    (a, b) => a.stock.quantity / a.stock.minimumQuantity - b.stock.quantity / b.stock.minimumQuantity,
  );
  return (
    <>
      <KpiCard
        hint={rows.length > 0 ? 'Requieren reposición' : 'Stock dentro de rango'}
        hintTone={rows.length > 0 ? 'warning' : 'muted'}
        ariaLabel="Ver ítems bajo mínimo"
        label="Ítems bajo mínimo"
        onOpen={() => setAbierto(true)}
        value={String(rows.length)}
      />
      <KpiDetailModal
        isOpen={abierto}
        onOpenChange={setAbierto}
        title="Ítems bajo mínimo"
        verTodoTo="/inventario?filtro=bajo-minimo"
      >
        {peorPrimero.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ningún ítem está bajo el mínimo.</p>
        ) : (
          peorPrimero.map(({ item, stock }) => (
            <div
              className="flex items-center gap-2 border-t border-border py-2.5 first:border-t-0 first:pt-0"
              key={`${item.id}-${stock.branchId}`}
            >
              <div className="flex min-w-0 flex-col">
                <span className="text-sm text-foreground">{item.name}</span>
                <span className="text-xs text-muted-foreground">{stock.branch.name}</span>
              </div>
              <Chip className="ms-auto shrink-0" color={stock.quantity === 0 ? 'danger' : 'warning'} size="sm" variant="soft">
                {stock.quantity} de {stock.minimumQuantity} {UNIT_SYMBOLS[item.unit]}
              </Chip>
            </div>
          ))
        )}
      </KpiDetailModal>
    </>
  );
}

/** ← Terreno (real): `useHallazgosAbiertosResumen()` cuenta sobre
 * `GET /api/hallazgos` y desglosa por `prioridad`. Query independiente de
 * las demás KPI cards — si Terreno cae, el resto sigue mostrando sus datos
 * con normalidad. */
function HallazgosAbiertosKpiCard() {
  const { data, isPending, isError, error } = useHallazgosAbiertosResumen();
  const { data: recientes } = useHallazgosAbiertosRecientes();
  const [abierto, setAbierto] = useState(false);

  if (isPending) return <KpiCardSkeleton />;

  if (isError) {
    return (
      <Card>
        <Card.Content className="py-6">
          <p className="text-sm text-danger-soft-foreground" role="alert">
            {error instanceof Error ? error.message : 'No se pudo cargar los hallazgos.'}
          </p>
        </Card.Content>
      </Card>
    );
  }

  if (!data) return null;

  const lista = recientes ?? [];
  return (
    <>
      <KpiCard
        hint={hallazgosCriticidadHint(data.porPrioridad)}
        hintTone={data.porPrioridad.critica > 0 ? 'warning' : 'muted'}
        ariaLabel="Ver hallazgos abiertos"
        label="Hallazgos abiertos"
        onOpen={() => setAbierto(true)}
        value={String(data.abiertos)}
      />
      <KpiDetailModal
        isOpen={abierto}
        onOpenChange={setAbierto}
        title="Hallazgos abiertos"
        verTodoTo="/hallazgos"
      >
        {lista.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay hallazgos abiertos.</p>
        ) : (
          lista.map((hallazgo) => <HallazgoRow hallazgo={hallazgo} key={hallazgo.id} />)
        )}
        {data.abiertos > lista.length ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Mostrando los {lista.length} más recientes de {data.abiertos}.
          </p>
        ) : null}
      </KpiDetailModal>
    </>
  );
}

function SummaryCards() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <TrabajosExtraKpiCard />
      <ProximasMantencionesKpiCard />
      <InsumosBajoMinimoKpiCard />
      <HallazgosAbiertosKpiCard />
    </div>
  );
}


/** Lista de hallazgos recientes — filas dentro de una sola card (mismo
 * patrón de filas con separador que `ProfileView`), no una card por ítem.
 * Datos ← Terreno, REAL: top 5 de `GET /api/hallazgos`. */
function HallazgosRecientesSection() {
  const { data: hallazgos, isPending, isError, error } = useHallazgosRecientes();
  // Hallazgo cuyo detalle está abierto en el popup; null = cerrado.
  const [detalle, setDetalle] = useState<HallazgoResumen | null>(null);

  return (
    <Card>
      <Card.Header>
        <div className="flex items-center justify-between gap-2">
          <Card.Title>Hallazgos recientes</Card.Title>
        </div>
        <Card.Description>Últimos reportes de terreno, sin importar su estado.</Card.Description>
      </Card.Header>
      <Card.Content>
        {isPending ? (
          <div className="flex justify-center py-8">
            <Spinner color="accent" size="sm" />
          </div>
        ) : null}

        {isError ? (
          <p className="text-sm text-danger-soft-foreground" role="alert">
            {error instanceof Error ? error.message : 'No se pudo cargar los hallazgos.'}
          </p>
        ) : null}

        {!isPending && !isError && hallazgos
          ? hallazgos.map((hallazgo) => (
              <HallazgoRow hallazgo={hallazgo} key={hallazgo.id} onOpen={() => setDetalle(hallazgo)} />
            ))
          : null}

        {!isPending && !isError && hallazgos && hallazgos.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">No hay hallazgos recientes.</p>
        ) : null}
      </Card.Content>

      <KpiDetailModal
        isOpen={detalle !== null}
        onOpenChange={(open) => {
          if (!open) setDetalle(null);
        }}
        title={detalle ? `Hallazgo · ${detalle.equipo}` : 'Hallazgo'}
        verTodoTo="/hallazgos"
      >
        {detalle ? <HallazgoDetalle hallazgo={detalle} /> : null}
      </KpiDetailModal>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Sección Equipos: KPIs del rango, horas por equipo, drill-down diario,
// próximos a mantenimiento y tendencia de hallazgos.
// ---------------------------------------------------------------------------

/** L/h; null (sin horas) o no finito se muestra «—», nunca NaN/Infinity. */
function formatRendimiento(rendimiento: number | null): string {
  return rendimiento !== null && Number.isFinite(rendimiento) ? `${NUM_CL_1.format(rendimiento)} L/h` : '—';
}

function formatLitros(litros: number): string {
  return `${NUM_CL.format(litros)} L`;
}

/** KPIs del rango con los mismos criterios del backend: L/h = litros totales / horas totales. */
function kpisEquipos(equipos: MetricasEquipo[]) {
  const horas = equipos.reduce((acc, e) => acc + e.horas, 0);
  const litros = equipos.reduce((acc, e) => acc + e.litros, 0);
  return { horas, litros, rendimiento: horas > 0 ? litros / horas : null };
}

function EquiposKpis({ equipos }: { equipos: MetricasEquipo[] }) {
  const { horas, litros, rendimiento } = kpisEquipos(equipos);
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <div data-testid="kpi-horas">
        <KpiCard hint="Suma de todos los equipos" label="Horas trabajadas" value={formatHoras(horas)} />
      </div>
      <div data-testid="kpi-litros">
        <KpiCard hint="Combustible cargado en el mes" label="Litros" value={formatLitros(litros)} />
      </div>
      <div data-testid="kpi-rendimiento">
        <KpiCard hint="Litros totales / horas totales" label="Rendimiento" value={formatRendimiento(rendimiento)} />
      </div>
    </div>
  );
}

/** Un equipo por fila (ya ordenados por horas desc). El abierto se identifica
 * por `equipmentId`, nunca por posición: el orden cambia al cambiar de mes. */
function EquiposDrilldown({ equipos }: { equipos: MetricasEquipo[] }) {
  const [equipoAbierto, setEquipoAbierto] = useState<string | null>(null);

  return (
    <div className="flex flex-col">
      {/* Cabecera de columnas: mismos anchos que las filas de abajo. */}
      <div className="flex items-center gap-3 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        <span>Equipo</span>
        <span className="ms-auto">HM</span>
        <span className="w-20 text-end">Combustible</span>
        <span className="w-24 text-end">Rendimiento</span>
      </div>
      {equipos.map((equipo) => {
        const abierto = equipoAbierto === equipo.equipmentId;
        return (
          <div
            className="border-t border-border first:border-t-0"
            data-testid={`fila-${equipo.equipmentId}`}
            key={equipo.equipmentId}
          >
            <button
              aria-expanded={abierto}
              className="flex w-full items-center gap-3 py-2.5 text-start text-sm"
              onClick={() => setEquipoAbierto(abierto ? null : equipo.equipmentId)}
              type="button"
            >
              <span className="font-mono text-foreground">{equipo.internalCode}</span>
              <span className="ms-auto font-mono text-muted-foreground">{formatHoras(equipo.horas)}</span>
              <span className="w-20 text-end font-mono text-muted-foreground">{formatLitros(equipo.litros)}</span>
              {/* En negrita y en foreground: es el dato que el administrador compara. */}
              <span className="w-24 text-end font-mono font-bold text-foreground">
                {formatRendimiento(equipo.rendimiento)}
              </span>
            </button>
            {abierto ? (
              <ul className="grid grid-cols-2 gap-x-6 gap-y-1 pb-3 ps-2 sm:grid-cols-4">
                {equipo.serieDiaria.map((dia) => (
                  <li
                    className={`flex justify-between font-mono text-xs ${dia.opero ? 'text-foreground' : 'text-muted-foreground opacity-50'}`}
                    data-opero={dia.opero}
                    data-testid={`dia-${equipo.equipmentId}-${dia.fecha}`}
                    key={dia.fecha}
                  >
                    <span>{formatDia(dia.fecha)}</span>
                    <span>{dia.opero ? formatHoras(dia.horas) : '0 h'}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}


/** Rango fijo del gráfico semanal: últimas 8 semanas incluyendo la actual
 * (el administrador pidió sacar el selector de semanas). */
const SEMANAS_GRAFICO = 8;

/**
 * Línea de horas por semana (lunes a domingo) por equipo, con rango fijo
 * (últimas `SEMANAS_GRAFICO` semanas), independiente del selector de mes.
 * Leyenda propia (`ChartLegendRow`), igual que el resto de los gráficos.
 */
function HorasSemanalesCard({
  isPending,
  isError,
  error,
  equipos,
}: {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  equipos: MetricasEquipo[] | undefined;
}) {
  const { filas, codigos } = useMemo(() => horasSemanales(equipos ?? []), [equipos]);

  return (
    <Card>
      <Card.Header>
        <Card.Title>Horas máquina por semana</Card.Title>
        <Card.Description>
          Últimas {SEMANAS_GRAFICO} semanas, de lunes a domingo; sólo equipos con actividad.
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <EstadoSeccion
          error={error}
          fallback="No se pudo cargar las horas semanales."
          isError={isError}
          isPending={isPending}
        />
        {!isPending && !isError ? (
          codigos.length > 0 ? (
            <>
              <div className="h-64 w-full">
                <ResponsiveContainer height="100%" width="100%">
                  <LineChart data={filas} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={CHART_NEUTRAL.border} vertical={false} />
                    <XAxis axisLine={false} dataKey="semana" tick={AXIS_TICK_STYLE} tickLine={false} />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tick={AXIS_TICK_STYLE}
                      tickFormatter={(v: number) => NUM_CL.format(v)}
                      tickLine={false}
                      width={36}
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_CONTENT_STYLE}
                      formatter={(value) => `${NUM_CL_1.format(Number(value))} h`}
                      itemStyle={TOOLTIP_ITEM_STYLE}
                      labelFormatter={(label) => `Semana del ${label}`}
                      labelStyle={TOOLTIP_LABEL_STYLE}
                    />
                    {codigos.map((codigo, i) => (
                      <Line
                        dataKey={codigo}
                        dot={false}
                        isAnimationActive={false}
                        key={codigo}
                        stroke={seriesColor(i)}
                        strokeWidth={2}
                        type="linear"
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div data-testid="leyenda-horas-semanales">
                <ChartLegendRow items={codigos.map((codigo, i) => ({ key: codigo, label: codigo, color: seriesColor(i) }))} />
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Sin actividad en el rango.</p>
          )
        ) : null}
      </Card.Content>
    </Card>
  );
}

/** Rango de mes propio de una sección — cada sección filtra por su cuenta
 * (pedido del administrador: el filtro es por sección, no global). */
function useRangoMes() {
  const [mes, setMes] = useState(() => mesValue(new Date()));
  const rango = useMemo(() => rangoDeMes(mes), [mes]);
  return { mes, setMes, rango };
}

/** Selector de mes de una sección — mismo control que tenía el header global. */
function FiltroMes({ mes, onChange }: { mes: string; onChange: (mes: string) => void }) {
  const meses = useMemo(() => opcionesMes(), []);
  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      Mes
      <select
        className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-foreground"
        onChange={(event) => onChange(event.target.value)}
        value={mes}
      >
        {meses.map((opcion) => (
          <option key={opcion.value} value={opcion.value}>
            {opcion.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function SeccionEquipos() {
  const { mes, setMes, rango } = useRangoMes();
  const rangoSem = useMemo(() => rangoSemanas(SEMANAS_GRAFICO), []);
  const semanal = useDashboardEquipos(rangoSem);
  const { data, isPending, isError, error } = useDashboardEquipos(rango);

  const equipos = useMemo(() => [...(data ?? [])].sort((a, b) => b.horas - a.horas), [data]);

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-foreground">Equipos</h2>
        <FiltroMes mes={mes} onChange={setMes} />
      </div>

      {isPending ? <ChartSkeleton /> : null}

      {isError ? (
        <p className="text-sm text-danger-soft-foreground" role="alert">
          {error instanceof Error ? error.message : 'No se pudo cargar las métricas de equipos.'}
        </p>
      ) : null}

      {!isPending && !isError && data ? (
        <>
          <EquiposKpis equipos={equipos} />
          <HorasSemanalesCard
            equipos={semanal.data}
            error={semanal.error}
            isError={semanal.isError}
            isPending={semanal.isPending}
          />
          <Card>
            <Card.Header>
              <Card.Title>Horas por equipo</Card.Title>
              <Card.Description>Ordenado de mayor a menor. Abre un equipo para ver su detalle diario.</Card.Description>
            </Card.Header>
            <Card.Content>
              {equipos.length > 0 ? (
                <>
                  <BarrasSimples data={equipos} unidad="h" xKey="internalCode" yKey="horas" />
                  <EquiposDrilldown equipos={equipos} />
                </>
              ) : (
                <p className="text-sm text-muted-foreground">No hay equipos registrados.</p>
              )}
            </Card.Content>
          </Card>
        </>
      ) : null}
    </section>
  );
}

/** Error / skeleton comunes de las secciones del rango. */
function EstadoSeccion({
  isPending,
  isError,
  error,
  fallback,
}: {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  fallback: string;
}) {
  if (isPending) return <ChartSkeleton />;
  if (isError) {
    return (
      <p className="text-sm text-danger-soft-foreground" role="alert">
        {error instanceof Error ? error.message : fallback}
      </p>
    );
  }
  return null;
}

/**
 * Barras de una sola serie con los ejes/tooltip compartidos del dashboard.
 * Cada barra se pinta según su nivel respecto del PROMEDIO del propio gráfico
 * (verde sobre +10%, ámbar en torno, rojo bajo −10%) y el promedio se marca
 * como línea punteada — pedido del administrador: distinguir altos, medios y
 * bajos de un vistazo.
 */
function BarrasSimples({
  data,
  xKey,
  yKey,
  altura = 'h-64',
  tickFormatter,
  unidad,
}: {
  data: object[];
  xKey: string;
  yKey: string;
  altura?: string;
  tickFormatter?: (value: string) => string;
  /** Sufijo del tooltip y de la etiqueta del promedio (p. ej. «h»). */
  unidad?: string;
}) {
  const valores = data.map((d) => Number((d as Record<string, unknown>)[yKey]) || 0);
  const promedio = valores.length > 0 ? valores.reduce((a, b) => a + b, 0) / valores.length : 0;
  const sufijo = unidad ? ` ${unidad}` : '';
  return (
    <div className="flex flex-col gap-1">
      <div className={`${altura} w-full`}>
        <ResponsiveContainer height="100%" width="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={CHART_NEUTRAL.border} vertical={false} />
            <XAxis axisLine={false} dataKey={xKey} tick={AXIS_TICK_STYLE} tickFormatter={tickFormatter} tickLine={false} />
            <YAxis allowDecimals={false} axisLine={false} tick={AXIS_TICK_STYLE} tickLine={false} width={36} />
            <Tooltip
              contentStyle={TOOLTIP_CONTENT_STYLE}
              cursor={{ fill: CHART_NEUTRAL.surfaceSecondary }}
              formatter={(value) => [`${value}${sufijo}`, yKey === 'horas' ? 'Horas' : 'Vueltas']}
              itemStyle={TOOLTIP_ITEM_STYLE}
              labelStyle={TOOLTIP_LABEL_STYLE}
            />
            {promedio > 0 ? (
              <ReferenceLine
                label={{
                  value: `Prom. ${NUM_CL_1.format(promedio)}${sufijo}`,
                  fill: CHART_NEUTRAL.muted,
                  fontSize: 11,
                  position: 'insideTopRight',
                }}
                stroke={CHART_NEUTRAL.muted}
                strokeDasharray="4 4"
                y={promedio}
              />
            ) : null}
            <Bar dataKey={yKey} isAnimationActive={false} maxBarSize={28} radius={[4, 4, 0, 0]}>
              {valores.map((valor, indice) => (
                <Cell fill={NIVEL_PROMEDIO_COLOR[nivelRespectoPromedio(valor, promedio)]} key={indice} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ChartLegendRow
        items={(['alto', 'medio', 'bajo'] as const).map((nivel) => ({
          key: nivel,
          label: NIVEL_PROMEDIO_LABEL[nivel],
          color: NIVEL_PROMEDIO_COLOR[nivel],
        }))}
      />
    </div>
  );
}

function SeccionSupervisores() {
  const { mes, setMes, rango } = useRangoMes();
  const { data, isPending, isError, error } = useDashboardSupervisores(rango);

  const turnos = (['DIURNO', 'NOCTURNO'] as const).map((turno) => ({
    turno,
    horas: data?.porTurno[turno]?.horas ?? 0,
    equipos: data?.porTurno[turno]?.equipos ?? 0,
  }));

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-foreground">Supervisores</h2>
        <FiltroMes mes={mes} onChange={setMes} />
      </div>
      <EstadoSeccion
        error={error}
        fallback="No se pudo cargar el resumen por supervisor."
        isError={isError}
        isPending={isPending}
      />
      {!isPending && !isError && data ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <Card.Header>
              <Card.Title>Horas por turno</Card.Title>
              <Card.Description>Diurno vs. nocturno en el mes.</Card.Description>
            </Card.Header>
            <Card.Content>
              <BarrasSimples altura="h-48" data={turnos} xKey="turno" yKey="horas" />
              <ul className="flex flex-wrap gap-x-6 gap-y-1 pt-2">
                {turnos.map((t) => (
                  <li className="text-sm text-muted-foreground" data-testid={`turno-${t.turno}`} key={t.turno}>
                    {t.turno}: <span className="font-mono text-foreground">{formatHoras(t.horas)}</span> · {t.equipos}{' '}
                    equipos
                  </li>
                ))}
              </ul>
            </Card.Content>
          </Card>

          <Card>
            <Card.Header>
              <Card.Title>Por supervisor</Card.Title>
            </Card.Header>
            <Card.Content>
              {data.porSupervisor.length > 0 ? (
                <Table variant="secondary">
                  <Table.ScrollContainer>
                    <Table.Content aria-label="Horas por supervisor" className="min-w-full">
                      <Table.Header>
                        <Table.Column isRowHeader>Supervisor</Table.Column>
                        <Table.Column>Horas</Table.Column>
                        <Table.Column>Equipos</Table.Column>
                        <Table.Column>Turnos</Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {data.porSupervisor.map((sup) => {
                          // supervisorId puede venir "" (tarjetas sin asignar): solo es clave, nunca un id navegable.
                          const clave = sup.supervisorId || 'sin-asignar';
                          return (
                            <Table.Row data-testid={`supervisor-${clave}`} id={clave} key={clave}>
                              <Table.Cell>{sup.nombre}</Table.Cell>
                              <Table.Cell className="font-mono text-sm">{formatHoras(sup.horas)}</Table.Cell>
                              <Table.Cell className="font-mono text-sm">{sup.equipos}</Table.Cell>
                              <Table.Cell className="font-mono text-sm">{sup.turnos}</Table.Cell>
                            </Table.Row>
                          );
                        })}
                      </Table.Body>
                    </Table.Content>
                  </Table.ScrollContainer>
                </Table>
              ) : (
                <p className="text-sm text-muted-foreground">Sin turnos registrados en el mes.</p>
              )}
            </Card.Content>
          </Card>
        </div>
      ) : null}

      <TrabajosExtraCard rango={rango} />

      <VueltasBlock rango={rango} />
    </section>
  );
}

/** Card de trabajos extraordinarios (mantenedores). Vive DENTRO de la sección
 * Supervisores (pedido del administrador: no amerita sección propia) con su
 * propio estado de carga/error, independiente del de supervisores. */
function TrabajosExtraCard({ rango }: { rango: RangoDashboard }) {
  const { data, isPending, isError, error } = useDashboardMantenedores(rango);
  const plural = (n: number) => (n === 1 ? 'trabajo' : 'trabajos');

  return (
    <Card>
      <Card.Header>
        <Card.Title>Horas de trabajos extra por equipo</Card.Title>
        {!isPending && !isError && data ? (
          <Card.Description data-testid="mantenedores-total">
            Total del mes: {formatHoras(data.total.horas)} en {data.total.trabajos} {plural(data.total.trabajos)}.
          </Card.Description>
        ) : null}
      </Card.Header>
      <Card.Content>
        <EstadoSeccion
          error={error}
          fallback="No se pudo cargar el resumen de trabajos extra."
          isError={isError}
          isPending={isPending}
        />
        {!isPending && !isError && data ? (
          data.porEquipo.length > 0 ? (
            <>
              <BarrasSimples data={data.porEquipo} xKey="internalCode" yKey="horas" />
              <ul className="flex flex-col pt-2">
                {data.porEquipo.map((e) => (
                  <li
                    className="flex items-center gap-3 border-t border-border py-2 text-sm first:border-t-0"
                    data-testid={`mantenedor-${e.equipmentId}`}
                    key={e.equipmentId}
                  >
                    <span className="font-mono text-foreground">{e.internalCode}</span>
                    <span className="ms-auto font-mono text-muted-foreground">{formatHoras(e.horas)}</span>
                    <span className="w-24 text-end text-muted-foreground">
                      {e.trabajos} {plural(e.trabajos)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No hay trabajos extra en el mes.</p>
          )
        ) : null}
      </Card.Content>
    </Card>
  );
}

/** Días locales (YYYY-MM-DD) de `desde` a `hasta`, ambos incluidos. */
function diasDelRango(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  const fin = fromDateOnly(hasta);
  for (
    let dia = fromDateOnly(desde);
    dia <= fin && dias.length < 100;
    dia = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate() + 1)
  ) {
    dias.push(toDateOnly(dia));
  }
  return dias;
}

/** Bloque de vueltas de producción. Vive DENTRO de la sección Supervisores
 * (pedido del administrador), con estado propio independiente. Cada tarjeta
 * abre un popup con el detalle DÍA A DÍA de SU sección — nunca una lista que
 * mezcle secciones: tienen tarifa distinta y no se combinan ni suman. */
function VueltasBlock({ rango }: { rango: RangoDashboard }) {
  const { data, isPending, isError, error } = useDashboardVueltas(rango);
  // Sección cuyo detalle diario está abierto; null = cerrado.
  const [detalleSeccion, setDetalleSeccion] = useState<string | null>(null);

  const seccionAbierta = data?.porSeccion.find((sec) => sec.seccion === detalleSeccion) ?? null;
  // El popup lista TODOS los días del rango (pedido del administrador), no
  // solo los que traen vueltas: se rellena el calendario hasta hoy (los días
  // futuros del mes en curso no aportan) y los días de la serie se conservan
  // siempre, vengan o no dentro del relleno.
  const hoy = toDateOnly(new Date());
  const hastaVisible = rango.hasta < hoy ? rango.hasta : hoy;
  const porFecha = new Map((seccionAbierta?.serieDiaria ?? []).map((d) => [d.fecha, d.vueltas]));
  const fechas = new Set(rango.desde <= hastaVisible ? diasDelRango(rango.desde, hastaVisible) : []);
  for (const fecha of porFecha.keys()) fechas.add(fecha);
  const dias = [...fechas].sort((a, b) => b.localeCompare(a)).map((fecha) => ({
    fecha,
    vueltas: porFecha.get(fecha) ?? 0,
  }));
  // El promedio (el mismo criterio de las barras) se calcula sobre los días
  // CON vueltas: el relleno en cero no debe hundirlo.
  const activos = dias.filter((d) => d.vueltas > 0);
  const promedio = activos.length > 0 ? activos.reduce((acc, d) => acc + d.vueltas, 0) / activos.length : 0;

  return (
    <div className="flex flex-col gap-3">
      <EstadoSeccion
        error={error}
        fallback="No se pudieron cargar las vueltas."
        isError={isError}
        isPending={isPending}
      />
      {!isPending && !isError && data ? (
        <>
          {data.porSeccion.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {data.porSeccion.map((sec) => (
                <Card data-testid={`vueltas-${sec.seccion}`} key={sec.seccion}>
                  <Card.Header>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Card.Description className="text-[11px] font-semibold tracking-wider text-(--eyebrow-color) uppercase">
                          {`Vueltas ${(SECCION_LABEL[sec.seccion] ?? sec.seccion).toLowerCase()}`}
                        </Card.Description>
                        <Card.Title className="font-display text-[26px] font-semibold tracking-[-0.02em] text-foreground">
                          {NUM_CL.format(sec.vueltasTotales)}
                        </Card.Title>
                        <Card.Description>
                          {sec.camiones} {sec.camiones === 1 ? 'camión' : 'camiones'}
                        </Card.Description>
                      </div>
                      <Button onPress={() => setDetalleSeccion(sec.seccion)} size="sm" variant="secondary">
                        Por día
                      </Button>
                    </div>
                  </Card.Header>
                  <Card.Content>
                    <BarrasSimples altura="h-32" data={sec.serieDiaria} tickFormatter={formatDia} xKey="fecha" yKey="vueltas" />
                  </Card.Content>
                </Card>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Sin vueltas registradas en el mes.</p>
          )}
        </>
      ) : null}

      <KpiDetailModal
        isOpen={seccionAbierta !== null}
        onOpenChange={(open) => {
          if (!open) setDetalleSeccion(null);
        }}
        title={
          seccionAbierta
            ? `Vueltas ${(SECCION_LABEL[seccionAbierta.seccion] ?? seccionAbierta.seccion).toLowerCase()} · por día`
            : 'Vueltas por día'
        }
      >
        {seccionAbierta ? (
          <>
            <p className="pb-2 text-sm text-muted-foreground">
              Promedio diario (días con vueltas):{' '}
              <span className="font-mono text-foreground">{NUM_CL_1.format(promedio)}</span> vueltas.
            </p>
            {dias.map((dia) => {
              const nivel = nivelRespectoPromedio(dia.vueltas, promedio);
              return (
                <div
                  className="flex items-center gap-3 border-t border-border py-2 first:border-t-0"
                  data-testid={`vueltas-dia-${dia.fecha}`}
                  key={dia.fecha}
                >
                  <span className="font-mono text-sm text-muted-foreground">{formatDia(dia.fecha)}</span>
                  {dia.vueltas > 0 ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="inline-block size-2.5 rounded-full"
                        style={{ backgroundColor: NIVEL_PROMEDIO_COLOR[nivel] }}
                      />
                      <span className="text-xs text-muted-foreground">{NIVEL_PROMEDIO_LABEL[nivel]}</span>
                      <span className="ms-auto font-mono text-sm font-semibold text-foreground">
                        {NUM_CL.format(dia.vueltas)}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-xs text-muted-foreground">Sin vueltas</span>
                      <span className="ms-auto font-mono text-sm text-muted-foreground">—</span>
                    </>
                  )}
                </div>
              );
            })}
          </>
        ) : null}
      </KpiDetailModal>
    </div>
  );
}

/** Ítems bajo el mínimo de su bodega — mismo dato que el KPI de arriba. */
function InsumosBajoStockSection() {
  const { rows, isPending, isError, error } = useLowStockRows();
  const navigate = useNavigate();
  const aInventario = canOpenPath(usePermissions().role, '/inventario');
  // En tablet y celular, tarjetas: la tabla de cinco columnas se salía del ancho.
  const esEscritorio = useMediaQuery(DESKTOP_QUERY);

  return (
    <Card className="flex flex-col gap-3">
      <Card.Header>
        <div className="flex items-center justify-between gap-2">
          <Card.Title>Insumos bajo stock mínimo</Card.Title>
          <div className="flex items-center gap-2">
            {/* Mismo destino que el «Ver todo» del KPI: el inventario con el
               filtro de atención preseleccionado. */}
            {aInventario ? (
              <Button onPress={() => void navigate('/inventario?filtro=bajo-minimo')} size="sm" variant="secondary">
                Ver inventario →
              </Button>
            ) : null}
          </div>
        </div>
        <Card.Description>
          Repuestos e insumos que requieren reposición, con la bodega donde faltan.
        </Card.Description>
      </Card.Header>

      {isPending ? (
        <div className="flex justify-center py-8">
          <Spinner color="accent" size="sm" />
        </div>
      ) : null}

      {isError ? (
        <p className="px-1 text-sm text-danger-soft-foreground" role="alert">
          {error instanceof Error ? error.message : 'No se pudo cargar los insumos bajo stock mínimo.'}
        </p>
      ) : null}

      {!isPending && !isError && rows.length > 0 && !esEscritorio ? (
        <ul aria-label="Ítems bajo stock mínimo" className="m-0 flex list-none flex-col gap-2.5 p-0">
          {rows.map(({ item, stock }) => (
            <li
              className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3.5"
              key={`${item.id}-${stock.branchId}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col">
                  <span className="text-sm font-semibold text-foreground">{item.name}</span>
                  <span className="text-xs text-muted-foreground">
                    <span className="font-mono">{item.sku}</span> · {stock.branch.name}
                  </span>
                </div>
                <Chip color={stock.quantity === 0 ? 'danger' : 'warning'} size="sm" variant="soft">
                  {stock.quantity === 0 ? 'Sin stock' : 'Bajo mínimo'}
                </Chip>
              </div>
              <dl className="m-0 grid grid-cols-2 gap-2 rounded-xl bg-surface-secondary px-3 py-2 text-sm">
                <div className="flex flex-col">
                  <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Existencia</dt>
                  <dd className="m-0 font-mono font-semibold text-foreground">
                    {stock.quantity} {UNIT_SYMBOLS[item.unit]}
                  </dd>
                </div>
                <div className="flex flex-col">
                  <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Mínimo</dt>
                  <dd className="m-0 font-mono text-foreground">
                    {stock.minimumQuantity} {UNIT_SYMBOLS[item.unit]}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      ) : null}

      {!isPending && !isError && rows.length > 0 && esEscritorio ? (
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content aria-label="Ítems bajo stock mínimo" className="min-w-full">
              <Table.Header>
                <Table.Column isRowHeader>Ítem</Table.Column>
                <Table.Column>Bodega</Table.Column>
                <Table.Column>Existencia</Table.Column>
                <Table.Column>Mínimo</Table.Column>
                <Table.Column>Estado</Table.Column>
              </Table.Header>
              <Table.Body>
                {rows.map(({ item, stock }) => (
                  <Table.Row key={`${item.id}-${stock.branchId}`}>
                    <Table.Cell>
                      <span className="font-mono text-xs text-muted-foreground">{item.sku}</span>{' '}
                      {item.name}
                    </Table.Cell>
                    <Table.Cell className="text-sm">{stock.branch.name}</Table.Cell>
                    <Table.Cell className="font-mono text-sm">
                      {stock.quantity} {UNIT_SYMBOLS[item.unit]}
                    </Table.Cell>
                    <Table.Cell className="font-mono text-sm">
                      {stock.minimumQuantity} {UNIT_SYMBOLS[item.unit]}
                    </Table.Cell>
                    <Table.Cell>
                      <Chip color={stock.quantity === 0 ? 'danger' : 'warning'} size="sm" variant="soft">
                        {stock.quantity === 0 ? 'Sin stock' : 'Bajo mínimo'}
                      </Chip>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      ) : null}

      {!isPending && !isError && rows.length === 0 ? (
        <p className="px-1 text-sm text-muted-foreground">
          No hay ítems bajo el mínimo de su bodega.
        </p>
      ) : null}
    </Card>
  );
}

/** Sección «Otros»: agrupa hallazgos recientes e insumos bajo stock, que no
 * pertenecen a Equipos ni Supervisores (pedido del administrador). */
function SeccionOtros() {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-foreground">Otros</h2>
      <HallazgosRecientesSection />
      <InsumosBajoStockSection />
    </section>
  );
}

export function DashboardView() {
  const { user } = useCurrentUser();
  // Estado de mantencion (compartido con el carrusel de flota del resumen del día para el aviso en cada equipo).
  const { data: mantenciones } = useMaintenanceStatusByEquipment();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-medium tracking-[0.14em] text-(--eyebrow-color) uppercase">
          SMI · Dashboard
        </span>
        <h1 className="font-display text-[28px] font-semibold tracking-[-0.03em] text-foreground">
          Hola, {user?.name || user?.email}
        </h1>
        <p className="text-sm text-muted-foreground">Resumen general del sistema.</p>
      </div>

      {/* Primero lo accionable: mantenciones próximas, stock bajo y hallazgos
         (pedido del administrador: estas cards abren el dashboard). */}
      <SummaryCards />

      <ChequeosHoyCard />

      <ResumenDia mantenciones={mantenciones} />

      <SeccionEquipos />

      <SeccionSupervisores />

      <SeccionOtros />
    </div>
  );
}
