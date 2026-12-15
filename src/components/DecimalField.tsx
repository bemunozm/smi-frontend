import { useState, type ReactNode } from 'react';
import { FieldError, Input, Label, TextField } from '@heroui/react';

import { avisoDeAgrupacion, formatDecimalInput, parseDecimal, parseInteger } from '../lib/decimal';

export interface DecimalFieldProps {
  label: string;
  /** Algo al lado de la etiqueta (un chip de estado). */
  labelAddon?: ReactNode;
  /** `NaN` cuando el campo está vacío o no es un número. */
  value: number;
  onChange: (value: number) => void;
  onBlur?: () => void;
  isInvalid?: boolean;
  errorMessage?: ReactNode;
  /** Advertencia que no impide guardar (p. ej. "menor que la última lectura"). */
  warning?: ReactNode;
  /** Ayuda fija bajo el campo. */
  hint?: ReactNode;
  isDisabled?: boolean;
  placeholder?: string;
  className?: string;
  /**
   * Lee un entero con separador de miles (`1.200` → 1200) en vez de un decimal.
   * Usar `IntegerField`, que lo fija.
   */
  entero?: boolean;
  /** Decimales al mostrar un valor que llega del formulario (OCR, edición). */
  decimales?: number;
  /** Litros de una carga: el punto del surtidor es la coma (`48.493`), así que
   * no se avisa «¿querías 48493?» — ese aviso empujaba a sacar el punto. */
  litros?: boolean;
}

/**
 * Campo numérico de un formulario. Lee el texto con `parseDecimal`: un `.` o una
 * `,` sueltos son el separador decimal, nunca de miles — el `NumberField` de
 * react-aria sigue el idioma del equipo y en es-CL toma el punto como separador
 * de miles (`12.5` → 125). Entrega un `number` (`NaN` si está vacío o no es un
 * número, como el `NumberField`), así que se conecta igual a un `Controller` de
 * react-hook-form.
 *
 * Con `entero` (ver `IntegerField`) lee con `parseInteger`: no hay decimal, así
 * que el aviso de agrupación no aplica.
 */
export function DecimalField({
  label,
  labelAddon,
  value,
  onChange,
  onBlur,
  isInvalid,
  errorMessage,
  warning,
  hint,
  isDisabled,
  placeholder,
  className,
  entero = false,
  decimales = 2,
  litros = false,
}: DecimalFieldProps) {
  const leer = entero ? parseInteger : parseDecimal;
  const escribirValor = (numero: number | null | undefined) => formatDecimalInput(numero, entero ? 0 : decimales);

  const [texto, setTexto] = useState(() => escribirValor(value));
  const [valorVisto, setValorVisto] = useState(value);

  // El formulario cambió el valor por su cuenta (un reset, la lectura del OCR): el
  // texto lo sigue. Mientras la persona escribe, el valor que ella misma produjo
  // coincide con `valorVisto` y el texto no se toca.
  if (!Object.is(value, valorVisto)) {
    setValorVisto(value);
    const actual = leer(texto) ?? Number.NaN;
    if (!Object.is(actual, value)) setTexto(escribirValor(value));
  }

  const escribir = (nuevo: string) => {
    const numero = leer(nuevo) ?? Number.NaN;
    setTexto(nuevo);
    setValorVisto(numero);
    onChange(numero);
  };

  // Con `labelAddon` el label queda afuera (clásico): el chip que lo acompaña
  // no puede flotar dentro del recuadro — ver `label-outside` en index.css.
  const clases = labelAddon ? `label-outside ${className ?? ''}`.trim() : className;

  return (
    <TextField className={clases} fullWidth isDisabled={isDisabled} isInvalid={isInvalid} onChange={escribir} value={texto}>
      {labelAddon ? (
        <div className="flex flex-wrap items-center gap-2">
          <Label>{label}</Label>
          {labelAddon}
        </div>
      ) : (
        <Label>{label}</Label>
      )}
      <Input
        inputMode={entero ? 'numeric' : 'decimal'}
        onBlur={onBlur}
        onFocus={(event) => event.currentTarget.select()}
        // El " " habilita el estado de reposo del label flotante (ver
        // index.css): sin atributo placeholder quedaría flotado fijo.
        placeholder={placeholder ?? ' '}
      />
      {hint ? <p className="m-0 text-xs text-muted-foreground">{hint}</p> : null}
      {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}
      {[warning, entero || litros ? null : avisoDeAgrupacion(texto)].map((aviso, i) =>
        aviso ? (
          <p className="m-0 text-xs text-warning-soft-foreground" key={i} role="status">
            {aviso}
          </p>
        ) : null,
      )}
    </TextField>
  );
}
