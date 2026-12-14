import { afterEach, describe, expect, it, vi } from 'vitest';

import { pedirEnvioEnSegundoPlano } from './background-sync-register';

function conServiceWorker(registro: unknown): void {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: vi.fn(async () => registro) },
  });
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('pedirEnvioEnSegundoPlano', () => {
  it('registra el tag de la cola cuando el navegador tiene Background Sync', async () => {
    const register = vi.fn(async () => undefined);
    conServiceWorker({ sync: { register } });

    await pedirEnvioEnSegundoPlano();

    expect(register).toHaveBeenCalledWith('smi-outbox');
  });

  it('sin Background Sync (iPhone) no hace nada y no lanza', async () => {
    conServiceWorker({});
    await expect(pedirEnvioEnSegundoPlano()).resolves.toBeUndefined();
  });

  it('si el registro falla (sin permiso), no lanza', async () => {
    conServiceWorker({ sync: { register: vi.fn(async () => Promise.reject(new Error('NotAllowedError'))) } });
    await expect(pedirEnvioEnSegundoPlano()).resolves.toBeUndefined();
  });

  it('sin Service Worker registrado, no hace nada', async () => {
    conServiceWorker(undefined);
    await expect(pedirEnvioEnSegundoPlano()).resolves.toBeUndefined();
  });
});
