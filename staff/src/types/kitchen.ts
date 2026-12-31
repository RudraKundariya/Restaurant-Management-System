export type OrderStatus = 'PLACED' | 'CONFIRMED' | 'IN_PROGRESS' | 'READY' | 'SERVED' | 'CANCELLED';

export type ItemStatus = 'PENDING' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED';

export interface KitchenOrderModifier {
  groupId: string;
  groupName: string;
  modifierId: string;
  name: string;
  priceDelta: number;
}

export interface KitchenOrderItem {
  id: string;
  menuItemId: string;
  variantId: string | null;
  name: string;
  variantName: string | null;
  unitPrice: number;
  taxRate: number;
  quantity: number;
  modifiers: KitchenOrderModifier[];
  lineTotal: number;
  status: ItemStatus;
  instructions: string | null;
  acceptedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
  cancelReason: string | null;
}

export interface KitchenTicket {
  id: string;
  restaurantId: string;
  sessionId: string;
  tableId: string;
  tableLabel?: string;
  orderNo: number;
  status: OrderStatus;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  total: number;
  notes: string | null;
  placedByType: 'CUSTOMER' | 'STAFF' | 'SYSTEM' | 'AI';
  placedAt: string;
  items: KitchenOrderItem[];
}

export interface KitchenStats {
  activeCount: number;
  lateCount: number;
  avgPrepMinutes: number | null;
  completedTodayCount: number;
  lateThresholdMin: number;
}

export interface KitchenTicketsResponse {
  tickets: KitchenTicket[];
  stats: KitchenStats;
  serverTime: string;
}

export interface KitchenQuickMenuItem {
  id: string;
  name: string;
  isAvailable: boolean;
}
