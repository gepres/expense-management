import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import CategoriasConfig from '../CategoriasConfig';

vi.mock('@context/ConfigContext', () => {
  const reloadCategories = vi.fn();
  return { useConfig: () => ({ reloadCategories }) };
});
vi.mock('emoji-picker-react', () => ({ default: () => null, Theme: {} }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const category = {
  id: 'alimentacion',
  nombre: 'Alimentación',
  isDefault: true,
  subcategorias: [{ id: 'calle', nombre: 'Comida callejera', suggestions_ideas: ['PFC'] }],
};
const requests: { path: string; body: unknown }[] = [];
let status = 200;

async function openCategory() {
  render(<CategoriasConfig />);
  fireEvent.click(await screen.findByRole('button', { name: 'Editar categoría Alimentación' }));
}

function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Guardar Cambios' }));
}

async function closed() {
  await waitFor(() => expect(screen.queryByText('Editar Categoría')).not.toBeInTheDocument());
}

describe('Edición de categorías personales', () => {
  beforeEach(() => {
    requests.length = 0;
    status = 200;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'PATCH') {
        requests.push({ path: new URL(url, 'http://localhost').pathname, body: JSON.parse(String(init.body)) });
        return Response.json(category, { status });
      }
      return Response.json([category, { id: 'otra', nombre: 'Otra', isDefault: false }]);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('solo envía el campo modificado y mantiene la protección de borrado', async () => {
    await openCategory();
    expect(screen.queryByLabelText('Eliminar categoría Alimentación')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Eliminar categoría Otra')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Ej: Alimentación'), { target: { value: ' Alimentos ' } });
    save();
    await closed();
    expect(requests).toEqual([{ path: '/api/categories/alimentacion', body: { nombre: 'Alimentos' } }]);
  });

  it('cierra sin PATCH si no hubo cambios', async () => {
    await openCategory();
    save();
    await closed();
    expect(requests).toHaveLength(0);
  });

  it('vacía la última sugerencia y evita un segundo PATCH al guardar la categoría', async () => {
    await openCategory();
    fireEvent.click(screen.getByLabelText('Editar subcategoría Comida callejera'));
    fireEvent.click(screen.getByLabelText('Quitar sugerencia PFC'));
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => expect(screen.queryByText('Editar Subcategoría')).not.toBeInTheDocument());
    save();
    await closed();
    expect(requests).toEqual([{
      path: '/api/categories/alimentacion/subcategories/calle',
      body: { nombre: 'Comida callejera', descripcion: '', suggestions_ideas: [] },
    }]);
  });

  it('conserva la sugerencia escrita cuando se usa directamente Guardar Cambios', async () => {
    await openCategory();
    fireEvent.click(screen.getByLabelText('Editar subcategoría Comida callejera'));
    fireEvent.change(screen.getByPlaceholderText('Agregar sugerencia...'), { target: { value: 'anticucho' } });
    save();
    await closed();
    expect(requests).toEqual([{
      path: '/api/categories/alimentacion/subcategories/calle',
      body: { nombre: 'Comida callejera', descripcion: '', suggestions_ideas: ['PFC', 'anticucho'] },
    }]);
  });

  it('separa ambas ediciones y no sobrescribe las sugerencias desde la categoría', async () => {
    await openCategory();
    fireEvent.change(screen.getByPlaceholderText('Ej: Alimentación'), { target: { value: 'Alimentos' } });
    fireEvent.click(screen.getByLabelText('Editar subcategoría Comida callejera'));
    fireEvent.change(screen.getByPlaceholderText('Agregar sugerencia...'), { target: { value: 'anticucho' } });
    save();
    await closed();
    expect(requests).toEqual([
      {
        path: '/api/categories/alimentacion/subcategories/calle',
        body: { nombre: 'Comida callejera', descripcion: '', suggestions_ideas: ['PFC', 'anticucho'] },
      },
      { path: '/api/categories/alimentacion', body: { nombre: 'Alimentos' } },
    ]);
  });

  it('descarta el borrador de una subcategoría eliminada al guardar', async () => {
    await openCategory();
    fireEvent.click(screen.getByLabelText('Editar subcategoría Comida callejera'));
    fireEvent.click(screen.getByLabelText('Quitar sugerencia PFC'));
    fireEvent.click(screen.getByLabelText('Eliminar subcategoría Comida callejera'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(screen.queryByText('¿Eliminar subcategoría?')).not.toBeInTheDocument());
    save();
    await closed();
    expect(requests).toHaveLength(0);
  });

  it('mantiene el formulario abierto si la subcategoría falla y no envía cambios parciales del padre', async () => {
    await openCategory();
    status = 400;
    fireEvent.change(screen.getByPlaceholderText('Ej: Alimentación'), { target: { value: 'Alimentos' } });
    fireEvent.click(screen.getByLabelText('Editar subcategoría Comida callejera'));
    fireEvent.click(screen.getByLabelText('Quitar sugerencia PFC'));
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Error al guardar subcategoría'));
    expect(requests.map(r => r.path)).toEqual(['/api/categories/alimentacion/subcategories/calle']);
    expect(screen.getByDisplayValue('Alimentos')).toBeInTheDocument();
  });
});
