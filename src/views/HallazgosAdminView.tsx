import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertDialog,
  Button,
  Card,
  Input,
  Label,
  ListBox,
  Modal,
  Select,
  Spinner,
  Table,
  TextArea,
  TextField,
} from '@heroui/react';
import { Chip } from '../components/ui/Chip';
import { SortControl } from '../components/ui/SortControl';
import { MonthHeaderRow, MonthToggle } from '../components/ui/MonthHeader';
import { sortableHeader } from '../components/ui/SortableHeader';

import { useEquipment } from '../hooks/useEquipment';
import { OpcionesEquipoPorClase } from '../components/flota/OpcionesEquipoPorClase';
import { DESKTOP_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { useMonthGroups } from '../hooks/useMonthGroups';
import { usePermissions } from '../hooks/usePermissions';
import { fechaRegistroIso, toDateTimeLocal } from '../lib/format';
import { canDeleteHallazgo } from '../lib/permissions';
import { isAscendingDateSort, monthKeyOfDay } from '../lib/month-groups';
import { describeSort, type SortMeta } from '../lib/sort-description';
import { sortRows, toTimestamp, type SortColumn, type TableSort } from '../lib/table-sort';
import { useActualizarHallazgo, useCrearHallazgo, useEliminarHallazgo, useHallazgosList } from '../hooks/useHallazgos';
import {
  criticidadChipColor,
  hallazgoEstadoChipColor,
  hallazgoEstadoLabel,
} from '../config/dashboard-colors';
import { RESPONSIVE_SHEET_DIALOG_WIDE_CLASS } from '../components/flota/modal-styles';
import { HALLAZGO_FAENAS, PRIORIDADES, dondeHallazgo, esHallazgoDeZona } from '../types/hallazgos';
import type { EditHallazgoBody, Hallazgo, HallazgoTipo } from '../types/hallazgos';

/** De qué es el hallazgo: de un equipo (va al taller) o de una zona de la faena. */
const TIPOS: { valor: HallazgoTipo; label: string }[] = [
  { valor: 'EQUIPO', label: 'Equipo' },
  { valor: 'ZONA', label: 'Zona de la faena' },
];
import type { Criticidad, HallazgoEstado } from '../types/dashboard';

const ESTADOS = ['ABIERTO', 'EN_PROCESO', 'CERRADO'] as const;

/** Filtro por defecto del listado: lo que sigue pendiente (abiertos y en
 * proceso). Los cerrados se ven eligiendo «Cerrado» (o «Todos»). */
const PENDIENTES = 'PENDIENTES';
const ESTADOS_PENDIENTES: readonly string[] = ['ABIERTO', 'EN_PROCESO'];

const PRIORIDAD_LABEL: Record<string, string> = {
  BAJA: 'Baja',
  MEDIA: 'Media',
  ALTA: 'Alta',
  CRITICA: 'Crítica',
};

/** Gravedad de la prioridad (0 = la más leve) y avance del estado en su flujo. */
const PRIORIDAD_ORDEN: Record<string, number> = { BAJA: 0, MEDIA: 1, ALTA: 2, CRITICA: 3 };
const ESTADO_ORDEN: Record<string, number> = { ABIERTO: 0, EN_PROCESO: 1, CERRADO: 2 };

/** Desempate: el hallazgo más antiguo primero (en ascendente). */
const porFecha = (a: Hallazgo, b: Hallazgo): number => (toTimestamp(a.fecha) ?? 0) - (toTimestamp(b.fecha) ?? 0);

/** Columnas ordenables (el `id` es el de `Table.Column`). */
const COLUMNAS_ORDEN: Record<string, SortColumn<Hallazgo>> = {
  fecha: { kind: 'date', value: (h) => h.fecha },
  donde: { kind: 'text', value: (h) => dondeHallazgo(h), tiebreak: porFecha },
  descripcion: { kind: 'text', value: (h) => h.descripcion, tiebreak: porFecha },
  prioridad: { kind: 'number', value: (h) => PRIORIDAD_ORDEN[h.prioridad] ?? null, tiebreak: porFecha },
  estado: { kind: 'number', value: (h) => ESTADO_ORDEN[h.estado] ?? null, tiebreak: porFecha },
  registradoPor: { kind: 'text', value: (h) => h.registradoPor, tiebreak: porFecha },
  foto: { kind: 'number', value: (h) => (h.fotoUrl ? 1 : 0), tiebreak: porFecha },
};

const OPCIONES_ORDEN: SortMeta[] = [
  { id: 'fecha', label: 'Fecha', reading: 'date' },
  { id: 'donde', label: 'Equipo o zona', reading: 'text' },
  { id: 'descripcion', label: 'Descripción', reading: 'text' },
  { id: 'prioridad', label: 'Prioridad', reading: ['de la más leve a la crítica', 'de la crítica a la más leve'] },
  { id: 'estado', label: 'Estado', reading: ['abierto, en proceso y cerrado', 'cerrado, en proceso y abierto'] },
  { id: 'registradoPor', label: 'Registrado por', reading: 'text' },
  { id: 'foto', label: 'Foto', reading: ['sin foto primero', 'con foto primero'] },
];

/** Por defecto: el hallazgo más reciente primero. */
const ORDEN_INICIAL: TableSort = { column: 'fecha', direction: 'descending' };

/** Día local (YYYY-MM-DD) del timestamp: el mes es el que ve el usuario en la fila. */
function diaLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const mesDe = (h: Hallazgo): string => monthKeyOfDay(diaLocal(h.fecha));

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

/** Solo el día, para la fila «Fecha» del detalle (la hora va en su propia fila). */
function formatSoloFecha(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CL', { day: '2-digit', month: 'long', year: 'numeric' }).format(date);
}

function formatHora(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CL', { hour: '2-digit', minute: '2-digit' }).format(date);
}

/** Fila etiqueta/valor del detalle — mismo patrón que el popup de trabajos extra. */
function Dato({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3.5 border-t border-separator py-2.5">
      <span className="shrink-0 text-[11px] font-bold tracking-wider text-(--label-color) uppercase">{label}</span>
      <span className="text-right text-sm text-foreground">{value}</span>
    </div>
  );
}

/** Chips de prioridad/estado — mismos mapeos del dashboard; el dominio de
 * Terreno tipa estos campos como `string`, se castean acá igual que en
 * `config/dashboard-aggregations.ts`. */
function ChipsHallazgo({ hallazgo }: { hallazgo: Hallazgo }) {
  return (
    <>
      <Chip color={criticidadChipColor(hallazgo.prioridad as Criticidad)} size="sm" variant="soft">
        {PRIORIDAD_LABEL[hallazgo.prioridad] ?? hallazgo.prioridad}
      </Chip>
      <Chip color={hallazgoEstadoChipColor(hallazgo.estado as HallazgoEstado)} size="sm" variant="secondary">
        {hallazgoEstadoLabel(hallazgo.estado as HallazgoEstado)}
      </Chip>
    </>
  );
}

/** Popup de detalle: la info completa del hallazgo (foto incluida) con las
 * acciones al pie — editar, y eliminar solo si llega `onEliminar` (ADMIN). */
function DetalleHallazgoModal({
  hallazgo,
  onClose,
  onEditar,
  onEliminar,
}: {
  hallazgo: Hallazgo | null;
  onClose: () => void;
  onEditar: () => void;
  onEliminar?: () => void;
}) {
  return (
    <Modal.Backdrop
      isDismissable
      isOpen={hallazgo !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Container>
        <Modal.Dialog className={`${RESPONSIVE_SHEET_DIALOG_WIDE_CLASS} sm:w-full`}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading className="font-display text-xl font-semibold tracking-[-0.02em]">
              {`Hallazgo · ${hallazgo ? dondeHallazgo(hallazgo) : '—'}`}
            </Modal.Heading>
            {hallazgo ? (
              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                <ChipsHallazgo hallazgo={hallazgo} />
              </div>
            ) : null}
          </Modal.Header>
          <Modal.Body>
            {hallazgo ? (
              <div className="flex flex-col gap-4">
                {/* Mismo patrón de filas de dato que el detalle de trabajos extra:
                   fecha y hora separadas (lo que se lee primero al revisar un
                   reporte) y quién lo registró, para pedir contexto directo. */}
                <div className="grid grid-cols-1 gap-x-7 sm:grid-cols-2 [&>*:first-child]:border-t-0 sm:[&>*:nth-child(2)]:border-t-0">
                  <Dato label="Fecha" value={formatSoloFecha(hallazgo.fecha)} />
                  <Dato label="Hora" value={formatHora(hallazgo.fecha)} />
                  {esHallazgoDeZona(hallazgo) ? (
                    <Dato label="Zona" value={dondeHallazgo(hallazgo)} />
                  ) : (
                    <Dato label="Equipo" value={hallazgo.equipo?.internalCode ?? '—'} />
                  )}
                  <Dato label="Registrado por" value={hallazgo.registradoPor ?? 'Sin registro'} />
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold tracking-wider text-(--label-color) uppercase">
                    Descripción
                  </span>
                  <p className="text-sm text-foreground">{hallazgo.descripcion}</p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-bold tracking-wider text-(--label-color) uppercase">Foto</span>
                  {hallazgo.fotoUrl ? (
                    <a
                      className="group relative block overflow-hidden rounded-2xl border border-border"
                      href={hallazgo.fotoUrl}
                      rel="noreferrer"
                      target="_blank"
                    >
                      <img
                        alt={`Foto del hallazgo de ${dondeHallazgo(hallazgo)}`}
                        className="max-h-80 w-full bg-surface-secondary object-contain"
                        src={hallazgo.fotoUrl}
                      />
                      <span className="absolute right-2 bottom-2 rounded-lg bg-black/60 px-2 py-1 text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                        Abrir en tamaño completo
                      </span>
                    </a>
                  ) : (
                    <p className="text-xs text-muted-foreground">Sin foto adjunta.</p>
                  )}
                </div>
              </div>
            ) : null}
          </Modal.Body>
          <Modal.Footer>
            {onEliminar ? (
              <Button onPress={onEliminar} variant="danger">
                Eliminar
              </Button>
            ) : null}
            <Button onPress={onEditar}>Editar</Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * Alta directa desde el panel: de un equipo o de una zona de la faena (faena
 * y lugar), prioridad, descripción y fecha — la foto no va acá (se adjunta
 * desde Terreno, donde se saca). Uno de zona no va al taller. La fecha parte en
 * ahora y se cambia para cargar un hallazgo que se olvidó. El POST es online,
 * con id idempotente del cliente (`useCrearHallazgo`); el hallazgo nace
 * ABIERTO y dispara el mismo aviso al taller que uno reportado en terreno.
 */
function CrearHallazgoModal({ onClose }: { onClose: () => void }) {
  const { data: equipos } = useEquipment();
  const crear = useCrearHallazgo();
  const [tipo, setTipo] = useState<HallazgoTipo>('EQUIPO');
  const [equipoId, setEquipoId] = useState('');
  const [faena, setFaena] = useState('');
  const [lugar, setLugar] = useState('');
  const [prioridad, setPrioridad] = useState<string>('MEDIA');
  const [descripcion, setDescripcion] = useState('');
  const [fecha, setFecha] = useState(() => toDateTimeLocal(new Date()));
  const fechaIso = fechaRegistroIso(fecha);

  const dondeValido = tipo === 'ZONA' ? faena !== '' && lugar.trim() !== '' : equipoId.length > 0;
  const valido = dondeValido && descripcion.trim().length >= 3 && fechaIso !== null;

  const registrar = () => {
    if (!fechaIso) return;
    crear.mutate(
      {
        tipo,
        ...(tipo === 'ZONA'
          ? { faena: faena as (typeof HALLAZGO_FAENAS)[number], lugar: lugar.trim() }
          : { equipoId }),
        descripcion: descripcion.trim(),
        prioridad: prioridad as (typeof PRIORIDADES)[number],
        fecha: fechaIso,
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
              Nuevo hallazgo
            </Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-foreground">¿De qué es el hallazgo?</span>
                <div className="flex flex-wrap gap-2" role="group" aria-label="¿De qué es el hallazgo?">
                  {TIPOS.map((opcion) => (
                    <Button
                      aria-pressed={tipo === opcion.valor}
                      key={opcion.valor}
                      onPress={() => setTipo(opcion.valor)}
                      size="sm"
                      variant={tipo === opcion.valor ? 'primary' : 'tertiary'}
                    >
                      {opcion.label}
                    </Button>
                  ))}
                </div>
              </div>

              {tipo === 'ZONA' ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[200px_1fr]">
                  <Select fullWidth placeholder="Elegir faena" value={faena} onChange={(value) => value && setFaena(String(value))}>
                  <Label>Faena</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {HALLAZGO_FAENAS.map((opcion) => (
                        <ListBox.Item id={opcion} key={opcion} textValue={opcion}>
                          {opcion}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
                  <TextField fullWidth name="lugar" onChange={setLugar} value={lugar}>
                    <Label>Lugar</Label>
                    <Input placeholder="Ej: cancha norte, camino a la romana" />
                  </TextField>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {tipo === 'EQUIPO' ? (
                <Select fullWidth placeholder="Elegir equipo" value={equipoId} onChange={(value) => value && setEquipoId(String(value))}>
                  <Label>Equipo</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      <OpcionesEquipoPorClase equipos={equipos ?? []} />
                    </ListBox>
                  </Select.Popover>
                </Select>
                ) : null}

                <Select fullWidth value={prioridad} onChange={(value) => value && setPrioridad(String(value))}>
                  <Label>Prioridad</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {PRIORIDADES.map((opcion) => (
                        <ListBox.Item id={opcion} key={opcion} textValue={PRIORIDAD_LABEL[opcion]}>
                          {PRIORIDAD_LABEL[opcion]}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              </div>

              <TextField fullWidth name="descripcion" onChange={setDescripcion} value={descripcion}>
                <Label>Descripción</Label>
                <TextArea placeholder="Qué se encontró y dónde…" rows={3} />
              </TextField>

              <TextField fullWidth isInvalid={fechaIso === null} name="fecha" onChange={setFecha} value={fecha}>
                <Label>Fecha y hora del hallazgo</Label>
                <Input max={toDateTimeLocal(new Date())} type="datetime-local" />
              </TextField>

              <p className="text-xs text-muted-foreground">
                {tipo === 'ZONA'
                  ? 'Un hallazgo de zona no va al taller: lo sigues tú desde esta lista. La foto se adjunta desde Terreno.'
                  : 'La foto del hallazgo se adjunta desde Terreno, al momento de reportarlo en la máquina.'}
              </p>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button onPress={onClose} variant="tertiary">
              Cancelar
            </Button>
            <Button isDisabled={!valido} isPending={crear.isPending} onPress={registrar}>
              {({ isPending }) => (isPending ? <Spinner color="current" size="sm" /> : 'Registrar hallazgo')}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * Edición directa del administrador: 4 campos (equipo, descripción, prioridad,
 * estado) con estado local — se monta por hallazgo (el padre lo renderiza solo
 * cuando hay uno en edición), así los valores iniciales salen del registro.
 * Solo viajan los campos que cambiaron; el backend registra el diff en el
 * historial y avisa, igual que las correcciones de Terreno.
 */
function EditarHallazgoModal({ hallazgo, onClose }: { hallazgo: Hallazgo; onClose: () => void }) {
  const { data: equipos } = useEquipment();
  const actualizar = useActualizarHallazgo();
  // El tipo no cambia: uno de equipo corrige su equipo; uno de zona, faena y lugar.
  const deZona = esHallazgoDeZona(hallazgo);
  const [equipoId, setEquipoId] = useState(hallazgo.equipoId ?? '');
  const [faena, setFaena] = useState(hallazgo.faena ?? '');
  const [lugar, setLugar] = useState(hallazgo.lugar ?? '');
  const [descripcion, setDescripcion] = useState(hallazgo.descripcion);
  const [prioridad, setPrioridad] = useState(hallazgo.prioridad);
  const [estado, setEstado] = useState(hallazgo.estado);

  const cambios: EditHallazgoBody = {
    ...(!deZona && equipoId !== hallazgo.equipoId ? { equipoId } : {}),
    ...(deZona && faena !== (hallazgo.faena ?? '') ? { faena } : {}),
    ...(deZona && lugar.trim() !== (hallazgo.lugar ?? '') ? { lugar: lugar.trim() } : {}),
    ...(descripcion.trim() !== hallazgo.descripcion ? { descripcion: descripcion.trim() } : {}),
    ...(prioridad !== hallazgo.prioridad ? { prioridad } : {}),
    ...(estado !== hallazgo.estado ? { estado } : {}),
  };
  const hayCambios = Object.keys(cambios).length > 0;
  const descripcionValida = descripcion.trim().length >= 3 && (!deZona || lugar.trim() !== '');

  const guardar = () => {
    actualizar.mutate({ id: hallazgo.id, cambios }, { onSuccess: onClose });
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
              {`Editar hallazgo · ${dondeHallazgo(hallazgo)}`}
            </Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <div className="flex flex-col gap-4">
              {deZona ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[200px_1fr]">
                  <Select fullWidth placeholder="Elegir faena" value={faena} onChange={(value) => value && setFaena(String(value))}>
                  <Label>Faena</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {HALLAZGO_FAENAS.map((opcion) => (
                        <ListBox.Item id={opcion} key={opcion} textValue={opcion}>
                          {opcion}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
                  <TextField fullWidth isInvalid={lugar.trim() === ''} name="lugar" onChange={setLugar} value={lugar}>
                    <Label>Lugar</Label>
                    <Input />
                  </TextField>
                </div>
              ) : null}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {!deZona ? (
                <Select fullWidth value={equipoId} onChange={(value) => value && setEquipoId(String(value))}>
                  <Label>Equipo</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      <OpcionesEquipoPorClase equipos={equipos ?? []} />
                    </ListBox>
                  </Select.Popover>
                </Select>
                ) : null}

                <Select fullWidth value={prioridad} onChange={(value) => value && setPrioridad(String(value))}>
                  <Label>Prioridad</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {PRIORIDADES.map((opcion) => (
                        <ListBox.Item id={opcion} key={opcion} textValue={PRIORIDAD_LABEL[opcion]}>
                          {PRIORIDAD_LABEL[opcion]}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>

                <Select fullWidth value={estado} onChange={(value) => value && setEstado(String(value))}>
                  <Label>Estado</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {ESTADOS.map((opcion) => (
                        <ListBox.Item id={opcion} key={opcion} textValue={hallazgoEstadoLabel(opcion)}>
                          {hallazgoEstadoLabel(opcion)}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              </div>

              <TextField
                fullWidth
                isInvalid={!descripcionValida}
                name="descripcion"
                onChange={setDescripcion}
                value={descripcion}
              >
                <Label>Descripción</Label>
                <TextArea placeholder="Qué se encontró y dónde…" rows={3} />
              </TextField>
            </div>
          </Modal.Body>
          <Modal.Footer>
            <Button onPress={onClose} variant="tertiary">
              Cancelar
            </Button>
            <Button isDisabled={!hayCambios || !descripcionValida} isPending={actualizar.isPending} onPress={guardar}>
              {({ isPending }) => (isPending ? <Spinner color="current" size="sm" /> : 'Guardar cambios')}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * Vista de hallazgos del ADMINISTRADOR (`/hallazgos`, ruta solo ADMIN):
 * todos los hallazgos de Terreno en una tabla de escritorio, con detalle en
 * popup y las dos acciones que Terreno no tiene — editar directo (PATCH) y
 * eliminar (DELETE, endpoint solo ADMIN). Es el destino de «Ver todo» de los
 * popups de hallazgos del dashboard.
 */
export function HallazgosAdminView() {
  const { data: hallazgos, isPending, isError, error } = useHallazgosList();
  const eliminar = useEliminarHallazgo();
  const puedeEliminar = canDeleteHallazgo(usePermissions().role);
  const [params, setParams] = useSearchParams();
  const [busqueda, setBusqueda] = useState('');
  const [estadoFiltro, setEstadoFiltro] = useState(PENDIENTES);
  const [editando, setEditando] = useState<Hallazgo | null>(null);
  const [eliminando, setEliminando] = useState<Hallazgo | null>(null);
  const [creando, setCreando] = useState(false);

  const [orden, setOrden] = useState<TableSort>(ORDEN_INICIAL);

  const lista = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    const filtrados = (hallazgos ?? []).filter((h) => {
      if (estadoFiltro === PENDIENTES) {
        if (!ESTADOS_PENDIENTES.includes(h.estado)) return false;
      } else if (estadoFiltro !== 'TODOS' && h.estado !== estadoFiltro) return false;
      if (!texto) return true;
      return (
        h.descripcion.toLowerCase().includes(texto) ||
        dondeHallazgo(h).toLowerCase().includes(texto)
      );
    });
    // El orden se aplica después de los filtros.
    return sortRows(filtrados, orden, COLUMNAS_ORDEN);
  }, [hallazgos, busqueda, estadoFiltro, orden]);

  // Separados por mes (clicable); no hay filtro de fechas, así que rige el despliegue por defecto.
  const { sections, toggle: toggleMes } = useMonthGroups(lista, mesDe, {
    ascending: isAscendingDateSort(orden, 'fecha'),
  });

  const porId = useMemo(() => new Map((hallazgos ?? []).map((h) => [h.id, h])), [hallazgos]);
  const cuenta = (estado: string) => (hallazgos ?? []).filter((h) => h.estado === estado).length;

  // El detalle vive en `?id=`: la notificación «hallazgo creado» del admin
  // llega acá con el id y el popup se abre solo (mismo patrón que /mantenciones).
  const detalleId = params.get('id');
  const detalle = detalleId ? (porId.get(detalleId) ?? null) : null;
  // La tabla solo en escritorio: en tablet y celular, tarjetas que caben en el ancho.
  const esEscritorio = useMediaQuery(DESKTOP_QUERY);

  const abrirDetalle = (id: string) => {
    const siguientes = new URLSearchParams(params);
    siguientes.set('id', id);
    setParams(siguientes, { replace: true });
  };
  const cerrarDetalle = () => {
    const siguientes = new URLSearchParams(params);
    siguientes.delete('id');
    setParams(siguientes, { replace: true });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium tracking-[0.14em] text-(--eyebrow-color) uppercase">
            SMI · Hallazgos
          </span>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.03em] text-foreground">Hallazgos</h1>
          <p className="text-sm text-muted-foreground">
            Todos los reportes de terreno. Abre uno para ver su detalle, corregirlo o eliminarlo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ESTADOS.map((estado) => (
            <Chip color={hallazgoEstadoChipColor(estado)} data-testid={`total-${estado}`} key={estado} size="md" variant="soft">
              {cuenta(estado).toLocaleString('es-CL')} {hallazgoEstadoLabel(estado).toLowerCase()}
            </Chip>
          ))}
          <Button onPress={() => setCreando(true)}>Nuevo hallazgo</Button>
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
              <TextField aria-label="Buscar" name="busqueda" onChange={setBusqueda} value={busqueda}>
                <Input placeholder="Buscar por equipo o descripción…" />
              </TextField>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                Estado
                <select
                  className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-foreground"
                  onChange={(event) => setEstadoFiltro(event.target.value)}
                  value={estadoFiltro}
                >
                  <option value={PENDIENTES}>Abiertos y en proceso</option>
                  {ESTADOS.map((estado) => (
                    <option key={estado} value={estado}>
                      {hallazgoEstadoLabel(estado)}
                    </option>
                  ))}
                  <option value="TODOS">Todos</option>
                </select>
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
              {error instanceof Error ? error.message : 'No se pudo cargar los hallazgos.'}
            </p>
          ) : null}

          {!isPending && !isError && lista.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              {(hallazgos ?? []).length === 0 ? 'No hay hallazgos registrados.' : 'Ningún hallazgo calza con el filtro.'}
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
                  />
                </li>,
                ...(isOpen ? group.rows : []).map((h) => (
                <li key={h.id}>
                  <button
                    data-testid={`hallazgo-fila-${h.id}`}
                    className="flex w-full cursor-pointer flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-left hover:bg-default"
                    type="button"
                    onClick={() => abrirDetalle(h.id)}
                  >
                    <div className="flex w-full flex-wrap items-start justify-between gap-2">
                      <span className="text-[15px] font-semibold text-foreground">
                        {formatFecha(h.fecha)} ·{' '}
                        <span className={esHallazgoDeZona(h) ? '' : 'font-mono'}>{dondeHallazgo(h)}</span>
                        {esHallazgoDeZona(h) ? <span className="text-muted-foreground"> · zona</span> : null}
                      </span>
                      <span className="flex flex-wrap gap-1.5">
                        <Chip color={criticidadChipColor(h.prioridad as Criticidad)} size="sm" variant="soft">
                          {PRIORIDAD_LABEL[h.prioridad] ?? h.prioridad}
                        </Chip>
                        <Chip color={hallazgoEstadoChipColor(h.estado as HallazgoEstado)} size="sm" variant="secondary">
                          {hallazgoEstadoLabel(h.estado as HallazgoEstado)}
                        </Chip>
                      </span>
                    </div>
                    <p className="m-0 text-sm text-foreground">{h.descripcion}</p>
                    <dl className="m-0 grid w-full grid-cols-2 gap-2 rounded-xl bg-surface-secondary px-3 py-2.5 text-sm">
                        <div className="flex flex-col">
                          <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Registrado por
                          </dt>
                          <dd className="m-0 text-foreground">{h.registradoPor ?? 'Sin registro'}</dd>
                        </div>
                        <div className="flex flex-col">
                          <dt className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Foto
                          </dt>
                          <dd className="m-0 text-foreground">{h.fotoUrl ? 'Sí' : '—'}</dd>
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
                  aria-label="Hallazgos"
                  className="min-w-full"
                  onSortChange={(d) => setOrden({ column: d.column, direction: d.direction })}
                  sortDescriptor={orden}
                >
                  <Table.Header>
                    <Table.Column allowsSorting id="fecha" isRowHeader>
                      {sortableHeader('Fecha')}
                    </Table.Column>
                    <Table.Column allowsSorting id="donde">
                      {sortableHeader('Equipo o zona')}
                    </Table.Column>
                    <Table.Column allowsSorting className="w-full" id="descripcion">
                      {sortableHeader('Descripción')}
                    </Table.Column>
                    <Table.Column allowsSorting id="prioridad">
                      {sortableHeader('Prioridad')}
                    </Table.Column>
                    <Table.Column allowsSorting id="estado">
                      {sortableHeader('Estado')}
                    </Table.Column>
                    <Table.Column allowsSorting id="registradoPor">
                      {sortableHeader('Registrado por')}
                    </Table.Column>
                    <Table.Column allowsSorting id="foto">
                      {sortableHeader('Foto')}
                    </Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {sections.flatMap(({ group, isOpen }) => [
                      <MonthHeaderRow
                        colSpan={7}
                        count={group.rows.length}
                        isOpen={isOpen}
                        key={`mes-${group.key}`}
                        label={group.label}
                        onToggle={() => toggleMes(group.key)}
                      />,
                      ...(isOpen ? group.rows : []).map((h) => (
                      <Table.Row
                        className="cursor-pointer"
                        data-testid={`hallazgo-fila-${h.id}`}
                        key={h.id}
                        onAction={() => abrirDetalle(h.id)}
                      >
                        {/* `whitespace-nowrap` en las columnas cortas: sin él, la columna
                           ancha (Descripción, `w-full`) las aprieta y la fecha y los
                           chips se parten en varias líneas. */}
                        <Table.Cell className="text-sm whitespace-nowrap text-muted-foreground">
                          {formatFecha(h.fecha)}
                        </Table.Cell>
                        <Table.Cell className={`text-sm whitespace-nowrap ${esHallazgoDeZona(h) ? '' : 'font-mono'}`}>
                          {dondeHallazgo(h)}
                          {esHallazgoDeZona(h) ? <span className="ml-1.5 text-xs text-muted-foreground">zona</span> : null}
                        </Table.Cell>
                        <Table.Cell className="max-w-0 truncate text-sm">{h.descripcion}</Table.Cell>
                        <Table.Cell className="whitespace-nowrap">
                          <Chip color={criticidadChipColor(h.prioridad as Criticidad)} size="sm" variant="soft">
                            {PRIORIDAD_LABEL[h.prioridad] ?? h.prioridad}
                          </Chip>
                        </Table.Cell>
                        <Table.Cell className="whitespace-nowrap">
                          <Chip color={hallazgoEstadoChipColor(h.estado as HallazgoEstado)} size="sm" variant="secondary">
                            {hallazgoEstadoLabel(h.estado as HallazgoEstado)}
                          </Chip>
                        </Table.Cell>
                        <Table.Cell className="text-sm whitespace-nowrap">{h.registradoPor ?? 'Sin registro'}</Table.Cell>
                        <Table.Cell className="text-sm text-muted-foreground">{h.fotoUrl ? 'Sí' : '—'}</Table.Cell>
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

      <DetalleHallazgoModal
        hallazgo={detalle}
        onClose={cerrarDetalle}
        onEditar={() => {
          if (detalle) setEditando(detalle);
          cerrarDetalle();
        }}
        onEliminar={
          puedeEliminar
            ? () => {
                if (detalle) setEliminando(detalle);
                cerrarDetalle();
              }
            : undefined
        }
      />

      {editando ? <EditarHallazgoModal hallazgo={editando} onClose={() => setEditando(null)} /> : null}

      {creando ? <CrearHallazgoModal onClose={() => setCreando(false)} /> : null}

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
                  <AlertDialog.Heading>¿Eliminar hallazgo?</AlertDialog.Heading>
                </AlertDialog.Header>
                <AlertDialog.Body>
                  <p>
                    El hallazgo de {eliminando ? dondeHallazgo(eliminando) : 'este equipo'} (
                    {eliminando ? `«${eliminando.descripcion}»` : ''}) se eliminará definitivamente, junto a su foto.
                    Esta acción no se puede deshacer.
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
