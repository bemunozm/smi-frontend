import {
  ADBLUE_HINT,
  ADBLUE_LABEL,
  ADBLUE_NOTA_ESTANQUE,
  ADBLUE_PLACEHOLDER,
  type ResultadoAdBlue,
} from '../../lib/adblue';
import { Campo, Input, Label, Segmentado } from './ui';

/**
 * AdBlue del cierre de tarjeta: ¿se cargó? No/Sí y, si sí, cuántos litros. El
 * error (sin litros, más de 1000 L) impide guardar; el aviso de más de 30 L no:
 * es un «revisá el dato», no un rechazo, y reemplaza a la nota del estanque.
 * Se pide en LITROS de forma explícita (no bidones): label, unidad «litros»,
 * ejemplo y ayuda fija; con menos de 5 L el aviso pregunta «¿son litros?».
 */
export function AdBlueCampos({
  adBlue,
  litros,
  resultado,
  onAdBlue,
  onLitros,
}: {
  adBlue: boolean;
  litros: string;
  resultado: ResultadoAdBlue;
  onAdBlue: (adBlue: boolean) => void;
  onLitros: (litros: string) => void;
}) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label>¿Se cargó AdBlue?</Label>
        <Segmentado
          etiqueta="¿Se cargó AdBlue?"
          valor={adBlue ? 'si' : 'no'}
          onChange={(valor) => onAdBlue(valor === 'si')}
          opciones={[
            { valor: 'no', label: 'No' },
            { valor: 'si', label: 'Sí' },
          ]}
        />
      </div>
      {adBlue && (
        <Campo
          label={ADBLUE_LABEL}
          requerido
          unidad="litros"
          hint={
            <>
              <span className="block">{ADBLUE_HINT}</span>
              {resultado.aviso ? null : <span className="block">{ADBLUE_NOTA_ESTANQUE}</span>}
            </>
          }
          error={resultado.error}
          aviso={resultado.aviso}
        >
          <Input
            className="pr-16!"
            numerico
            onChange={(e) => onLitros(e.target.value)}
            placeholder={ADBLUE_PLACEHOLDER}
            value={litros}
          />
        </Campo>
      )}
    </>
  );
}
