import type { TableShape, TableStatus } from './floor';
import type { KitchenTicket } from './kitchen';

export interface WaiterTableSummary {
  id: string;
  restaurantId: string;
  floorId: string;
  floorName: string;
  label: string;
  capacity: number;
  shape: TableShape;
  posX: number;
  posY: number;
  width: number;
  height: number;
  status: TableStatus;
  statusChangedAt: string;
  assignedWaiterId: string | null;
  assignedWaiterName: string | null;
  isAssignedToMe: boolean;
  activeSessionId: string | null;
  guestCount: number | null;
  sessionStartedAt: string | null;
  activeOrderCount: number;
  pendingItemCount: number;
  preparingItemCount: number;
  readyItemCount: number;
  servedItemCount: number;
  openBillTotal: number;
  orders: KitchenTicket[];
}

export interface WaiterFloor {
  id: string;
  name: string;
  sortOrder: number;
  tables: WaiterTableSummary[];
}

export interface WaiterStats {
  totalTables: number;
  myTablesCount: number;
  occupiedTablesCount: number;
  readyItemsCount: number;
  tablesWithReadyItems: number;
  activeOrdersCount: number;
}

export interface WaiterTablesResponse {
  floors: WaiterFloor[];
  stats: WaiterStats;
  serverTime: string;
}

export interface WaiterOrdersResponse {
  orders: KitchenTicket[];
  serverTime: string;
}

export interface StaffMenuVariant {
  id: string;
  name: string;
  price: number;
  sortOrder: number;
}

export interface StaffMenuModifier {
  id: string;
  name: string;
  priceDelta: number;
  sortOrder: number;
}

export interface StaffMenuModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  modifiers: StaffMenuModifier[];
}

export interface StaffMenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: number;
  taxRate: number;
  isVeg: boolean;
  isAvailable: boolean;
  prepTimeMin: number;
  tags: string[];
  variants: StaffMenuVariant[];
  modifierGroups: StaffMenuModifierGroup[];
}

export interface StaffMenuCategory {
  id: string;
  name: string;
  sortOrder: number;
  items: StaffMenuItem[];
}

export interface PlaceWaiterOrderItemInput {
  menuItemId: string;
  variantId?: string | null;
  modifierIds?: string[];
  note?: string;
  quantity: number;
}

export interface PlaceWaiterOrderInput {
  tableId: string;
  guestCount?: number;
  notes?: string;
  items: PlaceWaiterOrderItemInput[];
}
