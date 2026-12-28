export interface MenuCategory {
  id: string;
  restaurantId: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  activeItemCount: number;
}

export interface ItemVariant {
  id: string;
  name: string;
  price: number;
  sortOrder: number;
}

export interface ModifierOption {
  id: string;
  name: string;
  priceDelta: number;
  sortOrder: number;
}

export interface ModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  modifiers: ModifierOption[];
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: number;
  taxRate: number;
  imageUrl: string | null;
  isVeg: boolean;
  isAvailable: boolean;
  autoUnavailable: boolean;
  prepTimeMin: number;
  tags: string[];
  sortOrder: number;
  isActive: boolean;
  variants: ItemVariant[];
  modifierGroups: ModifierGroup[];
}

export interface ItemVariantInput {
  name: string;
  price: number;
  sortOrder?: number;
}

export interface ModifierOptionInput {
  name: string;
  priceDelta: number;
  sortOrder?: number;
}

export interface ModifierGroupInput {
  name: string;
  minSelect: number;
  maxSelect: number;
  sortOrder?: number;
  modifiers: ModifierOptionInput[];
}

export interface CreateMenuItemInput {
  categoryId: string;
  name: string;
  description?: string;
  price: number;
  taxRate?: number;
  imageUrl?: string;
  isVeg: boolean;
  isAvailable: boolean;
  prepTimeMin: number;
  tags: string[];
  sortOrder?: number;
  variants: ItemVariantInput[];
  modifierGroups: ModifierGroupInput[];
}

export interface UpdateMenuItemInput {
  categoryId?: string;
  name?: string;
  description?: string | null;
  price?: number;
  taxRate?: number;
  imageUrl?: string | null;
  isVeg?: boolean;
  isAvailable?: boolean;
  prepTimeMin?: number;
  tags?: string[];
  sortOrder?: number;
  isActive?: boolean;
  variants?: ItemVariantInput[];
  modifierGroups?: ModifierGroupInput[];
}

export interface UploadedImageResult {
  fileId: string;
  url: string;
  mimeType: string;
  size: number;
}

export interface MenuItemFilterParams {
  categoryId?: string;
  isVeg?: boolean;
  isAvailable?: boolean;
  q?: string;
  includeInactive?: boolean;
}
