import { describe, expect, it } from 'vitest';

import { detalleInsumo } from './insumos-faena';

describe('detalleInsumo', () => {
  it('solo el nombre si no hay n° de parte ni descripción', () => {
    expect(detalleInsumo({ name: 'Filtro de aceite Serie D', partNumber: null, description: null })).toBe(
      'Filtro de aceite Serie D',
    );
  });

  it('suma el n° de parte del filtro', () => {
    expect(detalleInsumo({ name: 'Filtro de aceite Serie D', partNumber: ' 1R-0716 ', description: null })).toBe(
      'Filtro de aceite Serie D · N° parte 1R-0716',
    );
  });

  it('suma la descripción (nombre comercial del lubricante) y no la repite si es igual al nombre', () => {
    expect(detalleInsumo({ name: 'Aceite 15W40', partNumber: null, description: 'Shell Rimula R4 X' })).toBe(
      'Aceite 15W40 · Shell Rimula R4 X',
    );
    expect(detalleInsumo({ name: 'Aceite 15W40', partNumber: null, description: 'aceite 15w40' })).toBe('Aceite 15W40');
  });

  it('con todo: nombre, n° de parte y descripción', () => {
    expect(detalleInsumo({ name: 'Filtro de aire', partNumber: 'AF25557', description: 'Fleetguard' })).toBe(
      'Filtro de aire · N° parte AF25557 · Fleetguard',
    );
  });
});

describe('detalleInsumo en el selector del mantenedor', () => {
  it('se ve el n° de parte y se encuentra el filtro escribiéndolo', async () => {
    const { render, screen, fireEvent, waitFor, cleanup } = await import('@testing-library/react');
    const { SelectorBuscable } = await import('../terreno/ui');
    const opciones = [
      { valor: 'f', titulo: 'SUM-0025', detalle: detalleInsumo({ name: 'Filtro de aceite Serie D', partNumber: '1R-0716', description: null }) },
      { valor: 'a', titulo: 'SUM-0010', detalle: detalleInsumo({ name: 'Aceite 15W40', partNumber: null, description: 'Shell Rimula R4 X' }) },
    ];
    render(<SelectorBuscable etiqueta="Insumo" onChange={() => undefined} opciones={opciones} placeholder="Busca" valor="" />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir Insumo' }));
    await waitFor(() => expect(screen.getByRole('option', { name: /SUM-0025/ }).textContent).toContain('N° parte 1R-0716'));
    expect(screen.getByRole('option', { name: /SUM-0010/ }).textContent).toContain('Shell Rimula R4 X');

    fireEvent.change(screen.getByPlaceholderText('Busca'), { target: { value: '1r-0716' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: /SUM-0010/ })).toBeNull());
    expect(screen.getByRole('option', { name: /SUM-0025/ })).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('Busca'), { target: { value: 'rimula' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: /SUM-0025/ })).toBeNull());
    expect(screen.getByRole('option', { name: /SUM-0010/ })).toBeTruthy();
    cleanup();
  });
});
