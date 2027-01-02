import { CartApiError } from './cart';
import { getPublicApiBaseUrl, parseApiError } from './session';

export interface OrderModifier {
  groupId: string;
  groupName: string;
  modifierId: string;
  name: string;
  priceDelta: number;
}

export interface GuestOrderItem {
  id: string;
  menuItemId: string;
  variantId: string | null;
  name: string;
  variantName: string | null;
  imageUrl?: string | null;
  prepTimeMin?: number | null;
  isVeg?: boolean;
  unitPrice: number;
  taxRate: number;
  quantity: number;
  modifiers: OrderModifier[];
  lineTotal: number;
  status: 'PENDING' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED';
  instructions: string | null;
  acceptedAt?: string | null;
  preparingAt?: string | null;
  readyAt?: string | null;
  servedAt?: string | null;
  cancelReason: string | null;
}

export interface GuestOrder {
  id: string;
  orderNo: number;
  status: 'PLACED' | 'CONFIRMED' | 'IN_PROGRESS' | 'READY' | 'SERVED' | 'CANCELLED';
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  total: number;
  notes: string | null;
  placedAt: string;
  items: GuestOrderItem[];
}

export interface SessionOrdersResponse {
  sessionId: string;
  tableId: string;
  orders: GuestOrder[];
  summary: {
    orderCount: number;
    activeItemsCount: number;
    subtotal: number;
    taxTotal: number;
    grandTotal: number;
  };
}

export function generateIdempotencyKey(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `ord_${rand}`.slice(0, 64);
}

async function orderRequest<T>(
  path: string,
  sessionToken: string,
  deviceId: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${sessionToken}`);
  headers.set('X-Device-Id', deviceId);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${getPublicApiBaseUrl()}${path}`, {
    ...init,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new CartApiError(response.status, await parseApiError(response));
  }

  return (await response.json()) as T;
}

export function placeOrderFromCart(
  sessionToken: string,
  deviceId: string,
  idempotencyKey: string,
  notes?: string,
): Promise<{ order: GuestOrder; idempotentReplay: boolean }> {
  return orderRequest<{ order: GuestOrder; idempotentReplay: boolean }>(
    '/orders',
    sessionToken,
    deviceId,
    {
      method: 'POST',
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(notes?.trim() ? { notes: notes.trim() } : {}),
    },
  );
}

export function fetchSessionOrders(
  sessionToken: string,
  deviceId: string,
): Promise<SessionOrdersResponse> {
  return orderRequest<SessionOrdersResponse>('/orders', sessionToken, deviceId);
}

export function cancelGuestOrderItem(
  sessionToken: string,
  deviceId: string,
  orderItemId: string,
  reason?: string,
): Promise<{ order: GuestOrder }> {
  return orderRequest<{ order: GuestOrder }>(
    `/orders/items/${orderItemId}/cancel`,
    sessionToken,
    deviceId,
    {
      method: 'POST',
      body: JSON.stringify(reason?.trim() ? { reason: reason.trim() } : {}),
    },
  );
}
