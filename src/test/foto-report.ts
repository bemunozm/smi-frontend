import { expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

/**
 * Llena el N° y la foto del report en papel del cierre normal del supervisor
 * temporal. Requiere `mockObjectUrls()` (la vista previa usa `createObjectURL`).
 */
export async function llenarReportEnPapel(numero = '4521'): Promise<void> {
  fireEvent.change(screen.getByLabelText(/N° de report/), { target: { value: numero } });
  const reporte = screen.getByRole('group', { name: 'Foto del report en papel' });
  fireEvent.change(reporte.querySelector('input[type="file"]')!, {
    target: { files: [new File(['x'], 'report.jpg', { type: 'image/jpeg' })] },
  });
  await within(reporte).findByRole('button', { name: 'Quitar foto' });
  // La foto se copia a memoria y se lee su fecha: hasta entonces el envío está bloqueado.
  await waitFor(() => expect(screen.getByRole('button', { name: /Enviar informe/ })).toHaveProperty('disabled', false));
}
