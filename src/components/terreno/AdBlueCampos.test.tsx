import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { validarAdBlue } from '../../lib/adblue';
import { AdBlueCampos } from './AdBlueCampos';

afterEach(cleanup);

function renderCampos(litros: string, litrosNum: number | null) {
  render(
    <AdBlueCampos
      adBlue
      litros={litros}
      onAdBlue={vi.fn()}
      onLitros={vi.fn()}
      resultado={validarAdBlue(true, litrosNum, true)}
    />,
  );
}

describe('AdBlueCampos', () => {
  it('pide litros de forma explícita: label, unidad, ejemplo y ayuda', () => {
    renderCampos('', null);
    expect(screen.getByLabelText(/Litros de AdBlue cargados/)).toBeTruthy();
    expect(screen.getByText('litros')).toBeTruthy();
    expect(screen.getByPlaceholderText('Ej: 10')).toBeTruthy();
    expect(screen.getByText('Escribe los litros, no la cantidad de bidones.')).toBeTruthy();
  });

  it('con 1 pregunta «¿Son litros?» y reemplaza la nota del estanque', () => {
    renderCampos('1', 1);
    expect(screen.getByRole('status').textContent).toMatch(/¿Son litros\? 1 bidón no es 1 litro/);
    expect(screen.queryByText(/gastan cerca de 1 L por hora/)).toBeNull();
  });

  it('con 10 no avisa', () => {
    renderCampos('10', 10);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
