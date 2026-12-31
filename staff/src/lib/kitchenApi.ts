import type { KitchenQuickMenuItem, KitchenTicket, KitchenTicketsResponse } from '../types/kitchen';
import { apiRequest } from './api';

export function getKitchenTickets(): Promise<KitchenTicketsResponse> {
  return apiRequest<KitchenTicketsResponse>('/kitchen/tickets');
}

export function advanceKitchenOrder(
  orderId: string,
  status: 'PREPARING' | 'READY' | 'SERVED',
): Promise<{ order: KitchenTicket }> {
  return apiRequest<{ order: KitchenTicket }>(`/kitchen/orders/${orderId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function getKitchenMenuItems(restaurantId: string): Promise<KitchenQuickMenuItem[]> {
  const res = await apiRequest<{
    categories: Array<{ items: Array<{ id: string; name: string; isAvailable: boolean }> }>;
  }>(`/menu?restaurantId=${encodeURIComponent(restaurantId)}`, { skipAuth: true });

  return res.categories.flatMap((c) =>
    c.items.map((item) => ({
      id: item.id,
      name: item.name,
      isAvailable: item.isAvailable,
    })),
  );
}

export function setKitchenItemAvailability(
  itemId: string,
  isAvailable: boolean,
): Promise<{ id: string; isAvailable: boolean }> {
  return apiRequest<{ id: string; isAvailable: boolean }>(`/menu/items/${itemId}/availability`, {
    method: 'PATCH',
    body: JSON.stringify({ isAvailable }),
  });
}
