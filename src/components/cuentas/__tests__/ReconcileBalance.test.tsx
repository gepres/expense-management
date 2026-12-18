import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountsService } from '@services/accounts';
import type { Account } from '@app-types';
import ReconcileBalance from '../ReconcileBalance';

vi.mock('@services/accounts', () => ({ AccountsService: { reconcile: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn() } }));

const account: Account = {
  id: 'one',
  userId: 'demo',
  currency: 'PEN',
  type: 'bank',
  name: 'Cuenta de prueba',
  bankBalance: 230.55,
  cashBalance: 75,
  status: 'active',
  initialBankBalance: 400,
  initialCashBalance: 90,
  includeInTotal: true,
  isDefault: true,
  createdAt: new Date(0),
  updatedAt: new Date(1),
};
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const input = (title: string, value: string) =>
  fireEvent.change(screen.getByLabelText(title), { target: { value } });

describe('Conciliar saldo', () => {
  beforeEach(() => {
    vi.mocked(AccountsService.reconcile).mockReset().mockResolvedValue(account);
  });

  it('deja ambos importes en cero solo al confirmar', async () => {
    render(<ReconcileBalance account={account} />);
    click(/Conciliar saldo de/);
    expect(screen.getByRole('button', { name: 'Revisar saldo' })).toBeDisabled();
    click('Dejar ambos en cero');
    click('Revisar saldo');
    expect(screen.getByText('PEN 305.55')).toBeInTheDocument();
    expect(screen.getByText(/Tus estadísticas de movimientos se conservan/)).toBeInTheDocument();
    expect(AccountsService.reconcile).not.toHaveBeenCalled();
    click('Confirmar saldo');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Confirmar saldo' })).toBeNull(),
    );
    expect(AccountsService.reconcile).toHaveBeenCalledExactlyOnceWith(account, '0.00', '0.00');
  });

  it('permite corregir solo el banco con coma decimal y conservar el bolsillo', async () => {
    render(<ReconcileBalance account={account} />);
    click(/Conciliar saldo de/);
    input('En cuenta', '425,9');
    click('Revisar saldo');
    click('Volver');
    expect(screen.getByLabelText('En cuenta')).toHaveValue('425,9');
    click('Revisar saldo');
    click('Confirmar saldo');
    await waitFor(() =>
      expect(AccountsService.reconcile).toHaveBeenCalledExactlyOnceWith(account, '425.90', '75.00'),
    );
  });

  it('un campo vacío, efectivo negativo o más de dos decimales nunca equivalen a cero', () => {
    render(<ReconcileBalance account={account} />);
    click(/Conciliar saldo de/);
    for (const amount of ['', '1,00.2', '2.999', '1e2', '-3', 'abc']) {
      input('Efectivo en bolsillo', amount);
      expect(screen.getByRole('button', { name: 'Revisar saldo' })).toBeDisabled();
    }
    click('Restablecer');
    expect(screen.getByLabelText('Efectivo en bolsillo')).toHaveValue('75.00');
    click('Cancelar');
    expect(AccountsService.reconcile).not.toHaveBeenCalled();
  });

  it('bloquea un saldo desactualizado y retoma los nuevos datos al volver a abrir', () => {
    const { rerender } = render(<ReconcileBalance account={account} />);
    click(/Conciliar saldo de/);
    click('Dejar ambos en cero');
    click('Revisar saldo');
    rerender(<ReconcileBalance account={{ ...account, bankBalance: 150 }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('El saldo cambió');
    expect(screen.getByRole('button', { name: 'Confirmar saldo' })).toBeDisabled();
    fireEvent.click(screen.getByText('Cerrar'));
    click(/Conciliar saldo de/);
    expect(screen.getByLabelText('En cuenta')).toHaveValue('150.00');
    expect(AccountsService.reconcile).not.toHaveBeenCalled();
  });

  it('muestra el error del servidor sin ocultar la revisión ni repetir la operación', async () => {
    vi.mocked(AccountsService.reconcile).mockRejectedValueOnce(
      new Error('Hay gastos pendientes de descontar.'),
    );
    render(<ReconcileBalance account={account} />);
    click(/Conciliar saldo de/);
    input('Efectivo en bolsillo', '0');
    click('Revisar saldo');
    click('Confirmar saldo');
    expect(await screen.findByRole('alert')).toHaveTextContent('Hay gastos pendientes');
    expect(AccountsService.reconcile).toHaveBeenCalledExactlyOnceWith(account, '230.55', '0.00');
  });

  it('no presenta la acción en una cuenta archivada', () => {
    render(<ReconcileBalance account={{ ...account, status: 'archived' }} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
