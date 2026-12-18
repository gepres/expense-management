import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProgramadosStatus from '../ProgramadosStatus';

const listen = vi.fn();
const stop = vi.fn();
vi.mock('@services/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: object, path: string, id: string) => path + '/' + id,
  onSnapshot: (...args: unknown[]) => listen(...args),
}));

function update(reintento = 0) {
  const end = Date.now();
  act(() => listen.mock.calls[0][1]({ data: () => ({
    fin: { toMillis: () => end }, reintento, errores: 0, pausada: 0, exitosa: 0, saldo_insuficiente: 0,
  }) }));
}

describe('Control de los ciclos de programados', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    listen.mockReturnValue(stop);
  });
  afterEach(() => vi.useRealTimers());

  it('distingue un ciclo vacío de la ausencia de ejecuciones y se recupera en vivo', () => {
    const view = render(<ProgramadosStatus showDetails />);
    expect(listen.mock.calls[0][0]).toBe('programadosControl/ultimoCiclo');
    update();
    expect(screen.getByRole('status').textContent).toContain('Ejecutadas 0');
    act(() => { vi.advanceTimersByTime(60 * 60 * 1000); });
    expect(screen.getByRole('alert').textContent).toContain('una hora');
    expect(screen.getByRole('alert').textContent).toContain('Google Cloud Scheduler');
    update();
    expect(screen.queryByRole('alert')).toBeNull();
    view.unmount();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('avisa de reintentos fuera de Diagnóstico', () => {
    render(<ProgramadosStatus showDetails={false} />);
    update();
    expect(screen.queryByRole('status')).toBeNull();
    update(1);
    expect(screen.getByRole('alert').textContent).toContain('Reintentos 1');
  });

  it('no presenta un error de lectura como un ciclo correcto', () => {
    render(<ProgramadosStatus showDetails />);
    act(() => listen.mock.calls[0][2]());
    expect(screen.getByRole('alert').textContent).toContain('No se pudo verificar');
  });
});
