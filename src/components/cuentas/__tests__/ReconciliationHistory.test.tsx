import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, ReconciliationEntry } from '@app-types';
import { AccountsService } from '@services/accounts';
import ReconciliationHistory from '../ReconciliationHistory';
import ReconcileBalance, { ReconcilePocket } from '../ReconcileBalance';

vi.mock('@services/accounts', () => ({
  AccountsService: { listReconciliations: vi.fn(), reconcile: vi.fn() },
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn() } }));

const first: Account = {
  id: 'a',
  userId: 'demo',
  name: 'Principal',
  type: 'bank',
  currency: 'PEN',
  bankBalance: 140.25,
  cashBalance: 30,
  status: 'active',
  initialBankBalance: 100,
  initialCashBalance: 30,
  includeInTotal: true,
  isDefault: true,
  createdAt: new Date(0),
  updatedAt: new Date(1),
};
const second: Account = { ...first, id: 'b', name: 'Ahorro', cashBalance: 25, isDefault: false };
const last: ReconciliationEntry = {
  sequence: 2,
  currency: 'PEN',
  at: '2026-12-15T14:35:00.000Z',
  previousBank: 140.25,
  previousCash: 70,
  bank: 140.25,
  cash: 30,
};
const previous: ReconciliationEntry = {
  ...last,
  sequence: 1,
  at: '2026-10-12T15:13:00.000Z',
  previousBank: 150,
  cash: 70,
};
const list = vi.mocked(AccountsService.listReconciliations);
const reconcile = vi.mocked(AccountsService.reconcile);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => {
  list.mockReset();
  reconcile.mockReset().mockResolvedValue(first);
});

describe('Historial de conciliaciones por cuenta', () => {
  it('abre las tres acciones como diálogos y devuelve el foco al cerrarlas', async () => {
    list.mockResolvedValue({ items: [], nextBefore: null });
    render(
      <>
        <ReconcileBalance account={first} grouped />
        <ReconcilePocket accounts={[first]} grouped />
        <ReconciliationHistory account={first} />
      </>,
    );
    for (const label of ['Conciliar saldo', 'Conciliar bolsillo', 'Historial de conciliaciones']) {
      const trigger = screen.getByRole('button', { name: new RegExp(label) });
      trigger.focus();
      fireEvent.click(trigger);
      expect(screen.getByRole('dialog', { name: label })).toHaveFocus();
      if (label.includes('Historial')) await screen.findByText(/Aún no has conciliado/);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(trigger).toHaveFocus();
    }
    expect(reconcile).not.toHaveBeenCalled();
  });

  it('carga al abrir, detalla efectivo y banco y permite consultar páginas antiguas', async () => {
    list
      .mockResolvedValueOnce({ items: [last], nextBefore: 2 })
      .mockResolvedValueOnce({ items: [previous], nextBefore: null });
    render(<ReconciliationHistory account={{ ...first, reconciliation: last }} />);
    expect(list).not.toHaveBeenCalled();
    click(/Historial de conciliaciones/);
    await screen.findByText('Solo bolsillo');
    expect(list).toHaveBeenCalledWith('a', undefined);
    const table = within(screen.getByRole('table'));
    expect(table.getAllByText('PEN 140.25')).toHaveLength(2);
    expect(table.getByText('PEN 70.00')).toBeInTheDocument();
    expect(table.getByText('PEN 30.00')).toBeInTheDocument();
    expect(screen.getByText(/Diferencia total · PEN -40.00/)).toBeInTheDocument();
    click('Ver conciliaciones anteriores');
    await screen.findByText('Solo cuenta');
    expect(list).toHaveBeenLastCalledWith('a', 2);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByText('Ver conciliaciones anteriores')).toBeNull();
    expect(reconcile).not.toHaveBeenCalled();
    click('Cerrar historial');
    expect(screen.queryByRole('table')).toBeNull();
  });
  it('permite reintentar en una cuenta archivada y distingue un historial vacío', async () => {
    list
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [], nextBefore: null });
    render(<ReconciliationHistory account={{ ...first, status: 'archived' }} />);
    click(/Historial de conciliaciones/);
    await screen.findByRole('alert');
    click('Reintentar');
    expect(await screen.findByText(/Aún no has conciliado/)).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });
  it('actualiza la lista si llega una nueva referencia y descarta la respuesta anterior', async () => {
    let resolveOld!: (page: { items: ReconciliationEntry[]; nextBefore: null }) => void;
    list
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
      )
      .mockResolvedValueOnce({ items: [last], nextBefore: null });
    const { rerender } = render(<ReconciliationHistory account={first} />);
    click(/Historial de conciliaciones/);
    rerender(<ReconciliationHistory account={{ ...first, reconciliation: last }} />);
    await screen.findByText('Solo bolsillo');
    resolveOld({ items: [previous], nextBefore: null });
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1));
    expect(screen.queryByText('Solo cuenta')).toBeNull();
  });
});

describe('Bolsillo', () => {
  it('deja a cero solo el efectivo tras revisión y fija el banco', async () => {
    render(<ReconcilePocket accounts={[first]} />);
    click('Conciliar bolsillo');
    expect(screen.queryByLabelText('En cuenta')).toBeNull();
    expect(screen.getByText('Saldo bancario sin cambios · PEN 140.25')).toBeInTheDocument();
    const input = screen.getByLabelText('Efectivo en bolsillo');
    fireEvent.change(input, { target: { value: '-1' } });
    expect(screen.getByRole('button', { name: 'Revisar efectivo' })).toBeDisabled();
    click('Dejar bolsillo en cero');
    click('Revisar efectivo');
    expect(reconcile).not.toHaveBeenCalled();
    expect(screen.getByText('PEN -30.00', { exact: false })).toBeInTheDocument();
    click('Confirmar efectivo');
    await waitFor(() => expect(screen.queryByRole('table')).toBeNull());
    expect(reconcile).toHaveBeenCalledExactlyOnceWith(first, '140.25', '0.00', 'cash');
  });
  it('elige cuenta y proyecta solo el efectivo en la misma moneda en el inicio', async () => {
    const usd = { ...first, currency: 'USD', id: 'usd', name: 'Viajes', cashBalance: 99 };
    const archived = { ...second, id: 'c', name: 'Antigua', status: 'archived' as const };
    render(<ReconcilePocket accounts={[first, second, usd, archived]} />);
    click('Conciliar bolsillo');
    expect(screen.queryByText('Antigua')).toBeNull();
    click(/Ahorro/);
    fireEvent.change(screen.getByLabelText('Efectivo en bolsillo'), { target: { value: '14,80' } });
    expect(screen.getByText(/PEN 55.00 → PEN 44.80/)).toBeInTheDocument();
    click('Revisar efectivo');
    click('Confirmar efectivo');
    await waitFor(() => expect(screen.queryByRole('table')).toBeNull());
    expect(reconcile).toHaveBeenCalledExactlyOnceWith(second, '140.25', '14.80', 'cash');
  });
  it('no pisa un cambio del banco mientras se confirma efectivo', () => {
    const { rerender } = render(<ReconcilePocket accounts={[first]} />);
    click('Conciliar bolsillo');
    click('Dejar bolsillo en cero');
    click('Revisar efectivo');
    rerender(<ReconcilePocket accounts={[{ ...first, bankBalance: 120 }]} />);
    expect(screen.getByRole('button', { name: 'Confirmar efectivo' })).toBeDisabled();
    expect(reconcile).not.toHaveBeenCalled();
  });
});
