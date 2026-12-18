import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WhatsAppFeedbackTab from '../WhatsAppFeedbackTab';

const listen = vi.fn();
const stop = vi.fn();
const save = vi.fn();
const reportError = vi.fn();

vi.mock('@services/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: object, name: string) => name,
  orderBy: vi.fn(),
  limit: vi.fn(),
  query: (name: string) => name,
  doc: (_db: object, name: string, id: string) => [name, id].join('/'),
  onSnapshot: (...args: unknown[]) => listen(...args),
  updateDoc: (...args: unknown[]) => save(...args),
}));
vi.mock('react-hot-toast', () => ({ default: { error: (text: string) => reportError(text) } }));

function showSuggestion() {
  const view = render(<WhatsAppFeedbackTab />);
  const report = {
    id: 'wa_a2b34567ef890',
    data: () => ({ body: 'Filtrar por tienda', status: 'open' }),
  };
  act(() => listen.mock.calls[0][1]({ docs: [report] }));
  return view;
}

describe('Bandeja de sugerencias de WhatsApp', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listen.mockReturnValue(stop);
  });

  it('muestra el código entregado por el bot y cambia únicamente el estado', () => {
    const view = showSuggestion();
    expect(listen.mock.calls[0][0]).toBe('whatsapp_feedback');
    expect(screen.getByText('Filtrar por tienda')).toBeTruthy();
    const status = screen.getByLabelText('Estado de la sugerencia A2B34567');
    fireEvent.change(status, { target: { value: 'reviewing' } });
    expect(save).toHaveBeenCalledWith('whatsapp_feedback/wa_a2b34567ef890', { status: 'reviewing' });
    view.unmount();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('avisa cuando falla la actualización', async () => {
    save.mockRejectedValueOnce(new Error('Sin permiso'));
    showSuggestion();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'resolved' } });
    await waitFor(() => expect(reportError).toHaveBeenCalledWith(expect.stringMatching(/guardar el estado/)));
  });

  it('distingue una bandeja vacía de la falta de permisos', () => {
    render(<WhatsAppFeedbackTab />);
    const [, next, error] = listen.mock.calls[0];
    act(() => next({ docs: [] }));
    expect(screen.getByText('Aún no hay sugerencias.')).toBeTruthy();
    act(() => error());
    expect(screen.getByRole('alert').textContent).toContain('administrador');
    expect(screen.queryByText('Aún no hay sugerencias.')).toBeNull();
  });
});
