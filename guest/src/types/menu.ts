export interface MenuVariant {
  id: string;
  name: string;
  price: number;
  sortOrder: number;
}

export interface MenuModifierOption {
  id: string;
  name: string;
  priceDelta: number;
  sortOrder: number;
}

export interface MenuModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  modifiers: MenuModifierOption[];
}

export interface PublicMenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: number;
  taxRate: number;
  imageUrl: string | null;
  isVeg: boolean;
  isAvailable: boolean;
  prepTimeMin: number;
  tags: string[];
  sortOrder: number;
  variants: MenuVariant[];
  modifierGroups: MenuModifierGroup[];
}

export interface PublicMenuCategory {
  id: string;
  name: string;
  sortOrder: number;
  items: PublicMenuItem[];
}

export interface PublicMenuResponse {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    currency: string;
  };
  categories: PublicMenuCategory[];
}

export interface CartModifierSelection {
  groupId: string;
  groupName: string;
  modifierId: string;
  name: string;
  priceDelta: number;
}

export interface CartItem {
  id?: string;
  lineKey: string;
  itemId: string;
  name: string;
  isVeg: boolean;
  isAvailable?: boolean;
  imageUrl: string | null;
  variantId: string | null;
  variantName: string | null;
  baseUnitPrice: number;
  modifiers: CartModifierSelection[];
  note: string;
  quantity: number;
  unitPrice?: number;
  lineTotal?: number;
  addedByLabel?: string | null;
  updatedAt?: string;
}

export interface SharedCartSnapshot {
  sessionId: string;
  tableId: string;
  count: number;
  subtotal: number;
  version: number;
  items: CartItem[];
}
