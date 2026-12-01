import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Button,
  Card,
  FieldError,
  Label,
  ListBox,
  Modal,
  Select,
  Spinner,
  Table,
  TextArea,
  TextField,
  Input,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { Chip } from '../components/ui/Chip';
import { LayoutGrid, SquareKanban, Table2 } from 'lucide-react';

import { OrdenesTrabajoView } from './OrdenesTrabajoView';

import { PizarraMantenciones } from '../components/mantenimiento/pizarra/PizarraMantenciones';
import {
  avisoLecturaMantencion,
  avisoLecturaMayor,
  fotosIntervencion,
  lecturaMantencion,
  leerLecturaMantencion,
  preguntaSiEsPauta,
  PREGUNTA_MANTENCION_PAUTA,
  type EquipmentRef,
} from '../components/mantenimiento/workshop';
import { FotosField } from '../components/terreno/FotosField';

import { useEquipment } from '../hooks/useEquipment';
import { DESKTOP_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { useFinishTask, useIntervenciones } from '../hooks/useIntervenciones';
import { usePermissions } from '../hooks/usePermissions';
import { useItems } from '../hooks/useInventory';
import { useActualizarOrden, useOrdenes } from '../hooks/useOrdenes';
import { RESPONSIVE_SHEET_DIALOG_WIDE_CLASS } from '../components/flota/modal-styles';
import { SortControl } from '../components/ui/SortControl';
import { sortableHeader } from '../components/ui/SortableHeader';
import { NUM_CL_1 } from '../lib/dashboard-format';
import { describeSort, type SortMeta } from '../lib/sort-description';
import { sortRows, toTimestamp, type SortColumn, type TableSort } from '../lib/table-sort';
import { ESTADO_OT_LABELS, PRIORIDAD_OT_OPTIONS, estadoOTChipColor } from '../config/mantenimiento-colors';
import type { EquipmentStatus } from '../types/equipment';
import type { OrdenTrabajo, PrioridadOT, Tarea } from '../types/mantenimiento';

const TIPOS = ['PREVENTIVA', 'CORRECTIVA'] as const;

/** Órdenes que el taller no terminó: las que se pueden cerrar desde acá. */
const SIN_TERMINAR = new Set(['PENDIENTE', 'ASIGNADA', 'EN_PROCESO']);

/** Cómo queda el equipo al cerrar — mismas dos opciones que «Finalizar tarea». */
const EQUIPO_FINAL: { valor: EquipmentStatus; label: string }[] = [
  { valor: 'OPERATIONAL', label: 'Operativo' },
  { valor: 'OUT_OF_SERVICE', label: 'Inoperativo' },
];

const TIPO_LABEL: Record<string, string> = { PREVENTIVA: 'Preventiva', CORRECTIVA: 'Correctiva' };

const TIPO_COLOR: Record<string, 'accent' | 'warning'> = { PREVENTIVA: 'accent', CORRECTIVA: 'warning' };

function formatFecha(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CL', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Día local (YYYY-MM-DD) — mismo criterio que los filtros de fecha de
 * `TrabajosExtraAdminView`: se compara contra lo que el usuario ve. */
function diaLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Cuándo se hizo la mantención: la última tarea completada manda; sin
 * `hechaAt` (tareas viejas) cae al `updatedAt` de la orden (el cruce a
 * COMPLETADA fue su última escritura). */
function fechaDeMantencion(orden: OrdenTrabajo): string {
  const hechas = orden.tareas.map((t) => t.hechaAt).filter((v): v is string => Boolean(v));
  if (hechas.length === 0) return orden.updatedAt;
  return hechas.reduce((max, v) => (v > max ? v : max));
}

/** Nombres únicos de quienes completaron tareas, en orden de aparición. */
function mantenedoresDe(orden: OrdenTrabajo): string[] {
  const nombres: string[] = [];
  for (const tarea of orden.tareas) {
    if (tarea.hechaPorNombre && !nombres.includes(tarea.hechaPorNombre)) {
      nombres.push(tarea.hechaPorNombre);
    }
  }
  return nombres;
}

/** Desempate: la mantención más antigua primero (en ascendente). */
const porFechaMantencion = (a: OrdenTrabajo, b: OrdenTrabajo): number =>
  (toTimestamp(fechaDeMantencion(a)) ?? 0) - (toTimestamp(fechaDeMantencion(b)) ?? 0);

const OPCIONES_ORDEN: SortMeta[] = [
  { id: 'fecha', label: 'Fecha', reading: 'date' },
  { id: 'equipo', label: 'Equipo', reading: 'text' },
  { id: 'mantencion', label: 'Mantención', reading: 'text' },
  { id: 'tipo', label: 'Tipo', reading: 'text' },
  { id: 'mantenedor', label: 'Mantenedor', reading: 'text' },
  { id: 'tareas', label: 'Tareas', reading: ['con menos tareas hechas primero', 'con más tareas hechas primero'] },
];

/** Por defecto: la mantención más reciente primero. */
const ORDEN_INICIAL: TableSort = { column: 'fecha', direction: 'descending' };

function Dato({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3.5 border-t border-separator py-2.5">
      <span className="shrink-0 text-[11px] font-bold tracking-wider text-(--label-color) uppercase">{label}</span>
      <span className="text-right text-sm text-foreground">{value}</span>
    </div>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[11px] font-bold tracking-wider text-(--label-color) uppercase">{titulo}</span>
      {children}
    </div>
  );
}

function TareaRealizada({ tarea }: { tarea: Tarea }) {
  return (
    <div className="rounded-xl border border-border bg-surface-secondary/50 px-3 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-foreground">{tarea.texto}</span>
        <span className="text-xs text-muted-foreground">
          {tarea.hechaPorNombre ?? '—'}
          {tarea.hechaAt ? ` · ${formatFecha(tarea.hechaAt)}` : ''}
        </span>
      </div>
      {tarea.notas ? <p className="mt-1 text-sm text-muted-foreground">{tarea.notas}</p> : null}
      {tarea.fotoUrl ? (
        <a
          className="mt-1 inline-block text-xs text-(--accent) hover:underline"
          href={tarea.fotoUrl}
          rel="noreferrer"
          target="_blank"
        >
          Ver foto de respaldo
        </a>
      ) : null}
    </div>
  );
}

/** Las fotos del cierre como miniaturas; cada una abre en grande. */
function FotosCierre({ urls }: { urls: string[] }) {
  if (urls.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {urls.map((url, i) => (
        <a key={url} href={url} rel="noreferrer" target="_blank">
          <img
            alt={`Foto del cierre ${i + 1}`}
            className="h-16 w-16 rounded-lg border border-border object-cover"
            src={url}
          />
        </a>
      ))}
    </div>
  );
}

/**
 * Detalle de UNA mantención: los datos de la orden, las tareas realizadas (qué
 * se hizo, quién, cuándo, foto) y las intervenciones del cierre con los
 * insumos descontados del stock. Los nombres de insumo salen del catálogo de
 * Inventario ya cacheado; un insumo que ya no está en el catálogo se muestra
 * por su id.
 */
function DetalleMantencionModal({
  orden,
  codigoEquipo,
  onClose,
  onEditar,
  onFinalizar,
}: {
  orden: OrdenTrabajo | null;
  codigoEquipo: string;
  onClose: () => void;
  /** Sin él (rol sin `orden.update`) no hay «Editar». */
  onEditar?: () => void;
  /** Solo en una orden sin terminar y para quien puede cerrarla. */
  onFinalizar?: () => void;
}) {
  const { data: intervenciones, isPending: cargandoIntervenciones } = useIntervenciones(orden?.id);
  const { data: items } = useItems({ isActive: true });
  const nombreInsumo = (insumoId: string) => items?.find((item) => item.id === insumoId)?.name ?? insumoId;

  return (
    <Modal.Backdrop
      isDismissable
      isOpen={orden !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Container>
        <Modal.Dialog className={`${RESPONSIVE_SHEET_DIALOG_WIDE_CLASS} sm:w-full`}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading className="font-display text-xl font-semibold tracking-[-0.02em]">
              {orden?.titulo ?? ''}
            </Modal.Heading>
            {orden ? (
              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                <Chip color={TIPO_COLOR[orden.tipo] ?? 'default'} size="sm" variant="soft">
                  {TIPO_LABEL[orden.tipo] ?? orden.tipo}
                </Chip>
                {orden.estado !== 'COMPLETADA' ? (
                  <Chip color={estadoOTChipColor(orden.estado)} size="sm" variant="soft">
                    {ESTADO_OT_LABELS[orden.estado]}
                  </Chip>
                ) : null}
                <span className="font-mono text-sm text-muted-foreground">{codigoEquipo}</span>
              </div>
            ) : null}
          </Modal.Header>
          <Modal.Body>
            {orden ? (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 gap-x-7 sm:grid-cols-2 [&>*:first-child]:border-t-0 sm:[&>*:nth-child(2)]:border-t-0">
                  <Dato label="Fecha" value={formatFecha(fechaDeMantencion(orden))} />
                  <Dato label="Equipo" value={codigoEquipo} />
                  <Dato label="Tipo" value={TIPO_LABEL[orden.tipo] ?? orden.tipo} />
                  <Dato label="Realizada por" value={mantenedoresDe(orden).join(', ') || '—'} />
                </div>

                <Seccion
                  titulo={`Tareas realizadas (${orden.tareas.filter((t) => t.hecha).length}/${orden.tareas.length})`}
                >
                  <div className="flex flex-col gap-1.5">
                    {orden.tareas.map((tarea) => (
                      <TareaRealizada key={tarea.id} tarea={tarea} />
                    ))}
                    {orden.tareas.length === 0 ? (
                      <p className="text-sm text-muted-foreground">La orden no tenía checklist de tareas.</p>
                    ) : null}
                  </div>
                </Seccion>

                <Seccion titulo="Intervenciones e insumos">
                  {cargandoIntervenciones ? (
                    <div className="flex justify-center py-4">
                      <Spinner color="accent" size="sm" />
                    </div>
                  ) : (intervenciones ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">Sin intervenciones registradas en esta orden.</p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {(intervenciones ?? []).map((intervencion) => (
                        <div className="rounded-xl border border-border px-3 py-2.5" key={intervencion.id}>
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-sm font-medium text-foreground">{intervencion.detalle}</span>
                            <span className="text-xs text-muted-foreground">
                              {intervencion.realizadaPor ?? '—'} · {formatFecha(intervencion.fecha)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {NUM_CL_1.format(intervencion.horasHombre)} h hombre
                            {intervencion.horometro != null
                              ? ` · horómetro ${NUM_CL_1.format(intervencion.horometro)}`
                              : ''}
                          </p>
                          {intervencion.insumos.length > 0 ? (
                            <ul className="mt-1.5 flex flex-col gap-0.5">
                              {intervencion.insumos.map((insumo) => (
                                <li className="text-sm text-foreground" key={insumo.id}>
                                  {nombreInsumo(insumo.insumoId)}{' '}
                                  <span className="text-muted-foreground">× {insumo.cantidad}</span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          <FotosCierre urls={fotosIntervencion(intervencion)} />
                        </div>
                      ))}
                    </div>
                  )}
                </Seccion>
              </div>
            ) : null}
          </Modal.Body>
          {onEditar || onFinalizar ? (
            <Modal.Footer>
              {onEditar ? (
                <Button onPress={onEditar} variant="secondary">
                  Editar
                </Button>
              ) : null}
              {onFinalizar ? <Button onPress={onFinalizar}>Marcar como finalizada</Button> : null}
            </Modal.Footer>
          ) : null}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * Cerrar desde el panel una orden que el taller dejó sin terminar (pedido del
 * administrador: a veces el mantenedor se olvida). Registra «qué se hizo» como
 * intervención SIN insumos —el stock lo descuenta el taller— y pasa la orden a
 * COMPLETADA con el estado en que queda el equipo, obligatorio igual que en
 * «Finalizar tarea» (`useFinishTask`: una sola escritura atómica por la cola).
 * Si es PREVENTIVA de la pauta o del servicio del liviano pide además la lectura
 * al momento de la mantención (prellenada con la actual del equipo; si la supera,
 * solo se avisa): desde ahí el backend cuenta el próximo cambio. En km la lectura
 * es entera y el punto es de miles («264.582» = 264582 km); en horas, decimal.
 * Una PREVENTIVA hecha a mano pregunta antes «¿Es la mantención de pauta?»
 * (parte en «No»): solo con «Sí» pide la lectura y la cuenta como la próxima
 * (`isScheduledService`); un chequeo se cierra sin lectura.
 */
function FinalizarMantencionModal({
  orden,
  equipos,
  onClose,
}: {
  orden: OrdenTrabajo;
  equipos: readonly EquipmentRef[] | undefined;
  onClose: () => void;
}) {
  const finalizar = useFinishTask();
  const [detalle, setDetalle] = useState('');
  const [equipoFinal, setEquipoFinal] = useState<EquipmentStatus | ''>('');
  // Opcionales, hasta 10 — el mismo campo que «Finalizar tarea» del taller.
  const [fotos, setFotos] = useState<File[]>([]);
  const pregunta = preguntaSiEsPauta(orden);
  const [esPauta, setEsPauta] = useState(false);
  const esPreventiva = orden.tipo === 'PREVENTIVA' && (!pregunta || esPauta);
  const campoLectura = lecturaMantencion(orden.equipoId, equipos);
  // El texto tal cual se escribe, leído según la unidad: en km, entero con
  // separador de miles; en horas, decimal. `''` si la lectura actual del
  // equipo no se conoce: hay que escribirla.
  const [lecturaTexto, setLecturaTexto] = useState(campoLectura.inicial);
  const [lecturaTocada, setLecturaTocada] = useState(false);
  const lecturaLeida = leerLecturaMantencion(lecturaTexto, campoLectura);
  const errorLectura = esPreventiva && 'error' in lecturaLeida ? lecturaLeida.error : null;
  // Con texto, el error se ve siempre (si no, el botón queda apagado sin
  // motivo a la vista); vacío, recién después de tocarlo.
  const verErrorLectura = errorLectura != null && (lecturaTocada || lecturaTexto.trim() !== '');
  // Avisos que no bloquean: «1.500» h se lee 1,5 y una lectura mayor que la
  // última conocida (la lista de Flota puede estar atrasada; decide el backend).
  const avisosLectura = [
    avisoLecturaMantencion(lecturaTexto, campoLectura.unidad),
    'valor' in lecturaLeida ? avisoLecturaMayor(lecturaLeida.valor, campoLectura) : null,
  ];
  const valido = detalle.trim().length >= 3 && equipoFinal !== '' && errorLectura == null;

  const guardar = () => {
    if (!valido || !equipoFinal) return;
    finalizar.mutate(
      {
        orden,
        intervencion: { tipo: orden.tipo, detalle: detalle.trim() },
        equipmentStatus: equipoFinal,
        ...(esPreventiva && 'valor' in lecturaLeida ? { lecturaMantencion: lecturaLeida.valor } : {}),
        ...(pregunta && esPauta ? { isScheduledService: true } : {}),
        fotos,
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Modal.Backdrop
      isDismissable
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Container>
        <Modal.Dialog className={`${RESPONSIVE_SHEET_DIALOG_WIDE_CLASS} sm:w-full`}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading className="font-display text-xl font-semibold tracking-[-0.02em]">
              Marcar como finalizada
            </Modal.Heading>
            <p className="pt-1 text-sm text-muted-foreground">{orden.titulo}</p>
          </Modal.Header>
          <Modal.Body>
            <div className="flex flex-col gap-4">
              <TextField fullWidth name="detalle" onChange={setDetalle} value={detalle}>
                <Label>Qué se hizo</Label>
                <TextArea placeholder="Lo que el taller realizó…" rows={3} />
              </TextField>
              {pregunta ? (
                <div className="flex flex-col gap-2">
                  <span className="text-sm font-medium text-foreground">{PREGUNTA_MANTENCION_PAUTA}</span>
                  <div aria-label={PREGUNTA_MANTENCION_PAUTA} className="flex flex-wrap gap-2" role="group">
                    {[
                      { valor: false, label: 'No' },
                      { valor: true, label: 'Sí' },
                    ].map((opcion) => (
                      <Button
                        aria-pressed={esPauta === opcion.valor}
                        key={opcion.label}
                        onPress={() => setEsPauta(opcion.valor)}
                        size="sm"
                        variant={esPauta === opcion.valor ? 'primary' : 'tertiary'}
                      >
                        {opcion.label}
                      </Button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Con «Sí» cuenta como la próxima mantención de la pizarra. Un chequeo es «No».
                  </p>
                </div>
              ) : null}
              {esPreventiva ? (
                <div className="flex flex-col gap-1">
                  <TextField
                    fullWidth
                    isInvalid={verErrorLectura}
                    name="lectura"
                    onChange={(texto) => {
                      setLecturaTexto(texto);
                      setLecturaTocada(true);
                    }}
                    value={lecturaTexto}
                  >
                    <Label>{campoLectura.label}</Label>
                    <Input
                      inputMode={campoLectura.unidad === 'km' ? 'numeric' : 'decimal'}
                      onFocus={(event) => event.currentTarget.select()}
                      placeholder=" "
                    />
                    {verErrorLectura ? <FieldError>{errorLectura}</FieldError> : null}
                    {avisosLectura.map((aviso, i) =>
                      aviso ? (
                        <p className="m-0 text-xs text-warning-soft-foreground" key={i} role="status">
                          {aviso}
                        </p>
                      ) : null,
                    )}
                  </TextField>
                  <p className="text-xs text-muted-foreground">Desde esta lectura se cuenta la próxima mantención.</p>
                </div>
              ) : null}
              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium text-foreground">Cómo queda el equipo</span>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Cómo queda el equipo">
                  {EQUIPO_FINAL.map((opcion) => (
                    <Button
                      aria-pressed={equipoFinal === opcion.valor}
                      key={opcion.valor}
                      onPress={() => setEquipoFinal(opcion.valor)}
                      size="sm"
                      variant={equipoFinal === opcion.valor ? 'primary' : 'tertiary'}
                    >
                      {opcion.label}
                    </Button>
                  ))}
                </div>
              </div>
              <FotosField
                copiarAMemoria
                descripcion="Opcional. Respalda el trabajo terminado, hasta 10 fotos."
                fotos={fotos}
                label="Fotos de lo realizado"
                variante="panel"
                onChange={setFotos}
              />
              <p className="text-xs text-muted-foreground">
                Los insumos no se cargan acá: si se usaron repuestos, los descuenta el taller desde su stock.
              </p>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button onPress={onClose} variant="tertiary">
              Cancelar
            </Button>
            <Button isDisabled={!valido} isPending={finalizar.isPending} onPress={guardar}>
              {({ isPending }) => (isPending ? <Spinner color="current" size="sm" /> : 'Finalizar mantención')}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** Corregir el título o la prioridad de una orden (`useActualizarOrden`, solo lo que cambió). */
function EditarMantencionModal({ orden, onClose }: { orden: OrdenTrabajo; onClose: () => void }) {
  const actualizar = useActualizarOrden();
  const [titulo, setTitulo] = useState(orden.titulo);
  const [prioridad, setPrioridad] = useState<PrioridadOT>(orden.prioridad);
  const hayCambios = titulo.trim() !== orden.titulo || prioridad !== orden.prioridad;
  const valido = titulo.trim().length >= 3;

  const guardar = () => {
    actualizar.mutate({ orden, input: { titulo: titulo.trim(), prioridad } }, { onSuccess: onClose });
  };

  return (
    <Modal.Backdrop
      isDismissable
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Container>
        <Modal.Dialog className={`${RESPONSIVE_SHEET_DIALOG_WIDE_CLASS} sm:w-full`}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading className="font-display text-xl font-semibold tracking-[-0.02em]">
              Editar mantención
            </Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_200px]">
              <TextField fullWidth isInvalid={!valido} name="titulo" onChange={setTitulo} value={titulo}>
                <Label>Título</Label>
                <Input />
              </TextField>
              <Select fullWidth value={prioridad} onChange={(value) => value && setPrioridad(value as PrioridadOT)}>
                <Label>Prioridad</Label>
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {PRIORIDAD_OT_OPTIONS.map((opcion) => (
                      <ListBox.Item id={opcion.value} key={opcion.value} textValue={opcion.label}>
                        {opcion.label}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button onPress={onClose} variant="tertiary">
              Cancelar
            </Button>
            <Button isDisabled={!hayCambios || !valido} isPending={actualizar.isPending} onPress={guardar}>
              {({ isPending }) => (isPending ? <Spinner color="current" size="sm" /> : 'Guardar cambios')}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

const SELECT_FILTRO = 'rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-foreground';

/**
 * Mantenciones del panel (`/mantenciones`, ADMIN y SECRETARIA). Por defecto,
 * la pizarra de mantenciones (`PizarraMantenciones`): el estado de cada equipo
 * como la pizarra blanca de faena. «Ver registro de mantención» lleva al
 * registro (`?vista=registro`) y «Volver a la pizarra» lo deshace. El ADMIN
 * tiene además «Vista tablero mantenedor», que va directo al tablero.
 *
 * El registro muestra por defecto las órdenes de trabajo COMPLETADAS del
 * taller —preventivas o correctivas—, con filtros por fecha, mantenedor y tipo, y el detalle en
 * popup (tareas, intervenciones, insumos). «Sin terminar» muestra las que el
 * taller dejó abiertas, para cerrarlas si el mantenedor se olvidó
 * (`FinalizarMantencionModal`). Es también el destino del aviso «Orden de
 * trabajo completada» del administrador (`?id=` abre el detalle).
 *
 * Solo para el ADMIN, el botón «Vista tablero» (`?vista=tablero`) cambia el
 * registro por el tablero del taller tal como lo ve el mantenedor
 * (`OrdenesTrabajoView contexto="panel"`): el flujo completo de las
 * mantenciones y la opción de crear, sin salir del panel.
 */
export function MantencionesAdminView() {
  const { data, isPending, isError, error } = useOrdenes();
  const { data: equipos } = useEquipment();
  const [params, setParams] = useSearchParams();
  // La tabla solo en escritorio: en tablet y celular, tarjetas que caben en el ancho.
  const esEscritorio = useMediaQuery(DESKTOP_QUERY);
  const { can, role } = usePermissions();
  const puedeEditar = can('orden.update');
  const puedeFinalizar = can('orden.finalizar');
  const [editando, setEditando] = useState<OrdenTrabajo | null>(null);
  const [finalizando, setFinalizando] = useState<OrdenTrabajo | null>(null);
  const estadoFiltro = params.get('estado') === 'sin-terminar' ? 'sin-terminar' : 'completadas';
  // El tablero es del ADMIN: a la SECRETARIA (misma ruta) ni el botón ni la
  // URL compartida le cambian la pantalla.
  const esAdmin = role === 'ADMIN';
  const vistaTablero = esAdmin && params.get('vista') === 'tablero';
  // Sin `vista` manda la pizarra. Cualquier `vista` (también un `?vista=tablero`
  // compartido a la SECRETARIA) lleva al registro, como antes de la pizarra.
  const vistaPizarra = !params.get('vista');
  const vistaActual = vistaPizarra ? 'pizarra' : vistaTablero ? 'tablero' : 'registro';

  // `equipoId` de la OT es soft-ref: puede traer el id del equipo o su código.
  const codigoDe = (equipoRef: string) =>
    equipos?.find((equipo) => equipo.id === equipoRef || equipo.internalCode === equipoRef)?.internalCode ?? equipoRef;

  const mantenciones = useMemo(
    () =>
      (data ?? [])
        .filter((orden) =>
          estadoFiltro === 'completadas' ? orden.estado === 'COMPLETADA' : SIN_TERMINAR.has(orden.estado),
        )
        .sort((a, b) => fechaDeMantencion(b).localeCompare(fechaDeMantencion(a))),
    [data, estadoFiltro],
  );

  const mantenedores = useMemo(() => {
    const nombres = new Set<string>();
    for (const orden of mantenciones) for (const nombre of mantenedoresDe(orden)) nombres.add(nombre);
    return [...nombres].sort((a, b) => a.localeCompare(b));
  }, [mantenciones]);

  const tipoFiltro = params.get('tipo') ?? 'TODOS';
  const mantenedorFiltro = params.get('mantenedor') ?? 'TODOS';
  const desde = params.get('desde') ?? '';
  const hasta = params.get('hasta') ?? '';
  const detalleId = params.get('id');

  const setFiltro = (clave: string, valor: string, vacio: string) => {
    const siguientes = new URLSearchParams(params);
    if (valor === vacio) siguientes.delete(clave);
    else siguientes.set(clave, valor);
    // Cambiar de vista (pizarra ↔ registro ↔ tablero) agrega una entrada al
    // historial para que «atrás» del navegador/Android vuelva a la pizarra;
    // los filtros, en cambio, reemplazan para no llenar el historial.
    setParams(siguientes, { replace: clave !== 'vista' });
  };

  const [sort, setSort] = useState<TableSort>(ORDEN_INICIAL);

  const columnasOrden: Record<string, SortColumn<OrdenTrabajo>> = {
    fecha: { kind: 'date', value: fechaDeMantencion },
    equipo: { kind: 'text', value: (o) => codigoDe(o.equipoId), tiebreak: porFechaMantencion },
    mantencion: { kind: 'text', value: (o) => o.titulo, tiebreak: porFechaMantencion },
    tipo: { kind: 'text', value: (o) => TIPO_LABEL[o.tipo] ?? o.tipo, tiebreak: porFechaMantencion },
    mantenedor: { kind: 'text', value: (o) => mantenedoresDe(o).join(', '), tiebreak: porFechaMantencion },
    tareas: {
      kind: 'number',
      value: (o) => o.tareas.filter((t) => t.hecha).length,
      tiebreak: (a, b) => a.tareas.length - b.tareas.length || porFechaMantencion(a, b),
    },
  };

  const lista = useMemo(
    () => {
      const filtradas = mantenciones.filter((orden) => {
        if (tipoFiltro !== 'TODOS' && orden.tipo !== tipoFiltro) return false;
        if (mantenedorFiltro !== 'TODOS' && !mantenedoresDe(orden).includes(mantenedorFiltro)) return false;
        const dia = diaLocal(fechaDeMantencion(orden));
        if (desde && dia < desde) return false;
        if (hasta && dia > hasta) return false;
        return true;
      });
      // El orden se aplica después de los filtros.
      return sortRows(filtradas, sort, columnasOrden);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `columnasOrden` deriva de `equipos` (vía `codigoDe`)
    [mantenciones, tipoFiltro, mantenedorFiltro, desde, hasta, sort, equipos],
  );

  // Se busca en todas: el aviso de una orden puede llegar con el filtro de la otra pestaña.
  const detalle = detalleId ? ((data ?? []).find((orden) => orden.id === detalleId) ?? null) : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium tracking-[0.14em] text-(--eyebrow-color) uppercase">
            SMI · Mantenciones
          </span>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.03em] text-foreground">Mantenciones</h1>
          <p className="text-sm text-muted-foreground">
            {vistaPizarra
              ? 'La pizarra de mantenciones: cuándo fue el último cambio de cada equipo, cuándo toca el próximo y cuánto le falta. Lo atrasado y lo que está por vencer, en rojo.'
              : vistaTablero
                ? 'El tablero del taller tal como lo ve el mantenedor: órdenes esperando, en proceso y finalizadas. Desde acá también puedes crear una.'
                : estadoFiltro === 'completadas'
                  ? 'Todas las mantenciones realizadas por el taller. Abre una para ver qué se hizo, quién y con qué insumos.'
                  : 'Las órdenes que el taller dejó abiertas. Si se terminaron y nadie las cerró, ábrelas y márcalas como finalizadas.'}
          </p>
        </div>
        {!vistaPizarra && !vistaTablero ? (
          <Chip color="accent" data-testid="total-filtrado" size="md" variant="soft">
            {lista.length.toLocaleString('es-CL')} {lista.length === 1 ? 'mantención' : 'mantenciones'}
          </Chip>
        ) : null}
      </div>

      {/* Las vistas, siempre a la vista (pedido del cliente, 24/11/2026): se salta directo a cualquiera sin
          pasar por las otras. El tablero del mantenedor es solo del ADMIN. Cambiar de vista agrega una entrada al
          historial (ver `setFiltro`), así que «atrás» vuelve a la anterior. */}
      <ToggleButtonGroup
        aria-label="Vista de mantenciones"
        className="w-fit flex-wrap"
        disallowEmptySelection
        selectedKeys={new Set([vistaActual])}
        selectionMode="single"
        onSelectionChange={(keys) => {
          const siguiente = Array.from(keys)[0];
          setFiltro('vista', siguiente === 'pizarra' ? '' : String(siguiente), '');
        }}
      >
        <ToggleButton id="pizarra">
          <LayoutGrid className="size-4" />
          Pizarra
        </ToggleButton>
        <ToggleButton id="registro">
          <Table2 className="size-4" />
          Registro de mantención
        </ToggleButton>
        {esAdmin ? (
          <ToggleButton id="tablero">
            <SquareKanban className="size-4" />
            Tablero del mantenedor
          </ToggleButton>
        ) : null}
      </ToggleButtonGroup>

      {vistaPizarra ? (
        <PizarraMantenciones />
      ) : vistaTablero ? (
        <OrdenesTrabajoView contexto="panel" />
      ) : (
        <Card>
          <Card.Header>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <Card.Title>Registro</Card.Title>
                <Card.Description>
                  {describeSort(sort, OPCIONES_ORDEN)} Toca el título de una columna para cambiar el orden. El total
                  sigue al filtro.
                </Card.Description>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  Estado
                  <select
                    className={SELECT_FILTRO}
                    onChange={(e) => setFiltro('estado', e.target.value, 'completadas')}
                    value={estadoFiltro}
                  >
                    <option value="completadas">Completadas</option>
                    <option value="sin-terminar">Sin terminar</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  Tipo
                  <select
                    className={SELECT_FILTRO}
                    onChange={(e) => setFiltro('tipo', e.target.value, 'TODOS')}
                    value={tipoFiltro}
                  >
                    <option value="TODOS">Todas</option>
                    {TIPOS.map((tipo) => (
                      <option key={tipo} value={tipo}>
                        {TIPO_LABEL[tipo]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  Mantenedor
                  <select
                    className={SELECT_FILTRO}
                    onChange={(e) => setFiltro('mantenedor', e.target.value, 'TODOS')}
                    value={mantenedorFiltro}
                  >
                    <option value="TODOS">Todos</option>
                    {mantenedores.map((nombre) => (
                      <option key={nombre} value={nombre}>
                        {nombre}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  Desde
                  <input
                    className={SELECT_FILTRO}
                    max={hasta || undefined}
                    onChange={(e) => setFiltro('desde', e.target.value, '')}
                    type="date"
                    value={desde}
                  />
                </label>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  Hasta
                  <input
                    className={SELECT_FILTRO}
                    min={desde || undefined}
                    onChange={(e) => setFiltro('hasta', e.target.value, '')}
                    type="date"
                    value={hasta}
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
                {error instanceof Error ? error.message : 'No se pudo cargar las mantenciones.'}
              </p>
            ) : null}

            {!isPending && !isError && lista.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                {mantenciones.length === 0
                  ? estadoFiltro === 'completadas'
                    ? 'Todavía no hay mantenciones completadas.'
                    : 'No hay mantenciones sin terminar.'
                  : 'Ninguna mantención calza con el filtro.'}
              </p>
            ) : null}

            {!isPending && !isError && lista.length > 0 && !esEscritorio ? (
              <>
                <SortControl onChange={setSort} options={OPCIONES_ORDEN} sort={sort} />
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {lista.map((orden) => (
                    <li
                      className="flex cursor-pointer flex-col gap-3 rounded-2xl border border-border bg-card p-4 hover:bg-default"
                      data-testid={`mantencion-fila-${orden.id}`}
                      key={orden.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setFiltro('id', orden.id, '')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setFiltro('id', orden.id, '');
                        }
                      }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-sm text-muted-foreground">
                          {formatFecha(fechaDeMantencion(orden))} ·{' '}
                          <span className="font-mono whitespace-nowrap text-foreground">
                            {codigoDe(orden.equipoId)}
                          </span>
                        </span>
                        <Chip color={TIPO_COLOR[orden.tipo] ?? 'default'} size="sm" variant="soft">
                          {TIPO_LABEL[orden.tipo] ?? orden.tipo}
                        </Chip>
                      </div>
                      <p className="m-0 text-[15px] font-semibold break-words text-foreground">{orden.titulo}</p>
                      {orden.estado !== 'COMPLETADA' ? (
                        <Chip className="w-fit" color={estadoOTChipColor(orden.estado)} size="sm" variant="soft">
                          {ESTADO_OT_LABELS[orden.estado]}
                        </Chip>
                      ) : null}
                      <dl className="m-0 grid grid-cols-2 gap-2 rounded-xl bg-surface-secondary px-3 py-2.5 text-sm">
                        <div className="flex min-w-0 flex-col">
                          <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Mantenedor
                          </dt>
                          <dd className="m-0 break-words text-foreground">{mantenedoresDe(orden).join(', ') || '—'}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Tareas
                          </dt>
                          <dd className="m-0 font-mono font-semibold text-foreground">
                            {orden.tareas.filter((t) => t.hecha).length}/{orden.tareas.length}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}

            {!isPending && !isError && lista.length > 0 && esEscritorio ? (
              <Table variant="secondary">
                <Table.ScrollContainer>
                  <Table.Content
                    aria-label="Mantenciones realizadas"
                    className="min-w-full"
                    onSortChange={(d) => setSort({ column: d.column, direction: d.direction })}
                    sortDescriptor={sort}
                  >
                    <Table.Header>
                      <Table.Column allowsSorting id="fecha" isRowHeader>
                        {sortableHeader('Fecha')}
                      </Table.Column>
                      <Table.Column allowsSorting id="equipo">
                        {sortableHeader('Equipo')}
                      </Table.Column>
                      <Table.Column allowsSorting className="w-full" id="mantencion">
                        {sortableHeader('Mantención')}
                      </Table.Column>
                      <Table.Column allowsSorting id="tipo">
                        {sortableHeader('Tipo')}
                      </Table.Column>
                      <Table.Column allowsSorting id="mantenedor">
                        {sortableHeader('Mantenedor')}
                      </Table.Column>
                      <Table.Column allowsSorting className="text-right" id="tareas">
                        {sortableHeader('Tareas')}
                      </Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {lista.map((orden) => (
                        <Table.Row
                          className="cursor-pointer"
                          data-testid={`mantencion-fila-${orden.id}`}
                          key={orden.id}
                          onAction={() => setFiltro('id', orden.id, '')}
                        >
                          <Table.Cell className="text-sm whitespace-nowrap text-muted-foreground">
                            {formatFecha(fechaDeMantencion(orden))}
                          </Table.Cell>
                          <Table.Cell className="font-mono text-sm whitespace-nowrap">
                            {codigoDe(orden.equipoId)}
                          </Table.Cell>
                          <Table.Cell className="max-w-0 truncate text-sm">
                            {orden.estado !== 'COMPLETADA' ? (
                              <Chip className="mr-2" color={estadoOTChipColor(orden.estado)} size="sm" variant="soft">
                                {ESTADO_OT_LABELS[orden.estado]}
                              </Chip>
                            ) : null}
                            {orden.titulo}
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap">
                            <Chip color={TIPO_COLOR[orden.tipo] ?? 'default'} size="sm" variant="soft">
                              {TIPO_LABEL[orden.tipo] ?? orden.tipo}
                            </Chip>
                          </Table.Cell>
                          <Table.Cell className="text-sm whitespace-nowrap">
                            {mantenedoresDe(orden).join(', ') || '—'}
                          </Table.Cell>
                          <Table.Cell className="text-right font-mono text-sm whitespace-nowrap">
                            {orden.tareas.filter((t) => t.hecha).length}/{orden.tareas.length}
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            ) : null}
          </Card.Content>
        </Card>
      )}

      <DetalleMantencionModal
        codigoEquipo={detalle ? codigoDe(detalle.equipoId) : ''}
        orden={detalle}
        onClose={() => setFiltro('id', '', '')}
        onEditar={
          puedeEditar && detalle
            ? () => {
                setEditando(detalle);
                setFiltro('id', '', '');
              }
            : undefined
        }
        onFinalizar={
          puedeFinalizar && detalle && SIN_TERMINAR.has(detalle.estado)
            ? () => {
                setFinalizando(detalle);
                setFiltro('id', '', '');
              }
            : undefined
        }
      />

      {editando ? <EditarMantencionModal orden={editando} onClose={() => setEditando(null)} /> : null}
      {finalizando ? (
        <FinalizarMantencionModal equipos={equipos} orden={finalizando} onClose={() => setFinalizando(null)} />
      ) : null}
    </div>
  );
}
