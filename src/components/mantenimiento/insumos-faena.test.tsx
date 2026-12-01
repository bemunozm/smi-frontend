import { describe, expect, it } from 'vitest';

import { presentacionInsumo } from './insumos-faena';

describe('presentacionInsumo', () => {
  it('sin n° de parte: el nombre como título y el código en el detalle', () => {
    expect(
      presentacionInsumo({ sku: 'SUM-0025', name: 'Filtro de aceite Serie D', partNumber: null, description: null }),
    ).toEqual({ titulo: 'Filtro de aceite Serie D', detalle: 'SUM-0025' });
  });

  it('con n° de parte: nombre y n° de parte en el título, el código al final', () => {
    expect(
      presentacionInsumo({ sku: 'SUM-0025', name: 'Filtro de aceite Serie D', partNumber: ' 1R-0716 ', description: null }),
    ).toEqual({ titulo: 'Filtro de aceite Serie D · N° parte 1R-0716', detalle: 'SUM-0025' });
  });

  it('la descripción (nombre comercial del lubricante) va antes del código y no se repite si es igual al nombre', () => {
    expect(
      presentacionInsumo({ sku: 'SUM-0010', name: 'Aceite 15W40', partNumber: null, description: 'Shell Rimula R4 X' }),
    ).toEqual({ titulo: 'Aceite 15W40', detalle: 'Shell Rimula R4 X · SUM-0010' });
    expect(
      presentacionInsumo({ sku: 'SUM-0010', name: 'Aceite 15W40', partNumber: null, description: 'aceite 15w40' }).detalle,
    ).toBe('SUM-0010');
  });

  it('un n° de parte en blanco cuenta como que no tiene', () => {
    expect(
      presentacionInsumo({ sku: 'SUM-0030', name: 'Filtro de aire', partNumber: '   ', description: 'Fleetguard' }),
    ).toEqual({ titulo: 'Filtro de aire', detalle: 'Fleetguard · SUM-0030' });
  });
});

describe('presentacionInsumo en el selector del mantenedor', () => {
  it('el nombre y el n° de parte van en negrita y se encuentra el insumo por n° de parte, código o marca', async () => {
    const { render, screen, fireEvent, waitFor, cleanup } = await import('@testing-library/react');
    const { SelectorBuscable } = await import('../terreno/ui');
    const opciones = [
      {
        valor: 'f',
        ...presentacionInsumo({ sku: 'SUM-0025', name: 'Filtro de aceite Serie D', partNumber: '1R-0716', description: null }),
      },
      {
        valor: 'a',
        ...presentacionInsumo({ sku: 'SUM-0010', name: 'Aceite 15W40', partNumber: null, description: 'Shell Rimula R4 X' }),
      },
    ];
    render(<SelectorBuscable etiqueta="Insumo" onChange={() => undefined} opciones={opciones} placeholder="Busca" valor="" />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Insumo' }));
    const filtro = await screen.findByRole('option', { name: /^Filtro de aceite/ });
    expect(filtro.querySelector('.font-semibold')?.textContent).toBe('Filtro de aceite Serie D · N° parte 1R-0716');
    expect(filtro.textContent).toContain('SUM-0025');
    expect(screen.getByRole('option', { name: /^Aceite 15W40/ }).textContent).toContain('Shell Rimula R4 X');

    fireEvent.change(screen.getByPlaceholderText('Busca'), { target: { value: '1r-0716' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: /Aceite 15W40/ })).toBeNull());
    expect(screen.getByRole('option', { name: /1R-0716/ })).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('Busca'), { target: { value: 'sum-0025' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: /Aceite 15W40/ })).toBeNull());
    expect(screen.getByRole('option', { name: /1R-0716/ })).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('Busca'), { target: { value: 'rimula' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: /1R-0716/ })).toBeNull());
    expect(screen.getByRole('option', { name: /Aceite 15W40/ })).toBeTruthy();
    cleanup();
  });
});
