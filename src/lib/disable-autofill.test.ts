import { afterEach, describe, expect, it } from 'vitest';

import { disableBrowserAutofill } from './disable-autofill';

let stop: (() => void) | null = null;

afterEach(() => {
  stop?.();
  stop = null;
  document.body.innerHTML = '';
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('disableBrowserAutofill', () => {
  it('apaga las sugerencias en los campos que ya están', () => {
    document.body.innerHTML = '<input id="a" /><textarea id="b"></textarea>';
    stop = disableBrowserAutofill();
    expect(document.getElementById('a')?.getAttribute('autocomplete')).toBe('off');
    expect(document.getElementById('b')?.getAttribute('autocomplete')).toBe('off');
  });

  it('respeta los campos que piden sus sugerencias (login)', () => {
    document.body.innerHTML = '<input id="mail" autocomplete="email" /><input id="pass" autocomplete="current-password" />';
    stop = disableBrowserAutofill();
    expect(document.getElementById('mail')?.getAttribute('autocomplete')).toBe('email');
    expect(document.getElementById('pass')?.getAttribute('autocomplete')).toBe('current-password');
  });

  it('marca también los campos que aparecen después (un modal que se abre)', async () => {
    stop = disableBrowserAutofill();
    const modal = document.createElement('div');
    modal.innerHTML = '<label>Horómetro final<input id="horometro" inputmode="decimal" /></label>';
    document.body.appendChild(modal);
    const suelto = document.createElement('input');
    suelto.id = 'suelto';
    document.body.appendChild(suelto);
    await flush();
    expect(document.getElementById('horometro')?.getAttribute('autocomplete')).toBe('off');
    expect(document.getElementById('suelto')?.getAttribute('autocomplete')).toBe('off');
  });
});
