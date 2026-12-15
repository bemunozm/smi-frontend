import { describe, expect, it } from 'vitest';

import { ADBLUE_AVISO_BIDONES, adBlueIncompleto, avisoAdBlueBidones, validarAdBlue } from './adblue';

describe('validarAdBlue', () => {
  it('sin AdBlue no hay nada que validar', () => {
    expect(validarAdBlue(false, 99999, true)).toEqual({ litros: null, error: null, aviso: null });
  });

  it('con AdBlue sin litros: no hay error hasta que se toca el campo', () => {
    expect(validarAdBlue(true, null, false).error).toBeNull();
    expect(validarAdBlue(true, null, true).error).toMatch(/litros/);
    expect(validarAdBlue(true, 0, true).error).toMatch(/litros/);
    expect(validarAdBlue(true, -3, true).error).toMatch(/litros/);
  });

  it('sobre 1000 L es un error; 1000 justo es válido', () => {
    expect(validarAdBlue(true, 1000.5, true).error).toMatch(/1000/);
    expect(validarAdBlue(true, 1000, true)).toMatchObject({ litros: 1000, error: null });
  });

  it('hasta 30 L sin aviso; más de 30 L avisa sin error', () => {
    expect(validarAdBlue(true, 30, true)).toEqual({ litros: 30, error: null, aviso: null });
    const grande = validarAdBlue(true, 30.5, true);
    expect(grande.error).toBeNull();
    expect(grande.litros).toBe(30.5);
    expect(grande.aviso).toBe('Es más de lo que cabe en un estanque de 30 L: revisa el dato.');
  });

  it('pide los litros con el texto de Registro de equipo', () => {
    expect(validarAdBlue(true, null, true).error).toBe('Indica cuántos litros de AdBlue se cargaron.');
  });
});

describe('avisoAdBlueBidones', () => {
  it('avisa solo entre 0 (exclusivo) y 5 (exclusivo)', () => {
    expect(avisoAdBlueBidones(1)).toBe(ADBLUE_AVISO_BIDONES);
    expect(avisoAdBlueBidones(4.9)).toBe(ADBLUE_AVISO_BIDONES);
    expect(avisoAdBlueBidones(5)).toBeNull();
    expect(avisoAdBlueBidones(10)).toBeNull();
    expect(avisoAdBlueBidones(0)).toBeNull();
    expect(avisoAdBlueBidones(null)).toBeNull();
    expect(avisoAdBlueBidones(Number.NaN)).toBeNull();
  });

  it('validarAdBlue lo devuelve como aviso sin error y litros intactos', () => {
    expect(validarAdBlue(true, 1, true)).toEqual({ litros: 1, error: null, aviso: ADBLUE_AVISO_BIDONES });
    expect(validarAdBlue(true, 10, true).aviso).toBeNull();
  });
});

describe('adBlueIncompleto', () => {
  it('solo cuenta cuando se marcó AdBlue y los litros no sirven', () => {
    expect(adBlueIncompleto(false, null)).toBe(false);
    expect(adBlueIncompleto(true, null)).toBe(true);
    expect(adBlueIncompleto(true, 0)).toBe(true);
    expect(adBlueIncompleto(true, 1001)).toBe(true);
    expect(adBlueIncompleto(true, 12)).toBe(false);
  });
});
