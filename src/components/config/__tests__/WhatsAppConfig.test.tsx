import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import WhatsAppConfig from '../WhatsAppConfig';

const refresh = vi.fn();
const fetchMock = vi.fn();
const listen = vi.fn();
const stop = vi.fn();
const usuario: { id: string; whatsappPhone?: string } = { id: 'uid' };

vi.mock('@context/AuthContext', () => ({
  useAuth: () => ({ usuario, actualizarUsuario: refresh, isPro: true }),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@services/firebase', () => ({
  db: {},
  auth: { currentUser: { getIdToken: async () => 'mock-token' } },
}));
vi.mock('firebase/firestore', () => ({
  doc: () => 'users/uid',
  onSnapshot: (...args: unknown[]) => listen(...args),
}));
vi.mock('@components/common/Modal', () => ({
  default: ({ isOpen, children, footer }: { isOpen: boolean; children: React.ReactNode; footer: React.ReactNode }) =>
    isOpen ? <div>{children}{footer}</div> : null,
  ModalFooterActions: ({ onConfirm, confirmText }: { onConfirm: () => void; confirmText: string }) =>
    <button onClick={onConfirm}>{confirmText}</button>,
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

describe('WhatsApp en configuración', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_WHATSAPP_BOT_NUMBER', '+15550100001');
    vi.stubEnv('VITE_TWILIO_SANDBOX_KEYWORD', 'sandbox');
    listen.mockReturnValue(stop);
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    usuario.id = 'uid';
    delete usuario.whatsappPhone;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('abre el bot nuevo sin pedir otro código a un usuario que ya vinculó su teléfono', () => {
    usuario.whatsappPhone = '+51999999999';
    render(<WhatsAppConfig />);
    expect(screen.getByText('WhatsApp Vinculado')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Abrir WhatsApp' }).getAttribute('href'))
      .toBe('https://wa.me/15550100001?text=ayuda');
    expect(screen.queryByRole('button', { name: 'Vincular WhatsApp' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('espera la confirmación en Firestore y abre el chat del bot con el código de un solo uso', async () => {
    const linkCode = 'ab'.repeat(16);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ pending: true, linkCode, expiresAt: new Date(Date.now() + 600000).toISOString() }),
    });
    render(<WhatsAppConfig />);
    fireEvent.click(screen.getByRole('button', { name: /Cómo usar el bot/ }));
    expect(screen.queryByText('join sandbox')).toBeNull();
    fireEvent.change(screen.getByLabelText('Tu número de WhatsApp'), { target: { value: '+51 999 999 999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vincular WhatsApp' }));
    const link = await screen.findByRole('link', { name: 'Enviar código por WhatsApp' });
    const url = new URL(link.getAttribute('href')!);
    expect(url.origin + url.pathname).toBe('https://wa.me/15550100001');
    expect(url.searchParams.get('text')).toBe('¡Hola, Gepres Design! Quiero conectar mi WhatsApp a Gastos para registrar mis movimientos.\n\nCódigo de vinculación: '+linkCode);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/whatsapp\/meta\/link$/);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ phoneNumber: '+51999999999', provider: 'meta' });
    await waitFor(() => expect(listen).toHaveBeenCalledOnce());
    expect(refresh).not.toHaveBeenCalled();
    expect(listen.mock.calls[0][1]).toEqual({ includeMetadataChanges: true });
    const snapshot = listen.mock.calls[0][2];
    act(() => snapshot({ metadata: { fromCache: true }, data: () => ({ whatsappMetaPhone: '+51999999999' }) }));
    act(() => snapshot({ metadata: { fromCache: false }, data: () => ({ whatsappMetaPhone: '+51999999998' }) }));
    expect(refresh).not.toHaveBeenCalled();
    act(() => snapshot({ metadata: { fromCache: false }, data: () => ({ whatsappMetaPhone: '+51999999999' }) }));
    expect(refresh).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem('gastos:whatsapp:pending:uid')).toBeNull();
  });

  it('tras recargar conserva el número y la escucha sin guardar ni renovar el código', async () => {
    const expiresAt = Date.now() + 580000;
    const linkCode = 'de'.repeat(16);
    fetchMock.mockResolvedValueOnce({
      ok: true, json: async () => ({ pending: true, linkCode, expiresAt: new Date(expiresAt).toISOString() }),
    });
    const first = render(<WhatsAppConfig />);
    fireEvent.change(screen.getByLabelText('Tu número de WhatsApp'), { target: { value: '+51 999 999 999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vincular WhatsApp' }));
    await screen.findByRole('link', { name: 'Enviar código por WhatsApp' });
    first.unmount();
    const key = 'gastos:whatsapp:pending:uid';
    expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual({ phone: '+51999999999', expiresAt });
    render(<WhatsAppConfig />);
    expect(screen.getByLabelText('Tu número de WhatsApp')).toHaveValue('+51999999999');
    expect(screen.getByText('Confirmación pendiente')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Generar otro código' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Enviar código por WhatsApp' })).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(listen).toHaveBeenCalledTimes(2);
    act(() => listen.mock.calls[1][2]({
      metadata: { fromCache: false }, data: () => ({ whatsappMetaPhone: '+51999999999' }),
    }));
    expect(refresh).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it('descarta solicitudes caducadas y separa los teléfonos de distintas cuentas', () => {
    const key = 'gastos:whatsapp:pending:uid';
    const phone = '+51999999999';
    sessionStorage.setItem(key, JSON.stringify({ phone, expiresAt: Date.now() - 1000 }));
    const view = render(<WhatsAppConfig />);
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(listen).not.toHaveBeenCalled();
    view.unmount();
    sessionStorage.setItem(key, JSON.stringify({ phone, expiresAt: Date.now() + 100000 }));
    const active = render(<WhatsAppConfig />);
    expect(screen.getByLabelText('Tu número de WhatsApp')).toHaveValue(phone);
    usuario.id = 'other';
    active.rerender(<WhatsAppConfig />);
    expect(screen.getByLabelText('Tu número de WhatsApp')).toHaveValue('+51');
    expect(screen.queryByText('Confirmación pendiente')).toBeNull();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('identifica a Gepres Design y explica movimientos y sugerencias', () => {
    render(<WhatsAppConfig />);
    expect(screen.getByText('Gepres Design en WhatsApp')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Cómo usar el bot/ }));
    expect(screen.getByText('abonar 100 al bolsillo')).toBeTruthy();
    expect(screen.getByText(/03-11-26 a las 8:14pm/)).toBeTruthy();
    expect(screen.getByText(/solo cambia el registro/i)).toBeTruthy();
    expect(screen.getByText(/antes de compartirla con el equipo/)).toBeTruthy();
  });

  it('explica la baja y espera confirmación antes de desvincular de Meta', async () => {
    usuario.whatsappPhone = '+51999999999';
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({farewellQueued:true}) });
    render(<WhatsAppConfig />);
    fireEvent.click(screen.getByRole('button', { name: 'Desvincular WhatsApp' }));
    expect(screen.getByText(/Conservas tus gastos/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Desconectar de Gastos' }));
    });
    expect(refresh).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/whatsapp\/meta\/unlink$/);
  });

  it('evita vincular el propio número del bot', () => {
    render(<WhatsAppConfig />);
    fireEvent.change(screen.getByLabelText('Tu número de WhatsApp'), { target: { value: '+15550100001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vincular WhatsApp' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('mantiene las instrucciones del sandbox cuando no hay línea de Meta', () => {
    vi.stubEnv('VITE_WHATSAPP_BOT_NUMBER', '');
    render(<WhatsAppConfig />);
    fireEvent.click(screen.getByRole('button', { name: /Cómo usar el bot/ }));
    expect(screen.getByText('join sandbox')).toBeTruthy();
  });
});
