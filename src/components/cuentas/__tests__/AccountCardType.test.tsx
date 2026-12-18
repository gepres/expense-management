import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FormularioCuenta from '../FormularioCuenta';

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  params: {} as { id?: string },
  accounts: {
    obtenerPorId: vi.fn(), crear: vi.fn(), actualizar: vi.fn(),
    accounts: [], estado: { estado: 'success' },
  },
}));
vi.mock('react-router-dom', () => ({
  useNavigate: () => mocks.navigate, useParams: () => mocks.params,
}));
vi.mock('@context/AccountsContext', () => ({ useAccountsContext: () => mocks.accounts }));
vi.mock('@context/ConfigContext', () => ({ useConfig: () => ({ currencies: [] }) }));
vi.mock('@context/ThemeContext', () => ({ useTheme: () => ({ temaEfectivo: 'light' }) }));
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ usuario: { id: 'test' } }) }));

const card = () => screen.getByLabelText('Tipo de tarjeta (opcional)');
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Modalidad de tarjeta', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete mocks.params.id;
    mocks.accounts.crear.mockResolvedValue({ id: 'a' });
    mocks.accounts.actualizar.mockResolvedValue({ id: 'a' });
  });

  it('es opcional y solo aparece en Banco y Tarjeta, con ayuda asociada', () => {
    render(<FormularioCuenta />);
    expect(card()).toHaveValue('');
    expect(card()).toHaveAccessibleDescription(/Débito.*Crédito.*WhatsApp/);
    for (const type of ['wallet', 'savings', 'other']) {
      change('Tipo de cuenta', type);
      expect(screen.queryByLabelText('Tipo de tarjeta (opcional)')).toBeNull();
    }
    change('Tipo de cuenta', 'card');
    expect(card()).toHaveValue('');
  });

  it('muestra la ayuda solo al pedirla, sin enviar el formulario ni cambiar la modalidad', async () => {
    const user = userEvent.setup();
    render(<FormularioCuenta />);
    const help = screen.getByRole('button', { name: 'Ayuda para Tipo de tarjeta' });
    const tip = () => screen.queryByRole('tooltip');
    expect(tip()).toBeNull();
    expect(help).toHaveAccessibleDescription(/Débito.*Crédito.*WhatsApp/);
    await user.hover(help);
    expect(tip()).toHaveTextContent(/Opcional.*Débito.*Crédito.*WhatsApp.*«tarjeta»/);
    await user.unhover(help);
    expect(tip()).toBeNull();
    await user.click(help);
    await user.unhover(help);
    expect(tip()).toBeVisible();
    await user.click(help);
    expect(tip()).toBeNull();
    await user.click(help);
    await user.click(screen.getByText('Datos básicos'));
    expect(tip()).toBeNull();
    expect(card()).toHaveValue('');
    expect(mocks.accounts.crear).not.toHaveBeenCalled();
  });

  it('permite leer la ayuda con Tab y cerrarla con Escape sin perder el foco', async () => {
    const user = userEvent.setup();
    render(<FormularioCuenta />);
    screen.getByLabelText('Tipo de cuenta').focus();
    await user.tab();
    expect(screen.getByRole('tooltip')).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ayuda para Tipo de tarjeta' })).toHaveFocus();
    await user.tab();
    expect(card()).toHaveFocus();
  });

  it('crea un banco de crédito sin exigir los datos físicos de la tarjeta', async () => {
    render(<FormularioCuenta />);
    fireEvent.change(screen.getByPlaceholderText(/BCP Soles/), { target: { value: 'Banco' } });
    change('Tipo de tarjeta (opcional)', 'credit');
    change('Límite de crédito', '1200.50');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    await waitFor(() => expect(mocks.accounts.crear).toHaveBeenCalledWith(expect.objectContaining({
      type: 'bank', cardType: 'credit', creditLimit: 1200.5,
    })));
  });

  it('edita crédito a débito sin enviar saldos y permite quitar la modalidad', async () => {
    mocks.params.id = 'a';
    mocks.accounts.obtenerPorId.mockReturnValue({
      id: 'a', type: 'card', name: 'Visa', currency: 'PEN', cardType: 'credit', creditLimit: 100,
      initialBankBalance: 100, initialCashBalance: 0, isDefault: true, includeInTotal: true,
    });
    render(<FormularioCuenta />);
    expect(card()).toHaveValue('credit');
    change('Tipo de tarjeta (opcional)', 'debit');
    expect(screen.queryByLabelText('Límite de crédito')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(mocks.accounts.actualizar).toHaveBeenCalledOnce());
    const patch = mocks.accounts.actualizar.mock.calls[0][1];
    expect(patch).toMatchObject({ cardType: 'debit', creditLimit: null });
    expect(patch).not.toHaveProperty('bankBalance');
    expect(patch).not.toHaveProperty('initialBankBalance');
    change('Tipo de tarjeta (opcional)', '');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(mocks.accounts.actualizar).toHaveBeenLastCalledWith(
      'a', expect.objectContaining({ cardType: null }),
    ));
  });
});
