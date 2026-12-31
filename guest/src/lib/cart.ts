import type {
  CartItem,
  CartModifierSelection,
  PublicMenuItem,
  SharedCartSnapshot,
} from '../types/menu';
import { getPublicApiBaseUrl, parseApiError } from './session';

const CART_STORAGE_PREFIX = 'srms_guest_cart_';

export class CartApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'CartApiError';
    this.status = status;
  }
}

export function formatInr(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  const hasPaise = Math.round(rounded * 100) % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rounded);
}

export function buildCartLineKey(
  itemId: string,
  variantId: string | null,
  modifierIds: string[],
  note: string,
): string {
  const sortedMods = [...modifierIds].sort().join(',');
  const normalizedNote = note.trim().toLowerCase();
  return `${itemId}|${variantId ?? 'base'}|${sortedMods}|${normalizedNote}`;
}

export function calculateUnitPrice(
  baseUnitPrice: number,
  modifiers: Pick<CartModifierSelection, 'priceDelta'>[],
): number {
  const modSum = modifiers.reduce((sum, m) => sum + Number(m.priceDelta), 0);
  return Math.round((Number(baseUnitPrice) + modSum) * 100) / 100;
}

export function calculateLineTotal(item: CartItem): number {
  if (typeof item.lineTotal === 'number') return item.lineTotal;
  return (
    Math.round(calculateUnitPrice(item.baseUnitPrice, item.modifiers) * item.quantity * 100) / 100
  );
}

export function calculateCartTotals(items: CartItem[]): {
  count: number;
  subtotal: number;
} {
  let count = 0;
  let subtotal = 0;
  for (const item of items) {
    count += item.quantity;
    subtotal += calculateLineTotal(item);
  }
  return {
    count,
    subtotal: Math.round(subtotal * 100) / 100,
  };
}

export function getDisplayMinPrice(item: PublicMenuItem): { price: number; hasMultiple: boolean } {
  if (item.variants.length === 0) {
    return { price: item.price, hasMultiple: false };
  }
  const prices = item.variants.map((v) => v.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return { price: min, hasMultiple: min !== max };
}

export function requiresCustomization(item: PublicMenuItem): boolean {
  return item.variants.length > 0 || item.modifierGroups.length > 0;
}

export function clearSessionCart(sessionId: string): void {
  try {
    localStorage.removeItem(`${CART_STORAGE_PREFIX}${sessionId}`);
  } catch {
    // ignore storage errors
  }
}

async function cartRequest<T>(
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

export function fetchSharedCart(
  sessionToken: string,
  deviceId: string,
): Promise<SharedCartSnapshot> {
  return cartRequest<SharedCartSnapshot>('/cart', sessionToken, deviceId);
}

export function addSharedCartItem(
  sessionToken: string,
  deviceId: string,
  payload: {
    menuItemId: string;
    variantId?: string | null;
    modifierIds?: string[];
    note?: string;
    quantity: number;
    addedByLabel?: string;
  },
): Promise<SharedCartSnapshot> {
  return cartRequest<SharedCartSnapshot>('/cart/items', sessionToken, deviceId, {
    method: 'POST',
    body: JSON.stringify({
      menuItemId: payload.menuItemId,
      ...(payload.variantId ? { variantId: payload.variantId } : {}),
      ...(payload.modifierIds && payload.modifierIds.length > 0
        ? { modifierIds: payload.modifierIds }
        : {}),
      ...(payload.note?.trim() ? { note: payload.note.trim() } : {}),
      quantity: payload.quantity,
      ...(payload.addedByLabel ? { addedByLabel: payload.addedByLabel } : {}),
    }),
  });
}

export function updateSharedCartItemQuantity(
  sessionToken: string,
  deviceId: string,
  cartItemId: string,
  quantity: number,
): Promise<SharedCartSnapshot> {
  return cartRequest<SharedCartSnapshot>(`/cart/items/${cartItemId}`, sessionToken, deviceId, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  });
}

export function removeSharedCartItem(
  sessionToken: string,
  deviceId: string,
  cartItemId: string,
): Promise<SharedCartSnapshot> {
  return cartRequest<SharedCartSnapshot>(`/cart/items/${cartItemId}`, sessionToken, deviceId, {
    method: 'DELETE',
  });
}

export function clearSharedCart(
  sessionToken: string,
  deviceId: string,
): Promise<SharedCartSnapshot> {
  return cartRequest<SharedCartSnapshot>('/cart', sessionToken, deviceId, {
    method: 'DELETE',
  });
}
