export type TableShape = 'round' | 'square' | 'rect';

export type TableStatus =
  | 'AVAILABLE'
  | 'RESERVED'
  | 'OCCUPIED'
  | 'PAYMENT_PENDING'
  | 'NEEDS_CLEANING'
  | 'CLEANING_IN_PROGRESS'
  | 'OUT_OF_SERVICE';

export interface FloorTable {
  id: string;
  restaurantId: string;
  floorId: string;
  label: string;
  capacity: number;
  shape: TableShape;
  posX: number;
  posY: number;
  width: number;
  height: number;
  status: TableStatus;
  statusChangedAt: string;
  currentSessionId: string | null;
  assignedWaiterId: string | null;
  isActive: boolean;
  qrToken?: string;
}

export interface Floor {
  id: string;
  name: string;
  sortOrder: number;
  tables: FloorTable[];
}

export interface FloorSnapshot {
  restaurantId: string;
  floors: Floor[];
}

export interface CreateFloorInput {
  name: string;
  sortOrder?: number;
}

export interface UpdateFloorInput {
  name?: string;
  sortOrder?: number;
}

export interface CreateTableInput {
  floorId: string;
  label: string;
  capacity: number;
  shape?: TableShape;
  posX?: number;
  posY?: number;
  width?: number;
  height?: number;
}

export interface UpdateTableInput {
  floorId?: string;
  label?: string;
  capacity?: number;
  shape?: TableShape;
  posX?: number;
  posY?: number;
  width?: number;
  height?: number;
  isActive?: boolean;
}
