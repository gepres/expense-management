import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import toast from 'react-hot-toast';
import ShoppingListDetail from '../ShoppingListDetail';
import { ShoppingListService } from '../../../services/shopping-list';

const mocks = vi.hoisted(() => ({
  crear: vi.fn(),
  categories: [] as { id: string; nombre: string; subcategorias: { id: string; nombre: string }[] }[],
}));

vi.mock('@context/ConfigContext', () => ({
  useConfig: () => ({
    categories: mocks.categories,
    getSubcategories: (id: string) => mocks.categories.find(c => c.id === id)?.subcategorias ?? [],
    paymentMethods: [{ id: 'yape', nombre: 'Yape' }],
    currencies: [{ id: 'PEN', simbolo: 'S/', codigoISO: 'PEN' }],
    getCurrencySymbol: () => 'S/',
  }),
}));
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ usuario: { id: 'u1' } }) }));
vi.mock('@context/AccountsContext', () => {
  const cuenta = { id: 'a1', name: 'Principal', currency: 'PEN' };
  const activeAccounts = [cuenta];
  return { useAccountsContext: () => ({ activeAccounts, defaultAccount: cuenta }) };
});
vi.mock('@hooks/useGastos', () => ({ useGastos: () => ({ crear: mocks.crear }) }));
vi.mock('@components/cuentas/SelectorCuenta', () => ({ default: () => null }));
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

function openList(category?: string) {
  const { id } = ShoppingListService.createList({ name: 'Mercado' });
  ShoppingListService.addItem(id, { name: 'Pan', amount: 5 });
  const [item] = ShoppingListService.getList(id)!.items;
  ShoppingListService.updateItem(id, item.id, { checked: true });
  ShoppingListService.updateList(id, { category, accountId: 'a1' });
  render(
    <MemoryRouter initialEntries={['/compras/' + id]}>
      <Routes>
        <Route path="/compras/:id" element={<ShoppingListDetail />} />
        <Route path="/gastos" element={<p>Gastos</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return id;
}

describe('Categoría de la lista de compras', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.crear.mockResolvedValue({ id: 'g1' });
    mocks.categories = [
      { id: 'alimentacion', nombre: 'Alimentos', subcategorias: [{ id: 'calle', nombre: 'Comida callejera' }] },
      { id: 'salud', nombre: 'Salud', subcategorias: [{ id: 'farmacia', nombre: 'Farmacia' }] },
    ];
  });
  afterEach(() => vi.clearAllMocks());

  it('guarda el ID y conserva la selección si luego se cambia el nombre', () => {
    const id = openList();
    fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'salud' } });
    expect(ShoppingListService.getList(id)?.category).toBe('salud');

    mocks.categories = [{ ...mocks.categories[1], nombre: 'Bienestar' }];
    fireEvent.change(screen.getByLabelText('Subcategoría'), { target: { value: 'farmacia' } });
    expect(screen.getByLabelText('Categoría')).toHaveDisplayValue('Bienestar');
    expect(ShoppingListService.getList(id)).toMatchObject({ category: 'salud', subcategory: 'farmacia' });
  });

  it.each([['ID', 'salud'], ['nombre, como en las listas antiguas', 'Salud']])(
    'crea el gasto con el ID si la lista guardó el %s', async (_caso, category) => {
      const id = openList(category);
      expect(screen.getByLabelText('Categoría')).toHaveDisplayValue('Salud');
      fireEvent.click(screen.getByRole('button', { name: /Guardar como Gasto/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Sí, terminar' }));
      await screen.findByText('Gastos');
      expect(mocks.crear).toHaveBeenCalledWith(expect.objectContaining({ categoria: 'salud', shoppingListId: id }));
      expect(ShoppingListService.getList(id)?.status).toBe('archived');
    },
  );

  it('pide elegir la categoría si el nombre guardado ya no existe', async () => {
    const id = openList('Comida');
    fireEvent.click(screen.getByRole('button', { name: /Guardar como Gasto/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Elígela de nuevo')));
    expect(mocks.crear).not.toHaveBeenCalled();
    expect(ShoppingListService.getList(id)?.status).not.toBe('archived');
  });
});
