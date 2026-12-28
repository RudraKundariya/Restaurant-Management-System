import type {
  CreateMenuItemInput,
  MenuCategory,
  MenuItem,
  MenuItemFilterParams,
  UpdateMenuItemInput,
  UploadedImageResult,
} from '../types/menu';
import { apiRequest } from './api';

export async function listCategories(includeInactive = false): Promise<MenuCategory[]> {
  const query = includeInactive ? '?includeInactive=true' : '';
  const res = await apiRequest<{ categories: MenuCategory[] }>(`/admin/menu/categories${query}`);
  return res.categories;
}

export async function createCategory(input: {
  name: string;
  sortOrder?: number;
}): Promise<Omit<MenuCategory, 'activeItemCount'>> {
  return apiRequest<Omit<MenuCategory, 'activeItemCount'>>('/admin/menu/categories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateCategory(
  id: string,
  input: { name?: string; sortOrder?: number; isActive?: boolean },
): Promise<Omit<MenuCategory, 'activeItemCount'>> {
  return apiRequest<Omit<MenuCategory, 'activeItemCount'>>(`/admin/menu/categories/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function reorderCategories(orderedIds: string[]): Promise<MenuCategory[]> {
  const res = await apiRequest<{ categories: MenuCategory[] }>('/admin/menu/categories/reorder', {
    method: 'PUT',
    body: JSON.stringify({ orderedIds }),
  });
  return res.categories;
}

export async function deactivateCategory(
  id: string,
): Promise<{ deactivated: boolean; category: Omit<MenuCategory, 'activeItemCount'> }> {
  return apiRequest<{ deactivated: boolean; category: Omit<MenuCategory, 'activeItemCount'> }>(
    `/admin/menu/categories/${id}`,
    { method: 'DELETE' },
  );
}

export async function listMenuItems(params: MenuItemFilterParams = {}): Promise<MenuItem[]> {
  const searchParams = new URLSearchParams();
  if (params.categoryId) searchParams.set('categoryId', params.categoryId);
  if (params.isVeg !== undefined) searchParams.set('isVeg', String(params.isVeg));
  if (params.isAvailable !== undefined) searchParams.set('isAvailable', String(params.isAvailable));
  if (params.q && params.q.trim()) searchParams.set('q', params.q.trim());
  if (params.includeInactive) searchParams.set('includeInactive', 'true');
  const query = searchParams.toString();
  const res = await apiRequest<{ items: MenuItem[] }>(
    `/admin/menu/items${query ? `?${query}` : ''}`,
  );
  return res.items;
}

export async function createMenuItem(input: CreateMenuItemInput): Promise<MenuItem> {
  return apiRequest<MenuItem>('/admin/menu/items', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateMenuItem(id: string, input: UpdateMenuItemInput): Promise<MenuItem> {
  return apiRequest<MenuItem>(`/admin/menu/items/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function deactivateMenuItem(
  id: string,
): Promise<{ deactivated: boolean; item: MenuItem }> {
  return apiRequest<{ deactivated: boolean; item: MenuItem }>(`/admin/menu/items/${id}`, {
    method: 'DELETE',
  });
}

export async function setItemAvailability(id: string, isAvailable: boolean): Promise<MenuItem> {
  return apiRequest<MenuItem>(`/menu/items/${id}/availability`, {
    method: 'PATCH',
    body: JSON.stringify({ isAvailable }),
  });
}

export async function uploadMenuImage(file: File): Promise<UploadedImageResult> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest<UploadedImageResult>('/admin/menu/upload', {
    method: 'POST',
    body: formData,
  });
}

export function formatInr(amount: number): string {
  const hasPaise = Math.round(amount * 100) % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amount);
}
