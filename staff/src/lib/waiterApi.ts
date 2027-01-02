import type { KitchenTicket } from '../types/kitchen';
import type {
  PlaceWaiterOrderInput,
  StaffMenuCategory,
  WaiterOrdersResponse,
  WaiterTablesResponse,
} from '../types/waiter';
import { apiRequest } from './api';

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function generateStaffIdempotencyKey(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `wtr_${rand}`.slice(0, 64);
}

export function getWaiterTables(): Promise<WaiterTablesResponse> {
  return apiRequest<WaiterTablesResponse>('/waiter/tables');
}

export function getWaiterOrders(): Promise<WaiterOrdersResponse> {
  return apiRequest<WaiterOrdersResponse>('/waiter/orders');
}

export function placeWaiterOrder(
  input: PlaceWaiterOrderInput,
  idempotencyKey: string,
): Promise<{ order: KitchenTicket; idempotentReplay: boolean }> {
  return apiRequest<{ order: KitchenTicket; idempotentReplay: boolean }>('/waiter/orders', {
    method: 'POST',
    headers: {
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(input),
  });
}

export function markOrderItemServed(orderItemId: string): Promise<{ order: KitchenTicket }> {
  return apiRequest<{ order: KitchenTicket }>(`/order-items/${orderItemId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'SERVED' }),
  });
}

export function serveReadyOrder(orderId: string): Promise<{ order: KitchenTicket }> {
  return apiRequest<{ order: KitchenTicket }>(`/kitchen/orders/${orderId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'SERVED' }),
  });
}

export async function getStaffMenu(restaurantId: string): Promise<StaffMenuCategory[]> {
  const res = await apiRequest<{ categories: StaffMenuCategory[] }>(
    `/menu?restaurantId=${encodeURIComponent(restaurantId)}`,
    { skipAuth: true },
  );
  return res.categories;
}
