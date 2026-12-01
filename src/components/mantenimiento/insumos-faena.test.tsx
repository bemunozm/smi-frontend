import { describe, expect, it } from 'vitest';

import { presentacionInsumo } from './insumos-faena';

describe('presentacionInsumo', () => {
  it('sin n° de parte: el código como título y el nombre en el detalle', () => {
    expect(
      presentacionInsumo({ sku: 'SUM-0025', name: 'Filtro de aceite Serie D', partNumber: null, description: null }),
    ).toEqual({ titulo: 'SUM-0025', detalle: 'Filtro de aceite Serie D' });
  });

  it('con n° de parte: el n° de parte destaca como título y el código pasa al detalle', () => {
    expect(
      presentacionInsumo({ sku: 'SUM-0025', name: 'Filtro de aceite Serie D', partNumber: ' 1R-0716 ', description: null }),
    ).toEqual({ titulo: '1R-0716', detalle: 'Filtro de aceite Serie D · SUM-0025' });
  });

  it('suma la descripción (nombre comercial del lubricante) y no la repite si es igual al nombre', () => {
    expect(
      presentacionInsumo({ sku: 'SUM-0010', name: 'Aceite 15W40', partNumber: null, description: 'Shell Rimula R4 X' }),
    ).toEqual({ titulo: 'SUM-0010', detalle: 'Aceite 15W40 · Shell Rimula R4 X' });
    expect(
      presentacionInsumo({ sku: 'SUM-0010', name: 'Aceite 15W40', partNumber: null, description: 'aceite 15w40' }).detalle,
    ).toBe('Aceite 15W40');
  });

  it('un n° de parte en blanco cuenta como que no tiene', () => {
    expect(
      presentacionInsumo({ sku: 'SUM-0030', name: 'Filtro de aire', partNumber: '   ', description: 'Fleetguard' }),
    ).toEqual({ titulo: 'SUM-0030', detalle: 'Filtro de aire · Fleetguard' });
  });
});

describe('presentacionInsumo en el selector del mantenedor', () => {
  it('el n° de parte se ve como título y se encuentra el insumo por n° de parte, código o marca', async () => {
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
    await waitFor(() => expect(screen.getByRole('option', { name: /^1R-0716/ }).textContent).toContain('SUM-0025'));
    expect(screen.getByRole('option', { name: /^SUM-0010/ }).textContent).toContain('Shell Rimula R4 X');

    fireEvent.change(screen.getByPlaceholderText('Busca'), { target: { value: '1r-0716' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: /SUM-0010/ })).toBeNull());
    expect(screen.getByRole('option', { name: /1R-0716/ })).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('Busca'), { target: { value: 'sum-0025' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: /SUM-0010/ })).toBeNull());
    expect(screen.getByRole('option', { name: /1R-0716/ })).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('Busca'), { target: { value: 'rimula' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: /1R-0716/ })).toBeNull());
    expect(screen.getByRole('option', { name: /SUM-0010/ })).toBeTruthy();
    cleanup();
  });
});
