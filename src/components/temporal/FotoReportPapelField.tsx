import { FileText } from 'lucide-react';

import { FotoRespaldoField } from '../flota/FotoRespaldoField';
import type { usePhotoCaptureFlow } from '../../lib/usePhotoCaptureFlow';

/**
 * Bloque de la foto de la boleta del report en papel (obligatoria). Lo usan el
 * cierre normal y «Subir informe antiguo» para que se vean idénticos.
 */
export function FotoReportPapelField({
  foto,
  error,
}: {
  foto: ReturnType<typeof usePhotoCaptureFlow>;
  error?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Foto del report en papel"
      className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-secondary)] p-3"
    >
      <div className="flex items-center gap-2 text-[13.5px] font-semibold">
        <FileText className="size-5 shrink-0" aria-hidden />
        Hoja del report en papel
      </div>
      <FotoRespaldoField
        file={foto.file}
        isReadingPhoto={foto.isReadingPhoto}
        captureDate={foto.captureDate}
        onSelect={(file) => void foto.handleSelectPhoto(file)}
        onClear={foto.handleClearPhoto}
        requerida
        registroAnterior
        guia="Encuadra la boleta completa, derecha y legible, con el N° a la vista. No es la foto del surtidor."
        title="Foto del report en papel"
        subtitle="Obligatoria: saca una foto a la boleta completa del report, donde se lea el número. No es la foto del surtidor ni del combustible."
        staleQuestion="¿Es la foto de este report?"
      />
      {error && (
        <span className="text-[12.5px] leading-snug font-semibold text-[var(--danger)]" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
