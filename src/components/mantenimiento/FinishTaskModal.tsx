import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { Check, CircleCheck, Plus, Trash2 } from 'lucide-react';

import { FotosField } from '../terreno/FotosField';
import {
  Automatico,
  Automaticos,
  Boton,
  Campo,
  Chip,
  ChipEstado,
  Form,
  Input,
  Label,
  ModalTerreno,
  Segmentado,
  SelectorBuscable,
  Textarea,
} from '../terreno/ui';
import { useFinishTask } from '../../hooks/useIntervenciones';
import { TIPO_OT_LABELS } from '../../config/mantenimiento-colors';
import { CreateIntervencionSchema, type CreateIntervencionInput, type OrdenTrabajo } from '../../types/mantenimiento';
import type { EquipmentStatus } from '../../types/equipment';
import { parseDecimal } from '../../lib/decimal';
import {
  equipmentLabel,
  lecturaMantencion,
  avisoLecturaMayor,
  leerLecturaMantencion,
  parseLecturaMantencion,
  preguntaSiEsPauta,
  PREGUNTA_MANTENCION_PAUTA,
  type EquipmentRef,
} from './workshop';
import { useInsumosFaena } from './insumos-faena';

/** La intervención sin el horómetro (la clave fuera, no en `undefined`). */
function sinHorometro(values: CreateIntervencionInput): CreateIntervencionInput {
  const copia = { ...values };
  delete copia.horometro;
  return copia;
}

/**
 * Pop-up "Finalizar tarea" — kit de Terreno: qué se hizo + fotos (hasta 10) +
 * insumos (SelectorBuscable con grupos y stock en Faena) + horómetro.
 * Registra la intervención y pasa la OT a COMPLETADA en una sola escritura
 * atómica (`useFinishTask`, por la cola): si algo se rechaza, no queda nada a
 * medias. La bodega es SIEMPRE la de faena — no hay opción de cambiarla.
 *
 * En una OT PREVENTIVA que cuenta como mantención el horómetro de cierre pasa
 * a ser la lectura al momento de la mantención: obligatoria, prellenada con la
 * lectura actual del equipo, y viaja también como `lecturaMantencion` (desde
 * ahí el backend cuenta el próximo cambio). Un solo campo — dos pedirían el
 * mismo número dos veces. Cuentan siempre las de la pauta y las del servicio
 * del liviano; una PREVENTIVA hecha a mano solo si el mantenedor responde «Sí»
 * a «¿Es la mantención de pauta?» (viaja `isScheduledService`). Con «No» (un
 * chequeo) se cierra como cualquier otra operación, sin lectura.
 * En km se lee como entero («264.582» = 264582 km); en horas, como decimal.
 */
