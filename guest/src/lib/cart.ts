import type { CartItem, CartModifierSelection, PublicMenuItem } from '../types/menu';

const CART_STORAGE_PREFIX = 'srms_guest_cart_';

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

export function loadSessionCart(sessionId: string): CartItem[] {
  try {
    const raw = localStorage.getItem(`${CART_STORAGE_PREFIX}${sessionId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

export function saveSessionCart(sessionId: string, items: CartItem[]): void {
  try {
    const key = `${CART_STORAGE_PREFIX}${sessionId}`;
    if (items.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(items));
    }
  } catch {
    // ignore storage errors
  }
}

export function clearSessionCart(sessionId: string): void {
  try {
    localStorage.removeItem(`${CART_STORAGE_PREFIX}${sessionId}`);
  } catch {
    // ignore storage errors
  }
}
