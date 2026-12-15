import { expect } from 'vitest';
import { fireEvent, waitFor, within } from '@testing-library/react';

/**
 * Llena el N° y la foto del report en papel del cierre normal del supervisor
 * temporal. Requiere `mockObjectUrls()` (la vista previa usa `createObjectURL`).
 */
export async function llenarReportEnPapel(numero = '4521', raiz: HTMLElement = document.body, boton = /Enviar informe/): Promise<void> {
  fireEvent.change(within(raiz).getByLabelText(/N° de report/), { target: { value: numero } });
  const reporte = within(raiz).getByRole('group', { name: 'Foto del report en papel' });
  fireEvent.change(reporte.querySelector('input[type="file"]')!, {
    target: { files: [new File(['x'], 'report.jpg', { type: 'image/jpeg' })] },
  });
  await within(reporte).findByRole('button', { name: 'Quitar foto' });
  // La foto se copia a memoria y se lee su fecha: hasta entonces el envío está bloqueado.
  await waitFor(() => expect(within(raiz).getByRole('button', { name: boton })).toHaveProperty('disabled', false));
}