export function FinishTaskModal({
  orden,
  equipment,
}: {
  orden: OrdenTrabajo;
  equipment: readonly EquipmentRef[] | undefined;
}) {
  const finishTask = useFinishTask();
  const { faenaBranch, opcionesInsumo } = useInsumosFaena();
  const [abierto, setAbierto] = useState(false);
  // Fotos de lo realizado: opcionales, hasta 10 (mismo campo que el chequeo
  // diario). Se copian a memoria al elegirlas (Android puede quitar el permiso
  // sobre la galería antes de guardar) y cada una avisa si su fecha EXIF no es
  // reciente.
  const [fotos, setFotos] = useState<File[]>([]);
  // Cómo queda la unidad al cerrar. Parte SIN elección y es OBLIGATORIA: acá
  // se hacen operaciones para sacar piezas que dejan el equipo inoperativo, y
  // ese dato no puede quedar marcado "operativo" por un default descuidado.
  // Se muestra SIEMPRE: el `equipoId` libre lo resuelve el BACKEND (por id o
  // código interno) al aplicarlo — la lista local de Flota puede no haber
  // cargado y la declaración no puede desaparecer en silencio.
  const [equipoFinal, setEquipoFinal] = useState<EquipmentStatus | ''>('');
  const [errorEquipoFinal, setErrorEquipoFinal] = useState<string | null>(null);
  // ¿Es la mantención de pauta? Solo en una PREVENTIVA hecha a mano; parte
  // en «No»: un chequeo no puede mover la pizarra por un default descuidado.
  const pregunta = preguntaSiEsPauta(orden);
  const [esPauta, setEsPauta] = useState<'SI' | 'NO'>('NO');
  // La lectura de la mantención: siempre en las de la pauta y del liviano; en
  // una manual, solo si es la mantención de pauta.
  const esPreventiva = orden.tipo === 'PREVENTIVA' && (!pregunta || esPauta === 'SI');
  const campoLectura = lecturaMantencion(orden.equipoId, equipment);
  // Fuera de una preventiva el campo es el horómetro de cierre: siempre en horas.
  const unidadCampo = esPreventiva ? campoLectura.unidad : 'h';
  // El texto tal cual se escribe: guardar solo el número perdía la coma a
  // mitad de escribir un decimal («1250,» se volvía «1250»).
  const [horometroTexto, setHorometroTexto] = useState('');

  const {
    control,
    handleSubmit,
    reset,
    getValues,
    setValue,
    setError,
    formState: { errors },
  } = useForm<CreateIntervencionInput>({
    resolver: zodResolver(CreateIntervencionSchema),
    defaultValues: {
      tipo: orden.tipo,
      detalle: '',
      // Sin default: un horómetro no tocado NO se envía — mandar 0 inventaría
      // una lectura del medidor que nadie tomó.
      horometro: undefined,
      branchId: undefined,
      insumos: [],
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'insumos' });

  // Regla del taller: los insumos salen SIEMPRE de la bodega de FAENA.
  useEffect(() => {
    const target = faenaBranch?.id;
    if (target && getValues('branchId') !== target) {
      setValue('branchId', target);
    }
  }, [faenaBranch, getValues, setValue]);

  const cerrar = () => setAbierto(false);

  const abrir = () => {
    // Preventiva: se parte de la lectura actual del equipo (si se conoce),
    // sin pisar lo que ya se haya escrito antes de cancelar.
    if (esPreventiva && horometroTexto === '' && campoLectura.inicial !== '') {
      setHorometroTexto(campoLectura.inicial);
      setValue('horometro', parseLecturaMantencion(campoLectura.inicial, unidadCampo) ?? undefined);
    }
    setAbierto(true);
  };

  const onSubmit = (values: CreateIntervencionInput): void => {
    let lectura: number | undefined;
    let errorLectura: string | null = null;
    if (esPreventiva) {
      const leida = leerLecturaMantencion(horometroTexto, campoLectura);
      if ('error' in leida) errorLectura = leida.error;
      else lectura = leida.valor;
    } else if (horometroTexto.trim() !== '' && parseDecimal(horometroTexto) == null) {
      errorLectura = 'Escribe una lectura válida (0 o mayor).';
    }
    if (errorLectura) setError('horometro', { message: errorLectura });
    if (!equipoFinal) setErrorEquipoFinal('Indica cómo queda el equipo.');
    if (errorLectura || !equipoFinal) return;
    finishTask.mutate(
      {
        orden,
        // En km la lectura NO va como horómetro de la intervención (columna en
        // horas): solo viaja como `lecturaMantencion`.
        intervencion: esPreventiva && campoLectura.unidad === 'km' ? sinHorometro(values) : values,
        fotos,
        equipmentStatus: equipoFinal,
        ...(lectura != null ? { lecturaMantencion: lectura } : {}),
        ...(pregunta && esPauta === 'SI' ? { isScheduledService: true } : {}),
      },
      {
        onSuccess: () => {
          reset();
          setHorometroTexto('');
          setEsPauta('NO');
          setFotos([]);
          setEquipoFinal('');
          setErrorEquipoFinal(null);
          cerrar();
        },
      },
    );
  };

  return (
    <>
      <Boton ancho variante="acento" onClick={abrir}>
        <Check className="h-5 w-5" />
        Finalizar tarea
      </Boton>
      <ModalTerreno
        abierto={abierto}
        detalle="Registra qué hiciste y qué utilizaste para cerrar la operación."
        titulo="Finalizar tarea"
        onAbiertoChange={setAbierto}
      >
        <form
          className="flex flex-col gap-3.5"
          id={`finish-task-${orden.id}`}
          noValidate
          onSubmit={(e) => void handleSubmit(onSubmit)(e)}
        >
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-[#fafbfc] px-3.5 py-3">
            <Chip tono={orden.tipo === 'PREVENTIVA' ? 'info' : 'neutral'}>{TIPO_OT_LABELS[orden.tipo]}</Chip>
            <span className="tabular text-xs text-muted-foreground">{equipmentLabel(orden.equipoId, equipment)}</span>
            <strong className="min-w-0 flex-1 truncate text-sm">{orden.titulo}</strong>
            <ChipEstado color="#1a3a9c">En proceso</ChipEstado>
          </div>

          <Form>
            <Controller
              control={control}
              name="detalle"
              render={({ field }) => (
                <Campo error={errors.detalle?.message} label="¿Qué se hizo?" requerido>
                  <Textarea
                    name={field.name}
                    placeholder="Describe el trabajo realizado..."
                    value={field.value}
                    onBlur={field.onBlur}
                    onChange={field.onChange}
                  />
                </Campo>
              )}
            />

            <FotosField
              copiarAMemoria
              descripcion="Opcional. Respalda el trabajo terminado o los insumos ocupados, hasta 10 fotos."
              fotos={fotos}
              label="Fotos de lo realizado"
              preguntaAntigua="¿Es del trabajo recién terminado?"
              onChange={setFotos}
            />

            <div className="flex items-center justify-between gap-2">
              <Label>¿Qué se utilizó?</Label>
              <Boton
                className="min-h-[44px] px-4 text-sm"
                type="button"
                variante="contorno"
                onClick={() => append({ insumoId: '', cantidad: 1 })}
              >
                <Plus className="h-4 w-4" />
                Agregar insumo
              </Boton>
            </div>

            {fields.length === 0 ? (
              <p className="m-0 text-sm text-muted-foreground">Sin insumos registrados en esta operación.</p>
            ) : (
              <>
                {faenaBranch ? (
                  <Automaticos>
                    <Automatico label="Bodega" nota="Fija del taller" valor={faenaBranch.name} />
                  </Automaticos>
                ) : (
                  <div
                    className="rounded-2xl bg-[var(--danger-soft)] px-3.5 py-3 text-sm text-[var(--danger-soft-foreground)]"
                    role="alert"
                  >
                    No hay una bodega de faena activa en Inventario — no se puede descontar stock. Crea o reactiva la
                    bodega "Faena" antes de cerrar con insumos.
                  </div>
                )}

                {fields.map((row, index) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-[minmax(0,1fr)_6.5rem_52px] items-end gap-2.5 rounded-2xl border border-border bg-[#fafbfc] p-3"
                  >
                    <Controller
                      control={control}
                      name={`insumos.${index}.insumoId`}
                      render={({ field }) => (
                        <Campo error={errors.insumos?.[index]?.insumoId?.message} label="Insumo">
                          <SelectorBuscable
                            etiqueta="Insumo"
                            opciones={opcionesInsumo}
                            placeholder="Busca por código o nombre…"
                            tituloTabular
                            valor={field.value ?? ''}
                            onChange={field.onChange}
                          />
                        </Campo>
                      )}
                    />
                    <Controller
                      control={control}
                      name={`insumos.${index}.cantidad`}
                      render={({ field }) => (
                        <Campo error={errors.insumos?.[index]?.cantidad?.message} label="Cantidad">
                          <Input
                            entero
                            value={field.value === undefined || Number.isNaN(field.value) ? '' : String(field.value)}
                            onBlur={field.onBlur}
                            onChange={(e) => {
                              const texto = e.target.value;
                              field.onChange(texto === '' ? undefined : Number(texto));
                            }}
                          />
                        </Campo>
                      )}
                    />
                    <Boton
                      aria-label="Quitar insumo"
                      className="h-[52px] w-[52px] min-h-0 px-0"
                      type="button"
                      variante="contorno"
                      onClick={() => remove(index)}
                    >
                      <Trash2 className="h-5 w-5" />
                    </Boton>
                  </div>
                ))}
              </>
            )}

            {pregunta ? (
              <div className="flex flex-col gap-1.5">
                <Label requerido>{PREGUNTA_MANTENCION_PAUTA}</Label>
                <Campo hint="Con «Sí» cuenta como la próxima mantención de la pizarra y se pide la lectura. Un chequeo es «No».">
                  <Segmentado<'SI' | 'NO'>
                    etiqueta={PREGUNTA_MANTENCION_PAUTA}
                    opciones={[
                      { valor: 'NO', label: 'No' },
                      { valor: 'SI', label: 'Sí' },
                    ]}
                    valor={esPauta}
                    onChange={(valor) => {
                      setEsPauta(valor);
                      // La lectura cambia de sentido (y de unidad): se parte de
                      // nuevo — con «Sí», desde la lectura actual del equipo.
                      const texto = valor === 'SI' ? campoLectura.inicial : '';
                      setHorometroTexto(texto);
                      setValue(
                        'horometro',
                        valor === 'SI' ? (parseLecturaMantencion(texto, campoLectura.unidad) ?? undefined) : undefined,
                      );
                    }}
                  />
                </Campo>
              </div>
            ) : null}

            <Controller
              control={control}
              name="horometro"
              render={({ field }) => (
                <Campo
                  // Mayor que la última lectura conocida: se avisa, no se
                  // bloquea (la lista de Flota puede estar atrasada).
                  aviso={
                    esPreventiva
                      ? avisoLecturaMayor(parseLecturaMantencion(horometroTexto, unidadCampo), campoLectura)
                      : undefined
                  }
                  error={errors.horometro?.message}
                  hint={
                    esPreventiva
                      ? 'Desde esta lectura se cuenta la próxima mantención.'
                      : 'Opcional — la lectura del medidor al cerrar.'
                  }
                  label={esPreventiva ? campoLectura.label : 'Horómetro de cierre'}
                  requerido={esPreventiva}
                  unidad={esPreventiva ? campoLectura.unidad : 'h'}
                >
                  {/* En km, entero (el punto es de miles, sin aviso); en horas,
                      decimal con el aviso de «1.500» que da `Campo`. */}
                  <Input
                    entero={unidadCampo === 'km'}
                    numerico={unidadCampo === 'h'}
                    value={horometroTexto}
                    onBlur={field.onBlur}
                    onChange={(e) => {
                      const texto = e.target.value;
                      setHorometroTexto(texto);
                      // Lo ilegible se rechaza al guardar.
                      field.onChange(parseLecturaMantencion(texto, unidadCampo) ?? undefined);
                    }}
                  />
                </Campo>
              )}
            />

            <div className="flex flex-col gap-1.5">
              <Label requerido>¿Cómo queda el equipo?</Label>
              <Campo error={errorEquipoFinal}>
                <Segmentado<EquipmentStatus | ''>
                  etiqueta="¿Cómo queda el equipo?"
                  opciones={[
                    { valor: 'OPERATIONAL', label: 'Operativo', colorActivo: '#15803d' },
                    { valor: 'OUT_OF_SERVICE', label: 'Inoperativo', colorActivo: '#b91c1c' },
                  ]}
                  valor={equipoFinal}
                  onChange={(valor) => {
                    setEquipoFinal(valor);
                    setErrorEquipoFinal(null);
                  }}
                />
              </Campo>
            </div>
          </Form>

          <div className="flex items-start gap-2.5 rounded-2xl bg-[var(--success-soft)] px-3.5 py-3 text-[13px] leading-5 text-[var(--success-soft-foreground)]">
            <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Al guardar <strong>se descuenta el stock</strong> de la bodega elegida (movimientos trazables en
              Inventario) y la operación pasa a <strong>Finalizado</strong>, en solo lectura. Si un insumo no alcanza,
              no se guarda nada.
            </span>
          </div>

          <div className="mt-1 flex gap-2.5">
            <Boton ancho type="button" variante="contorno" onClick={cerrar}>
              Cancelar
            </Boton>
            <Boton ancho disabled={finishTask.isPending} type="submit" variante="acento">
              {finishTask.isPending ? 'Guardando…' : 'Guardar y finalizar'}
            </Boton>
          </div>
        </form>
      </ModalTerreno>
    </>
  );
}
