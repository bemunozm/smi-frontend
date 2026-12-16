import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertDialog,
  Button,
  Card,
  DateField,
  DateRangePicker,
  Input,
  Label,
  ListBox,
  Modal,
  RangeCalendar,
  Select,
  Spinner,
  Switch,
  Table,
  TextArea,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { Chip } from '../components/ui/Chip';
import { SortControl, type SortOption } from '../components/ui/SortControl';
import { MonthHeaderRow, MonthToggle } from '../components/ui/MonthHeader';
import { sortableHeader } from '../components/ui/SortableHeader';
import { Group } from 'react-aria-components/Group';
import type { DateValue } from 'react-aria-components/Calendar';

import { useEquipment } from '../hooks/useEquipment';
import { DESKTOP_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { useMonthGroups } from '../hooks/useMonthGroups';
import { useOperators } from '../hooks/useOperators';
import { usePermissions } from '../hooks/usePermissions';
import { canDeleteTrabajoExtra } from '../lib/permissions';
import {
  useCrearTrabajoExtra,
  useEditarTrabajoExtra,
  useEliminarTrabajoExtra,
  useFolioOcupado,
  useTrabajosExtraList,
} from '../hooks/useTrabajosExtra';
import { turnoLabel } from '../config/flota-colors';
import { RESPONSIVE_SHEET_DIALOG_WIDE_CLASS } from '../components/flota/modal-styles';
import { NUM_CL, NUM_CL_1 } from '../lib/dashboard-format';
import {
  ETIQUETA_NULO,
  actividadDeFila,
  horasDelDetalle,
  horasCobrables,
  lugarDeFila,
  mensajeFolioRepetido,
  normalizarFolio,
  numeroReport,
  pistaFolio,
  textoPistaFolio,
} from '../lib/trabajos-extra';
import { parseDecimal } from '../lib/decimal';
import { isAscendingDateSort, monthKeyOfDay } from '../lib/month-groups';
import { sortRows, type SortColumn, type TableSort } from '../lib/table-sort';
import { fechaRegistroIso, toDateTimeLocal } from '../lib/format';
import { construirExcelReport } from '../lib/report-excel';
import {
  ACTIVIDAD_DE_PLANTA,
  ACTIVIDADES,
  DESCRIPCION_ACTIVIDAD_MAX,
  TIPOS_ELEGIBLES,
  actividadLabel,
  destinoLabel,
  AYUDA_PLANTAS_SILOS,
  opcionesPlantasSilos,
  descripcionYObservaciones,
  plantasDeFila,
  reportNuloEdicionSchema,
  reportNuloFormSchema,
  tipoAlCambiarActividad,
  trabajoExtraEdicionSchema,
  trabajoExtraFormSchema,
} from '../types/trabajosExtra';
import type { ReportNuloEdicion, TrabajoExtraForm, TrabajoExtraordinario } from '../types/trabajosExtra';

const TURNOS = ['DIURNO', 'NOCTURNO'] as const;

/** Una fila del desglose mientras se escribe (horas como texto, igual que los
 * horómetros de este modal): el schema valida la forma final. */
interface FilaDetalleAdmin {
  actividad: string;
  lugar: string;
  plantas: string[];
  horas: string;
  descripcion: string;
}

const FILA_VACIA: FilaDetalleAdmin = { actividad: '', lugar: '', plantas: [], horas: '', descripcion: '' };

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

/** Día local (YYYY-MM-DD) de un timestamp — para comparar contra los inputs
 * `type="date"` del filtro con el mismo día que ve el usuario en la tabla. */
function diaLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const mesDe = (t: TrabajoExtraordinario): string => monthKeyOfDay(diaLocal(t.fecha));

/** Actividades legibles; «Otro» muestra el texto libre si lo trae. Un report
 * nulo no tiene actividades: se lee como tal. */
function actividadesDe(trabajo: TrabajoExtraordinario): string {
  if (trabajo.nulo) return 'Report nulo (papel anulado)';
  return trabajo.actividades
    .map((a) => (a === 'OTRO' && trabajo.otraActividad ? `Otro: ${trabajo.otraActividad}` : (actividadLabel[a] ?? a)))
    .join(', ');
}

/** Columna «Tipo» de la tabla: los tipos del desglose, sin repetir. */
function lugaresDe(trabajo: TrabajoExtraordinario): string {
  const filas = trabajo.detalleActividades ?? [];
  if (filas.length === 0) return '—';
  return [...new Set(filas.map((f) => lugarDeFila(f)))].join(', ');
}

/** Orden real de los turnos dentro de un día: el diurno va antes que el nocturno. */
const TURNO_ORDEN: Record<string, number> = { DIURNO: 0, NOCTURNO: 1 };
const turnoOrden = (turno: string): number => TURNO_ORDEN[turno] ?? 9;

/** El N° de report como número, para ordenar; `null` en un registro sin folio. */
const folioNumerico = (t: TrabajoExtraordinario): number | null => {
  const folio = normalizarFolio(t.reportNumero);
  return folio == null ? null : Number(folio);
};

/** Desempate de la fecha: turno y luego N° de report (los sin N°, al final). */
const porTurnoYFolio = (a: TrabajoExtraordinario, b: TrabajoExtraordinario): number =>
  turnoOrden(a.turno) - turnoOrden(b.turno) ||
  (folioNumerico(a) ?? Number.MAX_SAFE_INTEGER) - (folioNumerico(b) ?? Number.MAX_SAFE_INTEGER);
/** Desempate del resto de las columnas: por día, y luego turno y N° de report. */
const porFecha = (a: TrabajoExtraordinario, b: TrabajoExtraordinario): number =>
  diaLocal(a.fecha).localeCompare(diaLocal(b.fecha)) || porTurnoYFolio(a, b);

/** Columnas ordenables (el `id` es el de `Table.Column`). Actividades no ordena. */
const COLUMNAS_ORDEN: Record<string, SortColumn<TrabajoExtraordinario>> = {
  // EL número del Report es el folio del papel (26-11), en orden numérico.
  reportNumero: { kind: 'number', value: folioNumerico, tiebreak: porFecha },
  fecha: { kind: 'date', value: (t) => diaLocal(t.fecha) || null, tiebreak: porTurnoYFolio },
  equipo: { kind: 'text', value: (t) => t.equipo?.internalCode, tiebreak: porFecha },
  operador: { kind: 'text', value: (t) => t.operador, tiebreak: porFecha },
  turno: { kind: 'number', value: (t) => turnoOrden(t.turno), tiebreak: porFecha },
  tipo: { kind: 'text', value: (t) => (lugaresDe(t) === '—' ? null : lugaresDe(t)), tiebreak: porFecha },
  registradoPor: { kind: 'text', value: (t) => t.registradoPor, tiebreak: porFecha },
  horas: { kind: 'number', value: (t) => t.totalHoras, tiebreak: porFecha },
};

const OPCIONES_ORDEN: SortOption[] = [
  { id: 'reportNumero', label: 'N°' },
  { id: 'fecha', label: 'Fecha' },
  { id: 'equipo', label: 'Equipo' },
  { id: 'operador', label: 'Operador' },
  { id: 'turno', label: 'Turno' },
  { id: 'tipo', label: 'Tipo' },
  { id: 'registradoPor', label: 'Registrado por' },
  { id: 'horas', label: 'HM' },
];

/** Por defecto: la fecha más reciente primero. */
const ORDEN_INICIAL: TableSort = { column: 'fecha', direction: 'descending' };

/** El chip «NULO» de un report anulado (tabla, tarjetas y detalle). */
function ChipNulo() {
  return (
    <Chip color="danger" size="sm" variant="soft">
      {ETIQUETA_NULO}
    </Chip>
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

/** Popup de detalle de UN trabajo: todo lo que la tabla trunca (horómetros,
 * descripción, observaciones), solo lectura — los trabajos se corrigen desde
 * Terreno, con historial. */
/** Popup de detalle; al pie, «Editar» solo si llega `onEditar` (quien puede
 * corregir) y «Eliminar» solo si llega `onEliminar` (ADMIN). */
function DetalleTrabajoModal({
  trabajo,
  onClose,
  onEditar,
  onEliminar,
}: {
  trabajo: TrabajoExtraordinario | null;
  onClose: () => void;
  onEditar?: () => void;
  onEliminar?: () => void;
}) {
  return (
    <Modal.Backdrop
      isDismissable
      isOpen={trabajo !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Container>
        <Modal.Dialog className={`${RESPONSIVE_SHEET_DIALOG_WIDE_CLASS} sm:w-full`}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading className="font-display text-xl font-semibold tracking-[-0.02em]">
              {`Report ${numeroReport(trabajo?.reportNumero)} · ${trabajo?.equipo?.internalCode ?? '—'}`}
            </Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            {trabajo?.nulo ? (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <ChipNulo />
                  <span className="text-sm text-muted-foreground">
                    Report en papel anulado: queda registrado su N° y no suma horas ni cobro.
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-x-7 sm:grid-cols-2 [&>*:first-child]:border-t-0 sm:[&>*:nth-child(2)]:border-t-0">
                  <Dato label="Fecha" value={formatFecha(trabajo.fecha)} />
                  <Dato label="Equipo" value={trabajo.equipo?.internalCode ?? 'Sin equipo'} />
                  <Dato label="Operador" value={trabajo.operador ?? 'Sin operador'} />
                  <Dato label="Turno" value={turnoLabel(trabajo.turno)} />
                  <Dato label="Faena" value={trabajo.faena} />
                  <Dato label="Registrado por" value={trabajo.registradoPor ?? 'Sin registro'} />
                </div>
                {trabajo.fotoUrl ? (
                  <a
                    className="text-sm font-medium text-(--accent) hover:underline"
                    href={trabajo.fotoUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Ver foto del report anulado
                  </a>
                ) : null}
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold tracking-wider text-(--label-color) uppercase">Motivo</span>
                  <p className="text-sm whitespace-pre-line text-foreground">
                    {trabajo.descripcion?.trim() || <span className="text-muted-foreground">Sin motivo indicado.</span>}
                  </p>
                </div>
              </div>
            ) : trabajo ? (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 gap-x-7 sm:grid-cols-2 [&>*:first-child]:border-t-0 sm:[&>*:nth-child(2)]:border-t-0">
                  <Dato label="Fecha" value={formatFecha(trabajo.fecha)} />
                  <Dato label="Equipo" value={trabajo.equipo?.internalCode ?? '—'} />
                  <Dato label="Operador" value={trabajo.operador ?? '—'} />
                  <Dato label="Turno" value={turnoLabel(trabajo.turno)} />
                  <Dato label="Faena" value={trabajo.faena} />
                  <Dato
                    label="Horómetro"
                    value={`${NUM_CL_1.format(trabajo.horometroInicial)} → ${NUM_CL_1.format(trabajo.horometroFinal)} h`}
                  />
                  <Dato label="Horas máquina" value={`${NUM_CL_1.format(trabajo.totalHoras)} h`} />
                  <Dato label="Registrado por" value={trabajo.registradoPor ?? 'Sin registro'} />
                </div>
                {trabajo.detalleActividades?.length ? (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-bold tracking-wider text-(--label-color) uppercase">
                      Actividades
                    </span>
                    <div className="overflow-hidden rounded-xl border border-separator">
                      {trabajo.detalleActividades.map((f, i) => (
                        <div
                          className="flex items-center justify-between gap-3 border-t border-separator px-3 py-2 first:border-t-0"
                          key={i}
                        >
                          <span className="min-w-0 text-sm text-foreground">
                            {actividadDeFila(f, trabajo.otraActividad)}
                            <span className="text-muted-foreground"> · {lugarDeFila(f)}</span>
                            {f.descripcion ? (
                              <span className="block text-xs text-muted-foreground">{f.descripcion}</span>
                            ) : null}
                          </span>
                          <span className="shrink-0 font-mono text-sm font-semibold">
                            {NUM_CL_1.format(f.horas)} h
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <Dato label="Actividades" value={actividadesDe(trabajo)} />
                )}
                {trabajo.fotoUrl ? (
                  <a
                    className="text-sm font-medium text-(--accent) hover:underline"
                    href={trabajo.fotoUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Ver foto del report
                  </a>
                ) : null}
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold tracking-wider text-(--label-color) uppercase">
                    Descripción y observaciones
                  </span>
                  <p className="text-sm whitespace-pre-line text-foreground">
                    {descripcionYObservaciones(trabajo) || (
                      <span className="text-muted-foreground">Sin descripción ni observaciones.</span>
                    )}
                  </p>
                </div>
              </div>
            ) : null}
          </Modal.Body>
          {onEditar || onEliminar ? (
            <Modal.Footer>
              {onEliminar ? (
                <Button onPress={onEliminar} variant="danger">
                  Eliminar
                </Button>
              ) : null}
              {onEditar ? <Button onPress={onEditar}>Editar</Button> : null}
            </Modal.Footer>
          ) : null}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

const SELECT_FILTRO = 'rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-foreground';

/** Texto del error de un campo (solo después de intentar registrar). El
 * `data-invalido` es el ancla del scroll al primer campo con error. */
function ErrorCampo({ texto }: { texto?: string | null }) {
  if (!texto) return null;
  return (
    <p className="m-0 text-xs font-semibold text-danger" data-invalido>
      {texto}
    </p>
  );
}

/** Nombre corto del campo para el resumen «Falta completar: …». */
function etiquetaCampo(clave: string, mensaje: string): string {
  const fijas: Record<string, string> = {
    equipoId: 'equipo',
    operatorId: 'operador',
    faena: 'faena',
    horometroInicial: 'horómetro inicial',
    horometroFinal: 'horómetro final',
    reportNumero: 'N° de report',
    otraActividad: 'cuál fue la otra actividad',
    detalle: 'al menos una actividad',
    fecha: 'fecha del report',
    foto: 'foto del report',
  };
  if (fijas[clave]) return fijas[clave];
  const fila = /^detalle\.(\d+)\.(\w+)$/.exec(clave);
  if (fila) {
    const n = Number(fila[1]) + 1;
    const campo: Record<string, string> = {
      actividad: 'actividad',
      lugar: 'tipo de la actividad',
      plantas: 'plantas de la actividad',
      horas: 'HM de la actividad',
      descripcion: 'descripción de la actividad',
    };
    return `${campo[fila[2]] ?? 'actividad'} ${n}`;
  }
  return mensaje;
}

/**
 * Alta directa desde el panel, o corrección de uno ya registrado (`trabajo`):
 * el mismo formulario que Terreno (operador del catálogo, horómetros,
 * actividades múltiples), validado con `trabajoExtraFormSchema`. El alta es un
 * POST online con id idempotente del cliente (`useCrearTrabajoExtra`); la
 * corrección va por la cola con solo lo que cambió (`useEditarTrabajoExtra`),
 * igual que en Terreno, y queda en el historial de cambios.
 *
 * La fecha se elige solo en el alta (parte en ahora; se cambia para cargar uno
 * olvidado): la corrección no la toca, igual que en Terreno.
 */
function TrabajoExtraModal({ trabajo, onClose }: { trabajo?: TrabajoExtraordinario; onClose: () => void }) {
  const { data: equipos } = useEquipment();
  const { data: operadores } = useOperators();
  const crear = useCrearTrabajoExtra();
  const { guardar, isGuardando } = useEditarTrabajoExtra();
  // «Report nulo» (papel anulado): se elige al crear; un nulo ya registrado se
  // corrige como nulo (no pasa a normal ni al revés). Pide solo N°, fecha y
  // foto; equipo, operador y motivo quedan opcionales.
  const [nulo, setNulo] = useState(trabajo?.nulo === true);
  const [equipoId, setEquipoId] = useState(trabajo?.equipoId ?? '');
  const [operatorId, setOperatorId] = useState(trabajo?.operatorId ?? '');
  const [turno, setTurno] = useState(trabajo?.turno === 'NOCTURNO' ? 'NOCTURNO' : 'DIURNO');
  const [faena, setFaena] = useState(trabajo?.faena ?? '');
  const [horometroInicial, setHorometroInicial] = useState(trabajo ? String(trabajo.horometroInicial) : '');
  const [horometroFinal, setHorometroFinal] = useState(trabajo ? String(trabajo.horometroFinal) : '');
  // El desglose, una fila por actividad. En la edición de un trabajo LEGACY
  // (anterior al desglose) la tabla parte vacía y, si se deja así, el diff no
  // la toca; agregar filas reemplaza el desglose completo.
  const [intentado, setIntentado] = useState(false);
  const [intentos, setIntentos] = useState(0);
  const cuerpoRef = useRef<HTMLDivElement>(null);
  const [filas, setFilas] = useState<FilaDetalleAdmin[]>(() =>
    trabajo
      ? (trabajo.detalleActividades ?? []).map((f) => ({
          actividad: f.actividad,
          // Una limpieza de silos guardada con otro tipo se corrige acá.
          lugar: f.actividad === ACTIVIDAD_DE_PLANTA ? 'PLANTA' : f.lugar,
          plantas: plantasDeFila(f),
          horas: String(f.horas),
          descripcion: f.descripcion ?? '',
        }))
      : [FILA_VACIA],
  );
  const [otraActividad, setOtraActividad] = useState(trabajo?.otraActividad ?? '');
  const [descripcion, setDescripcion] = useState(trabajo?.descripcion ?? '');
  const [observaciones, setObservaciones] = useState(trabajo?.observaciones ?? '');
  const [reportNumero, setReportNumero] = useState(trabajo?.reportNumero ?? '');
  // La lista ya está en caché (la pantalla la cargó): de ahí, el último folio.
  const { data: registrados = [] } = useTrabajosExtraList();
  const pista = pistaFolio(registrados, reportNumero, trabajo?.id);
  const textoPista = textoPistaFolio(pista);
  // El folio es único: repetido bloquea (lista en caché y, con señal, el servidor).
  const { ocupado: ocupadoEnServidor } = useFolioOcupado(reportNumero, trabajo?.id);
  const folioRepetido = pista.repetido || ocupadoEnServidor === true;
  // Al corregir uno legacy sin folio se puede dejar vacío; si se escribe, va validado.
  const errorFolio = folioRepetido
    ? mensajeFolioRepetido(reportNumero)
    : reportNumero.trim() !== '' && normalizarFolio(reportNumero) == null
      ? 'El N° de report lleva solo números (mayor que 0).'
      : null;
  // Foto del report — obligatoria al CREAR, igual que en Terreno; acá se
  // sube online antes del POST (`useCrearTrabajoExtra`). Al editar se
  // conserva la existente.
  const [foto, setFoto] = useState<File | null>(null);
  // La fecha se elige al crear y, en un nulo, también al corregirlo.
  const fechaOriginal = trabajo ? toDateTimeLocal(new Date(trabajo.fecha)) : null;
  const [fecha, setFecha] = useState(() => fechaOriginal ?? toDateTimeLocal(new Date()));
  const conFecha = !trabajo || nulo;
  const fechaIso = conFecha ? fechaRegistroIso(fecha) : null;
  const fechaValida = !conFecha || fechaIso !== null;

  const cambiarFila = (i: number, cambios: Partial<FilaDetalleAdmin>) => {
    setFilas((previas) => previas.map((f, j) => (j === i ? { ...f, ...cambios } : f)));
  };

  // Los campos son texto y el schema los lee igual (`lib/forms.ts#leerNumero`:
  // punto o coma sueltos son el decimal). `aNumero` es para las cuentas de la
  // vista: vacío o ilegible queda NaN.
  const aNumero = (texto: string) => parseDecimal(texto) ?? Number.NaN;

  const detalleEntrada = filas.map((f) => ({
    actividad: f.actividad,
    lugar: f.lugar,
    plantas: f.plantas,
    horas: f.horas,
    descripcion: f.descripcion.trim() || undefined,
  }));

  const entrada = {
    equipoId,
    operatorId,
    faena,
    turno,
    horometroInicial,
    horometroFinal,
    otraActividad: otraActividad.trim() || undefined,
    descripcion,
    observaciones: observaciones.trim() || undefined,
  };
  // Al CREAR, folio y desglose son obligatorios. Al EDITAR un trabajo legacy
  // (anterior a esos campos) se pueden dejar vacíos: se omiten del parse y el
  // diff de la edición no los toca (`edicionContraBase` ignora `undefined`).
  const entradaNulo = { reportNumero, faena, turno, equipoId, operatorId, descripcion };
  const parsedNulo = nulo
    ? trabajo
      ? reportNuloEdicionSchema.safeParse(entradaNulo)
      : reportNuloFormSchema.safeParse({ ...entradaNulo, nulo: true })
    : null;
  const parsed = parsedNulo
    ? parsedNulo
    : trabajo
      ? trabajoExtraEdicionSchema.safeParse({
          ...entrada,
          ...(reportNumero.trim() ? { reportNumero: reportNumero.trim() } : {}),
          ...(filas.length > 0 ? { detalle: detalleEntrada } : {}),
        })
      : trabajoExtraFormSchema.safeParse({ ...entrada, reportNumero, detalle: detalleEntrada });

  // Aviso del descuadre del desglose, que NO bloquea (decisión del cliente);
  // la regla de PLANTA se avisa por fila y la corta el schema con el botón.
  const totalHorometros = aNumero(horometroFinal) - aNumero(horometroInicial);
  const horasFilas = filas.map((f) => aNumero(f.horas)).filter((h) => Number.isFinite(h) && h > 0);
  const sumaDetalle = horasDelDetalle(horasFilas.map((horas) => ({ horas })));
  const descuadre =
    Number.isFinite(totalHorometros) &&
    totalHorometros >= 0 &&
    filas.length > 0 &&
    horasFilas.length === filas.length &&
    Math.abs(sumaDetalle - totalHorometros) > 0.01 &&
    Math.abs(sumaDetalle - horasCobrables(totalHorometros)) > 0.01;

  const pendiente = trabajo ? isGuardando : crear.isPending;
  // Errores por campo (clave = path del schema). Solo se MUESTRAN tras intentar
  // registrar (`errorDe`): no se molesta mientras se llena. El botón nunca se
  // deshabilita por validación — al pulsar se explica qué falta.
  const errores: Record<string, string> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const clave = issue.path.join('.');
      if (!(clave in errores)) errores[clave] = issue.message;
    }
  }
  if (errorFolio) errores.reportNumero = errorFolio;
  if (!fechaValida) errores.fecha = 'La fecha y hora no son válidas.';
  if (!trabajo && foto == null) errores.foto = 'Sube la foto del report en papel.';
  const claves = Object.keys(errores);
  const errorDe = (clave: string): string | undefined => (intentado ? errores[clave] : undefined);
  const resumen = claves.map((c) => etiquetaCampo(c, errores[c] ?? c));

  useEffect(() => {
    if (intentos === 0) return;
    cuerpoRef.current?.querySelector('[data-invalido]')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [intentos]);

  const registrar = () => {
    if (pendiente) return;
    if (claves.length > 0) {
      setIntentado(true);
      setIntentos((n) => n + 1);
      return;
    }
    if (!parsed.success || folioRepetido) return;
    if (nulo && trabajo) {
      // La fecha viaja solo si se cambió.
      const corregido: ReportNuloEdicion = {
        ...(parsed.data as ReportNuloEdicion),
        ...(fechaIso && fecha !== fechaOriginal ? { fecha: fechaIso } : { fecha: undefined }),
      };
      void guardar(trabajo, corregido).then((ok) => {
        if (ok) onClose();
      });
      return;
    }
    if (nulo) {
      if (!fechaIso || !foto) return;
      crear.mutate(
        { values: { ...(parsed.data as ReportNuloEdicion), nulo: true, fecha: fechaIso }, foto },
        { onSuccess: onClose },
      );
      return;
    }
    if (trabajo) {
      void guardar(trabajo, parsed.data).then((ok) => {
        if (ok) onClose();
      });
      return;
    }
    if (!fechaIso || !foto) return;
    crear.mutate({ values: { ...(parsed.data as TrabajoExtraForm), fecha: fechaIso }, foto }, { onSuccess: onClose });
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
              {trabajo
                ? `Editar Report ${trabajo.nulo ? 'nulo ' : ''}${numeroReport(trabajo.reportNumero)} · ${trabajo.equipo?.internalCode ?? '—'}`
                : 'Nuevo report'}
            </Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <div className="flex flex-col gap-4" ref={cuerpoRef}>
              {trabajo ? null : (
                <Switch
                  isSelected={nulo}
                  onChange={(on) => {
                    setNulo(on);
                    // Faena y turno quedan con su valor por defecto en un nulo.
                    if (on && !faena.trim()) setFaena('Patillo');
                  }}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    <span className="flex flex-col">
                      <span className="text-sm font-medium text-foreground">Report nulo</span>
                      <span className="text-xs text-muted-foreground">
                        El report en papel se anuló (tachado y marcado «NULO»). Se registra igual para que su N° no
                        quede como hueco: pide el N°, la fecha y la foto. No suma horas ni cobro.
                      </span>
                    </span>
                  </Switch.Content>
                </Switch>
              )}
              {trabajo?.nulo ? (
                <div className="flex flex-wrap items-center gap-2">
                  <ChipNulo />
                  <span className="text-sm text-muted-foreground">
                    Se corrigen el N°, la fecha, el motivo y, si se conocen, el equipo y el operador.
                  </span>
                </div>
              ) : null}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                <Select fullWidth isInvalid={errorDe('equipoId') != null} placeholder="Elegir equipo" value={equipoId} onChange={(value) => value && setEquipoId(String(value))}>
                  <Label>{nulo ? 'Equipo (opcional)' : 'Equipo'}</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {(equipos ?? []).filter((e) => e.equipmentClass !== 'LIGHT' || e.id === trabajo?.equipoId).map((equipo) => (
                        <ListBox.Item id={equipo.id} key={equipo.id} textValue={equipo.internalCode}>
                          {equipo.internalCode}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
                <ErrorCampo texto={errorDe('equipoId')} />
                </div>

                <div className="flex flex-col gap-1">
                <Select fullWidth isInvalid={errorDe('operatorId') != null} placeholder="Elegir operador" value={operatorId} onChange={(value) => value && setOperatorId(String(value))}>
                  <Label>{nulo ? 'Operador (opcional)' : 'Operador'}</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {(operadores ?? [])
                        .filter((operador) => operador.isActive)
                        .map((operador) => (
                          <ListBox.Item id={operador.id} key={operador.id} textValue={operador.name}>
                            {operador.name}
                            <ListBox.ItemIndicator />
                          </ListBox.Item>
                        ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
                <ErrorCampo texto={errorDe('operatorId')} />
                </div>

                <Select fullWidth value={turno} onChange={(value) => value && setTurno(String(value))}>
                  <Label>Turno</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {TURNOS.map((opcion) => (
                        <ListBox.Item id={opcion} key={opcion} textValue={turnoLabel(opcion)}>
                          {turnoLabel(opcion)}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              </div>

              {/* «Subir reportes antiguos»: la fecha parte en ahora y se cambia
                  para cargar uno pasado (solo no puede ser futura). */}
              {conFecha ? (
                <div className="flex flex-col gap-1">
                  <TextField fullWidth isInvalid={fechaIso === null} name="fecha" onChange={setFecha} value={fecha}>
                    <Label>{nulo ? 'Fecha y hora del report' : 'Fecha y hora del trabajo'}</Label>
                    <Input max={toDateTimeLocal(new Date())} type="datetime-local" />
                  </TextField>
                  <ErrorCampo texto={errorDe('fecha')} />
                </div>
              ) : null}

              <div className={`grid grid-cols-1 gap-4 ${nulo ? '' : 'sm:grid-cols-3'}`}>
                <div className="flex flex-col gap-1">
                  <TextField fullWidth isInvalid={errorDe('faena') != null} name="faena" onChange={setFaena} value={faena}>
                    <Label>Faena</Label>
                    <Input placeholder="Dónde se hizo el trabajo" />
                  </TextField>
                  <ErrorCampo texto={errorDe('faena')} />
                </div>
                {nulo ? null : (
                  <>
                    <div className="flex flex-col gap-1">
                      <TextField fullWidth isInvalid={errorDe('horometroInicial') != null} name="horometroInicial" onChange={setHorometroInicial} value={horometroInicial}>
                        <Label>Horómetro inicial</Label>
                        <Input inputMode="decimal" placeholder="0" />
                      </TextField>
                      <ErrorCampo texto={errorDe('horometroInicial')} />
                    </div>
                    <div className="flex flex-col gap-1">
                      <TextField fullWidth isInvalid={errorDe('horometroFinal') != null} name="horometroFinal" onChange={setHorometroFinal} value={horometroFinal}>
                        <Label>Horómetro final</Label>
                        <Input inputMode="decimal" placeholder="0" />
                      </TextField>
                      <ErrorCampo texto={errorDe('horometroFinal')} />
                    </div>
                  </>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <TextField
                  fullWidth
                  isInvalid={errorFolio != null || errorDe('reportNumero') != null}
                  name="reportNumero"
                  onChange={setReportNumero}
                  value={reportNumero}
                >
                  <Label>N° de report</Label>
                  <Input inputMode="numeric" placeholder={pista.siguiente ? `Ej: ${pista.siguiente}` : 'Ej: 4509'} />
                </TextField>
                {errorFolio ? (
                  <p className="m-0 text-xs font-semibold text-danger" data-invalido role="alert">
                    {errorFolio}
                  </p>
                ) : errorDe('reportNumero') ? (
                  <ErrorCampo texto={errorDe('reportNumero')} />
                ) : (
                  <p className="m-0 text-xs text-muted-foreground">
                    El número impreso en la boleta del report en papel.{textoPista ? ` ${textoPista}` : ''}
                  </p>
                )}
              </div>

              {/* El desglose: una fila por actividad con su tipo (define cómo
                  se paga; la limpieza de silos es Planta sola), sus horas
                  máquina y su descripción. En un trabajo legacy la tabla parte
                  vacía; agregar filas reemplaza el desglose completo. */}
              {nulo ? (
                <TextField fullWidth name="descripcion" onChange={setDescripcion} value={descripcion}>
                  <Label>Motivo de la anulación (opcional)</Label>
                  <TextArea placeholder="Ej: se tachó por un error al llenarlo" rows={2} />
                </TextField>
              ) : (
                <>
                  <div className="flex flex-col gap-3">
                    <span className="text-sm font-medium text-foreground">Actividades (qué · tipo · HM)</span>
                    <p className="m-0 text-xs text-muted-foreground">
                      Tipo: Planta es la limpieza de silos (se asigna sola); Transporte, el resto de las tareas; Variado,
                      lo circunstancial, como trabajos con otras empresas.
                    </p>
                    {trabajo && filas.length === 0 ? (
                      <p className="m-0 text-sm text-muted-foreground">
                        Este trabajo es anterior al desglose ({actividadesDe(trabajo)}). Si agregás filas, el
                        desglose nuevo lo reemplaza.
                      </p>
                    ) : null}
                    <ErrorCampo texto={errorDe('detalle')} />
                    {filas.map((fila, i) => (
                      <div className="flex flex-col gap-3 rounded-xl border border-separator p-3" key={i}>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_96px]">
                          <div className="flex flex-col gap-1">
                          <Select
                            fullWidth
                            isInvalid={errorDe(`detalle.${i}.actividad`) != null}
                            placeholder="Actividad"
                            value={fila.actividad}
                            onChange={(value) => {
                              if (!value) return;
                              const lugar = tipoAlCambiarActividad(String(value), fila.lugar);
                              cambiarFila(i, {
                                actividad: String(value),
                                lugar,
                                ...(lugar !== 'PLANTA' ? { plantas: [] } : {}),
                              });
                            }}
                          >
                            <Label>Actividad</Label>
                            <Select.Trigger>
                              <Select.Value />
                              <Select.Indicator />
                            </Select.Trigger>
                            <Select.Popover>
                              <ListBox>
                                {ACTIVIDADES.map((a) => (
                                  <ListBox.Item id={a.value} key={a.value} textValue={a.label}>
                                    {a.label}
                                    <ListBox.ItemIndicator />
                                  </ListBox.Item>
                                ))}
                              </ListBox>
                            </Select.Popover>
                          </Select>
                          <ErrorCampo texto={errorDe(`detalle.${i}.actividad`)} />
                          </div>

                          {fila.actividad === ACTIVIDAD_DE_PLANTA ? (
                            // La limpieza de silos es siempre de tipo Planta: no se elige.
                            <TextField fullWidth isReadOnly name={`detalle-tipo-${i}`} value={`${destinoLabel.PLANTA} · automático`}>
                              <Label>Tipo</Label>
                              <Input />
                            </TextField>
                          ) : (
                            <div className="flex flex-col gap-1">
                            <Select
                              fullWidth
                              isInvalid={errorDe(`detalle.${i}.lugar`) != null}
                              placeholder="Tipo"
                              value={fila.lugar}
                              onChange={(value) => value && cambiarFila(i, { lugar: String(value), plantas: [] })}
                            >
                              <Label>Tipo</Label>
                              <Select.Trigger>
                                <Select.Value />
                                <Select.Indicator />
                              </Select.Trigger>
                              <Select.Popover>
                                <ListBox>
                                  {TIPOS_ELEGIBLES.map((d) => (
                                    <ListBox.Item id={d.value} key={d.value} textValue={d.label}>
                                      {d.label}
                                      <ListBox.ItemIndicator />
                                    </ListBox.Item>
                                  ))}
                                </ListBox>
                              </Select.Popover>
                            </Select>
                            <ErrorCampo texto={errorDe(`detalle.${i}.lugar`)} />
                            </div>
                          )}

                          <div className="flex flex-col gap-1">
                            <TextField
                              fullWidth
                              isInvalid={errorDe(`detalle.${i}.horas`) != null}
                              name={`detalle-horas-${i}`}
                              onChange={(valor) => cambiarFila(i, { horas: valor })}
                              value={fila.horas}
                            >
                              <Label>HM</Label>
                              <Input inputMode="decimal" placeholder="0" />
                            </TextField>
                            <ErrorCampo texto={errorDe(`detalle.${i}.horas`)} />
                          </div>
                        </div>

                        {fila.lugar === 'PLANTA' ? (
                          // Una limpieza de silos puede abarcar varias plantas: se marcan todas.
                          <div className="flex flex-col gap-1.5">
                            <span className="text-sm font-medium text-foreground">
                              ¿En qué plantas? <span className="font-normal text-muted-foreground">· Selecciona 1 o más</span>
                            </span>
                            <ToggleButtonGroup
                              aria-label={`Plantas de la actividad ${i + 1}`}
                              className="flex-wrap"
                              selectedKeys={new Set(fila.plantas)}
                              selectionMode="multiple"
                              onSelectionChange={(keys) =>
                                cambiarFila(i, { plantas: [...keys].filter((k): k is string => typeof k === 'string') })
                              }
                            >
                              {opcionesPlantasSilos(fila.plantas).map(({ nombre, detalle }) => (
                                <ToggleButton id={nombre} key={nombre}>
                                  {detalle ? `${nombre} · ${detalle}` : nombre}
                                </ToggleButton>
                              ))}
                            </ToggleButtonGroup>
                            {fila.plantas.length === 0 ? (
                              <p className="m-0 text-xs text-danger-soft-foreground" data-invalido>Elige al menos una planta.</p>
                            ) : (
                              <p className="m-0 text-xs text-muted-foreground">{AYUDA_PLANTAS_SILOS}</p>
                            )}
                          </div>
                        ) : null}

                        <div className="flex flex-col gap-1">
                        <TextField
                          fullWidth
                          isInvalid={errorDe(`detalle.${i}.descripcion`) != null}
                          name={`detalle-descripcion-${i}`}
                          onChange={(valor) => cambiarFila(i, { descripcion: valor })}
                          value={fila.descripcion}
                        >
                          <Label>{trabajo ? 'Descripción de la actividad' : 'Descripción de la actividad (obligatoria)'}</Label>
                          <TextArea
                            maxLength={DESCRIPCION_ACTIVIDAD_MAX}
                            placeholder={
                              fila.actividad === ACTIVIDAD_DE_PLANTA
                                ? 'Ej: silo 2, limpieza de fondo y paredes'
                                : 'Qué se hizo en esta actividad y dónde'
                            }
                            rows={2}
                          />
                        </TextField>
                        <ErrorCampo texto={errorDe(`detalle.${i}.descripcion`)} />
                        </div>

                        {filas.length > 1 || trabajo ? (
                          <div className="flex justify-end">
                            <Button onPress={() => setFilas((previas) => previas.filter((_, j) => j !== i))} size="sm" variant="tertiary">
                              Quitar actividad
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                    <div>
                      <Button onPress={() => setFilas((previas) => [...previas, FILA_VACIA])} size="sm" variant="secondary">
                        Agregar actividad
                      </Button>
                    </div>
                    {descuadre ? (
                      <p className="m-0 text-sm text-warning-soft-foreground" role="status">
                        Las actividades suman {NUM_CL_1.format(sumaDetalle)} h, pero por horómetros el trabajo da{' '}
                        {NUM_CL_1.format(horasCobrables(totalHorometros))} h a cobrar. Se puede guardar igual — revisá
                        el desglose por si un dato quedó mal.
                      </p>
                    ) : null}
                    {filas.some((f) => f.actividad === 'OTRO') ? (
                      <div className="flex flex-col gap-1">
                        <TextField fullWidth isInvalid={errorDe('otraActividad') != null} name="otraActividad" onChange={setOtraActividad} value={otraActividad}>
                          <Label>Cuál fue la otra actividad</Label>
                          <Input placeholder="Describí la actividad" />
                        </TextField>
                        <ErrorCampo texto={errorDe('otraActividad')} />
                      </div>
                    ) : null}
                  </div>

                  {/* Un solo campo (15/11/2026); las observaciones aparte solo
                      aparecen en un report anterior que ya las tenga. */}
                  <TextField fullWidth name="descripcion" onChange={setDescripcion} value={descripcion}>
                    <Label>Descripción general y/u observaciones (opcional)</Label>
                    <TextArea placeholder="Resumen del trabajo, novedades, detenciones…" rows={3} />
                  </TextField>

                  {trabajo?.observaciones ? (
                    <TextField fullWidth name="observaciones" onChange={setObservaciones} value={observaciones}>
                      <Label>Observaciones</Label>
                      <TextArea placeholder=" " rows={2} />
                    </TextField>
                  ) : null}
                </>
              )}

              {/* Foto del report en papel — obligatoria al crear: el trabajo
                  se cobra contra el report (y un nulo se respalda con el papel
                  anulado). Al corregir se conserva la existente. */}
              {trabajo ? null : (
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-foreground">
                    {nulo ? 'Foto del report anulado (obligatoria)' : 'Foto del report (obligatoria)'}
                  </span>
                  <input
                    accept="image/*"
                    aria-label="Foto del report"
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-default file:px-3 file:py-1 file:text-sm"
                    onChange={(event) => setFoto(event.target.files?.[0] ?? null)}
                    type="file"
                  />
                  {errorDe('foto') ? (
                    <ErrorCampo texto={errorDe('foto')} />
                  ) : foto ? (
                    <span className="text-xs text-muted-foreground">{foto.name}</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Encuadrá el report completo, con el folio legible.
                    </span>
                  )}
                </div>
              )}
            </div>
          </Modal.Body>
          <Modal.Footer className="flex-wrap">
            {intentado && resumen.length > 0 ? (
              <p className="m-0 w-full basis-full text-sm font-semibold text-danger" role="alert">
                Falta completar: {resumen.join(', ')}.
              </p>
            ) : null}
            <Button onPress={onClose} variant="tertiary">
              Cancelar
            </Button>
            <Button
              isPending={pendiente}
              onPress={registrar}
            >
              {({ isPending }) =>
                isPending ? (
                  <Spinner color="current" size="sm" />
                ) : trabajo ? (
                  'Guardar cambios'
                ) : nulo ? (
                  'Registrar report nulo'
                ) : (
                  'Registrar trabajo'
                )
              }
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * Vista de trabajos extraordinarios del ADMINISTRADOR (`/trabajos-extra`,
 * ruta solo ADMIN): todos los registros de Terreno con filtros por equipo,
 * turno y rango de fechas, el total de horas máquina de lo filtrado y el
 * detalle de cada trabajo en popup. Es el destino de «Ver todo» de la KPI
 * card «HM Trabajos extraordinarios» del dashboard. Quien puede corregir
 * (`trabajoExtra.edit`: ADMIN, SECRETARIA) tiene «Editar» en el detalle; el
 * cambio queda en el mismo historial que las correcciones de Terreno. El
 * ADMIN además tiene «Eliminar» (DELETE definitivo, con confirmación —
 * mismo patrón que los hallazgos).
 */
export function TrabajosExtraAdminView() {
  const { data, isPending, isError, error } = useTrabajosExtraList();
  // Deep-link del dashboard (popup Reports): la URL siembra el estado INICIAL
  // de los filtros; después mandan los controles de la vista.
  const [searchParams] = useSearchParams();
  const [equipoFiltro, setEquipoFiltro] = useState(() => searchParams.get('equipo') ?? 'TODOS');
  const [turnoFiltro, setTurnoFiltro] = useState('TODOS');
  const [orden, setOrden] = useState<TableSort>(ORDEN_INICIAL);
  const [desde, setDesde] = useState(() => searchParams.get('desde') ?? '');
  const [hasta, setHasta] = useState(() => searchParams.get('hasta') ?? '');
  const [detalle, setDetalle] = useState<TrabajoExtraordinario | null>(null);
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<TrabajoExtraordinario | null>(null);
  const [eliminando, setEliminando] = useState<TrabajoExtraordinario | null>(null);
  const permisos = usePermissions();
  const puedeEditar = permisos.can('trabajoExtra.edit');
  const puedeEliminar = canDeleteTrabajoExtra(permisos.role);
  const eliminar = useEliminarTrabajoExtra();
  // «Exportar Excel» pide el rango de fechas en un diálogo propio (pedido del
  // cliente): el rango es obligatorio y se elige en UN solo calendario de
  // rango — mismo selector que el período de Movimientos de inventario.
  const [exportando, setExportando] = useState(false);
  const [exportRange, setExportRange] = useState<{ start: DateValue; end: DateValue } | null>(null);
  // `DateValue.toString()` es `YYYY-MM-DD`: comparable contra `diaLocal`.
  const exportDesde = exportRange?.start.toString() ?? '';
  const exportHasta = exportRange?.end.toString() ?? '';

  const trabajos = useMemo(
    () => [...(data ?? [])].sort((a, b) => b.fecha.localeCompare(a.fecha)),
    [data],
  );

  // Opciones del filtro de equipo: solo los que tienen trabajos registrados.
  const equipos = useMemo(() => {
    const porId = new Map<string, string>();
    for (const t of trabajos) if (t.equipoId) porId.set(t.equipoId, t.equipo?.internalCode ?? t.equipoId);
    return [...porId.entries()].map(([id, codigo]) => ({ id, codigo })).sort((a, b) => a.codigo.localeCompare(b.codigo));
  }, [trabajos]);

  // Un `?equipo=` que no está en el listado (deep-link viejo o equipo sin trabajos) cae a TODOS.
  const equipoEfectivo =
    equipoFiltro === 'TODOS' || equipos.some((e) => e.id === equipoFiltro) ? equipoFiltro : 'TODOS';

  // La tabla solo en escritorio: en tablet y celular, tarjetas que caben en el ancho.
  const esEscritorio = useMediaQuery(DESKTOP_QUERY);

  // El orden se aplica DESPUÉS de filtrar.
  const lista = useMemo(
    () =>
      sortRows(
        trabajos.filter((t) => {
        if (equipoEfectivo !== 'TODOS' && t.equipoId !== equipoEfectivo) return false;
        if (turnoFiltro !== 'TODOS' && t.turno !== turnoFiltro) return false;
        const dia = diaLocal(t.fecha);
        if (desde && dia < desde) return false;
        if (hasta && dia > hasta) return false;
        return true;
        }),
        orden,
        COLUMNAS_ORDEN,
      ),
    [trabajos, equipoEfectivo, turnoFiltro, desde, hasta, orden],
  );

  // Separados por mes (clicable); con Desde/Hasta activo, todo desplegado.
  const { sections, toggle: toggleMes } = useMonthGroups(lista, mesDe, {
    ascending: isAscendingDateSort(orden, 'fecha'),
    forceOpen: Boolean(desde || hasta),
  });
  const horasDelMes = (filas: TrabajoExtraordinario[]) =>
    `${NUM_CL_1.format(filas.reduce((acc, t) => acc + (t.nulo ? 0 : t.totalHoras), 0))} h`;

  // Un report NULO no suma horas (guarda 0) ni cuenta como trabajo.
  const totalHoras = lista.reduce((acc, t) => acc + (t.nulo ? 0 : t.totalHoras), 0);
  const nulosFiltrados = lista.filter((t) => t.nulo).length;
  const trabajosFiltrados = lista.length - nulosFiltrados;

  /** Los trabajos del rango elegido en el diálogo de exportación — TODOS los
   * equipos y turnos: el Excel es la planilla del período, no hereda en
   * silencio los filtros de la tabla. */
  const enRangoExport = useMemo(() => {
    if (!exportDesde || !exportHasta) return [];
    return trabajos.filter((t) => {
      const dia = diaLocal(t.fecha);
      return dia >= exportDesde && dia <= exportHasta;
    });
  }, [trabajos, exportDesde, exportHasta]);

  /**
   * Exporta el rango elegido: el armado del archivo (columnas de la planilla
   * del cliente + su formato) vive en `lib/report-excel.ts`, probado
   * releyendo el archivo generado.
   */
  const exportarExcel = async () => {
    const blob = await construirExcelReport(enRangoExport, exportDesde, exportHasta);
    const nombre = `Report_${exportDesde}_a_${exportHasta}.xlsx`;
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre;
    enlace.click();
    URL.revokeObjectURL(url);
    setExportando(false);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium tracking-[0.14em] text-(--eyebrow-color) uppercase">
            SMI · Report
          </span>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.03em] text-foreground">
            Report
          </h1>
          <p className="text-sm text-muted-foreground">
            Todos los trabajos extra registrados en terreno. Abre uno para ver su detalle completo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip color="accent" data-testid="total-filtrado" size="md" variant="soft">
            {NUM_CL_1.format(totalHoras)} h en {NUM_CL.format(trabajosFiltrados)}{' '}
            {trabajosFiltrados === 1 ? 'trabajo' : 'trabajos'}
            {nulosFiltrados > 0 ? ` · ${NUM_CL.format(nulosFiltrados)} ${nulosFiltrados === 1 ? 'nulo' : 'nulos'}` : ''}
          </Chip>
          <Button isDisabled={trabajos.length === 0} onPress={() => setExportando(true)} variant="secondary">
            Exportar Excel
          </Button>
          <Button onPress={() => setCreando(true)}>Nuevo report</Button>
        </div>
      </div>

      <Card>
        <Card.Header>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <Card.Title>Listado</Card.Title>
              <Card.Description>Ordenado por fecha, del más reciente al más antiguo; toca el título de una columna para cambiar el orden. El total de arriba sigue al filtro.</Card.Description>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                Equipo
                <select
                  className={SELECT_FILTRO}
                  onChange={(event) => setEquipoFiltro(event.target.value)}
                  value={equipoEfectivo}
                >
                  <option value="TODOS">Todos</option>
                  {equipos.map((equipo) => (
                    <option key={equipo.id} value={equipo.id}>
                      {equipo.codigo}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                Turno
                <select
                  className={SELECT_FILTRO}
                  onChange={(event) => setTurnoFiltro(event.target.value)}
                  value={turnoFiltro}
                >
                  <option value="TODOS">Todos</option>
                  {TURNOS.map((turno) => (
                    <option key={turno} value={turno}>
                      {turnoLabel(turno)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                Desde
                <input
                  className={SELECT_FILTRO}
                  max={hasta || undefined}
                  onChange={(event) => setDesde(event.target.value)}
                  type="date"
                  value={desde}
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                Hasta
                <input
                  className={SELECT_FILTRO}
                  min={desde || undefined}
                  onChange={(event) => setHasta(event.target.value)}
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
              {error instanceof Error ? error.message : 'No se pudo cargar los trabajos extraordinarios.'}
            </p>
          ) : null}

          {!isPending && !isError && lista.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              {trabajos.length === 0
                ? 'No hay trabajos extraordinarios registrados.'
                : 'Ningún trabajo calza con el filtro.'}
            </p>
          ) : null}

          {!isPending && !isError && lista.length > 0 && !esEscritorio ? (
            <>
            <SortControl onChange={setOrden} options={OPCIONES_ORDEN} sort={orden} />
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {sections.flatMap(({ group, isOpen }) => [
                <li className="rounded-xl border border-separator bg-surface-secondary" key={`mes-${group.key}`}>
                  <MonthToggle
                    count={group.rows.length}
                    isOpen={isOpen}
                    label={group.label}
                    onToggle={() => toggleMes(group.key)}
                    summary={horasDelMes(group.rows)}
                  />
                </li>,
                ...(isOpen ? group.rows : []).map((t) => (
                <li key={t.id}>
                  <button
                    data-testid={`trabajo-fila-${t.id}`}
                    className="flex w-full cursor-pointer flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-left hover:bg-default"
                    type="button"
                    onClick={() => setDetalle(t)}
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <span className="text-[15px] font-semibold text-foreground">
                        <span className="font-mono">{numeroReport(t.reportNumero)}</span> · {formatFecha(t.fecha)} ·{' '}
                        <span className="font-mono">{t.equipo?.internalCode ?? '—'}</span>
                        {t.nulo ? (
                          <span className="ms-2 align-middle">
                            <ChipNulo />
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 font-mono text-[15px] font-semibold text-foreground">
                        {NUM_CL_1.format(t.totalHoras)} h
                      </span>
                    </div>
                    <p className="m-0 text-sm text-foreground">{actividadesDe(t)}</p>
                    <dl className="m-0 grid w-full grid-cols-2 gap-2 rounded-xl bg-surface-secondary px-3 py-2.5 text-sm">
                        <div className="flex flex-col">
                          <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Operador
                          </dt>
                          <dd className="m-0 text-foreground">{t.operador ?? '—'}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Turno
                          </dt>
                          <dd className="m-0 text-foreground">{turnoLabel(t.turno)}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Faena
                          </dt>
                          <dd className="m-0 text-foreground">{t.faena}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Registrado por
                          </dt>
                          <dd className="m-0 text-foreground">{t.registradoPor ?? 'Sin registro'}</dd>
                        </div>
                    </dl>
                  </button>
                </li>
              )),
              ])}
            </ul>
            </>
          ) : null}

          {!isPending && !isError && lista.length > 0 && esEscritorio ? (
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content
                  aria-label="Report"
                  className="min-w-full"
                  onSortChange={(d) => setOrden({ column: d.column, direction: d.direction })}
                  sortDescriptor={orden}
                >
                  <Table.Header>
                    <Table.Column allowsSorting id="reportNumero" isRowHeader>{sortableHeader('N°')}</Table.Column>
                    <Table.Column allowsSorting id="fecha">{sortableHeader('Fecha')}</Table.Column>
                    <Table.Column allowsSorting id="equipo">{sortableHeader('Equipo')}</Table.Column>
                    <Table.Column allowsSorting id="operador">{sortableHeader('Operador')}</Table.Column>
                    <Table.Column allowsSorting id="turno">{sortableHeader('Turno')}</Table.Column>
                    <Table.Column allowsSorting id="tipo">{sortableHeader('Tipo')}</Table.Column>
                    <Table.Column allowsSorting id="registradoPor">{sortableHeader('Registrado por')}</Table.Column>
                    <Table.Column className="w-full">Actividades</Table.Column>
                    <Table.Column allowsSorting className="text-right" id="horas">{sortableHeader('HM')}</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {sections.flatMap(({ group, isOpen }) => [
                      <MonthHeaderRow
                        colSpan={9}
                        count={group.rows.length}
                        isOpen={isOpen}
                        key={`mes-${group.key}`}
                        label={group.label}
                        onToggle={() => toggleMes(group.key)}
                        summary={horasDelMes(group.rows)}
                      />,
                      ...(isOpen ? group.rows : []).map((t) => (
                      <Table.Row
                        className="cursor-pointer"
                        data-testid={`trabajo-fila-${t.id}`}
                        key={t.id}
                        onAction={() => setDetalle(t)}
                      >
                        {/* `whitespace-nowrap` en todas las columnas cortas: sin él, la
                           columna ancha (Actividades, `w-full`) las aprieta y la fecha
                           se parte en 5 líneas. */}
                        <Table.Cell className="font-mono text-sm font-semibold whitespace-nowrap">
                          {numeroReport(t.reportNumero)}
                          {t.nulo ? (
                            <span className="ms-2 align-middle font-sans">
                              <ChipNulo />
                            </span>
                          ) : null}
                        </Table.Cell>
                        <Table.Cell className="text-sm whitespace-nowrap text-muted-foreground">
                          {formatFecha(t.fecha)}
                        </Table.Cell>
                        <Table.Cell className="font-mono text-sm whitespace-nowrap">
                          {t.equipo?.internalCode ?? '—'}
                        </Table.Cell>
                        <Table.Cell className="text-sm whitespace-nowrap">{t.operador ?? '—'}</Table.Cell>
                        <Table.Cell className="text-sm whitespace-nowrap">{turnoLabel(t.turno)}</Table.Cell>
                        <Table.Cell className="text-sm whitespace-nowrap">{lugaresDe(t)}</Table.Cell>
                        <Table.Cell className="text-sm whitespace-nowrap">{t.registradoPor ?? 'Sin registro'}</Table.Cell>
                        <Table.Cell className="max-w-0 truncate text-sm">{actividadesDe(t)}</Table.Cell>
                        <Table.Cell className="text-right font-mono text-sm font-semibold whitespace-nowrap">
                          {NUM_CL_1.format(t.totalHoras)} h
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

      <DetalleTrabajoModal
        trabajo={detalle}
        onClose={() => setDetalle(null)}
        onEditar={
          puedeEditar
            ? () => {
                setEditando(detalle);
                setDetalle(null);
              }
            : undefined
        }
        onEliminar={
          puedeEliminar
            ? () => {
                setEliminando(detalle);
                setDetalle(null);
              }
            : undefined
        }
      />
      {/* Diálogo de exportación: elegir de qué fecha hasta qué fecha es
          OBLIGATORIO (pedido del cliente) — el Excel es la planilla del
          período, con todos los trabajos del rango sin importar los filtros
          de la tabla. Se monta solo al abrir: un backdrop montado cerrado
          deja `aria-hidden` sobre la vista y rompe los otros modales. */}
      {exportando && (
      <Modal.Backdrop
        isDismissable
        isOpen={exportando}
        onOpenChange={(open) => {
          if (!open) setExportando(false);
        }}
      >
        <Modal.Container>
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading className="font-display text-xl font-semibold tracking-[-0.02em]">
                Exportar a Excel
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <div className="flex flex-col gap-4">
                <p className="text-sm text-muted-foreground">
                  Elegí de qué fecha hasta qué fecha exportar. Salen todos los trabajos del rango, sin
                  importar los filtros de la tabla.
                </p>
                {/* UN solo calendario de rango, calcado del filtro «Período» de
                    Movimientos de inventario: el rango es una decisión, no dos
                    campos sueltos que hay que cuadrar a mano. */}
                <DateRangePicker aria-label="Período a exportar" onChange={setExportRange} value={exportRange}>
                  <Label>Período</Label>
                  {/* El `Group` de react-aria es el ancla del popover: sin él el
                      calendario se dibuja en la esquina de la pantalla. */}
                  <Group className="flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-3">
                    <DateField.Input slot="start">
                      {(segment) => <DateField.Segment segment={segment} />}
                    </DateField.Input>
                    <DateRangePicker.RangeSeparator>→</DateRangePicker.RangeSeparator>
                    <DateField.Input slot="end">
                      {(segment) => <DateField.Segment segment={segment} />}
                    </DateField.Input>
                    <DateRangePicker.Trigger className="ml-auto">
                      <DateRangePicker.TriggerIndicator />
                    </DateRangePicker.Trigger>
                  </Group>
                  <DateRangePicker.Popover>
                    <RangeCalendar>
                      <RangeCalendar.Header>
                        <RangeCalendar.NavButton slot="previous" />
                        <RangeCalendar.Heading />
                        <RangeCalendar.NavButton slot="next" />
                      </RangeCalendar.Header>
                      <RangeCalendar.Grid>
                        <RangeCalendar.GridHeader>
                          {(day) => <RangeCalendar.HeaderCell>{day}</RangeCalendar.HeaderCell>}
                        </RangeCalendar.GridHeader>
                        <RangeCalendar.GridBody>
                          {(date) => <RangeCalendar.Cell date={date} />}
                        </RangeCalendar.GridBody>
                      </RangeCalendar.Grid>
                    </RangeCalendar>
                  </DateRangePicker.Popover>
                </DateRangePicker>
                <p className="text-sm text-muted-foreground" data-testid="export-conteo">
                  {!exportRange
                    ? 'Elegí el período para exportar.'
                    : enRangoExport.length === 0
                      ? 'No hay trabajos en ese período.'
                      : `Se van a exportar ${NUM_CL.format(enRangoExport.length)} ${
                          enRangoExport.length === 1 ? 'trabajo' : 'trabajos'
                        }.`}
                </p>
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button onPress={() => setExportando(false)} variant="tertiary">
                Cancelar
              </Button>
              <Button isDisabled={enRangoExport.length === 0} onPress={() => void exportarExcel()}>
                Exportar
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
      )}

      {editando ? <TrabajoExtraModal trabajo={editando} onClose={() => setEditando(null)} /> : null}

      {creando ? <TrabajoExtraModal onClose={() => setCreando(false)} /> : null}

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
                  <AlertDialog.Heading>¿Eliminar report?</AlertDialog.Heading>
                </AlertDialog.Header>
                <AlertDialog.Body>
                  <p>
                    El Report {eliminando ? numeroReport(eliminando.reportNumero) : ''} de{' '}
                    {eliminando?.equipo?.internalCode ?? 'este equipo'} se eliminará definitivamente, junto a su
                    foto. Esta acción no se puede deshacer.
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
