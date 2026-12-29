import type {
  CreateFloorInput,
  CreateTableInput,
  FloorSnapshot,
  FloorTable,
  TableShape,
  TableStatus,
  UpdateFloorInput,
  UpdateTableInput,
} from '../types/floor';
import { apiRequest } from './api';

export const TABLE_SHAPE_PRESETS: Record<
  TableShape,
  { label: string; width: number; height: number }
> = {
  square: { label: 'Square', width: 90, height: 90 },
  rect: { label: 'Rectangle', width: 120, height: 90 },
  round: { label: 'Round', width: 90, height: 90 },
};

export const TABLE_STATUS_LABELS: Record<TableStatus, string> = {
  AVAILABLE: 'Free',
  RESERVED: 'Reserved',
  OCCUPIED: 'Occupied',
  PAYMENT_PENDING: 'Paying',
  NEEDS_CLEANING: 'Needs cleaning',
  CLEANING_IN_PROGRESS: 'Cleaning',
  OUT_OF_SERVICE: 'Out of service',
};

export function snapToGrid(value: number, gridSize: number, enabled: boolean): number {
  const rounded = Math.round(value);
  if (!enabled || gridSize <= 1) return Math.max(0, rounded);
  return Math.max(0, Math.round(rounded / gridSize) * gridSize);
}

export function getNextTableLabel(existingLabels: string[]): string {
  const used = new Set(existingLabels.map((l) => l.trim().toUpperCase()));
  let maxNum = 0;
  for (const raw of existingLabels) {
    const match = raw.trim().match(/^T(\d+)$/i);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }

  let candidate = maxNum + 1;
  while (candidate < 999) {
    const label = `T${String(candidate).padStart(2, '0')}`;
    if (!used.has(label.toUpperCase())) return label;
    candidate += 1;
  }
  return `T${existingLabels.length + 1}`;
}

export function findOpenTablePosition(
  existingTables: FloorTable[],
  width: number,
  height: number,
): { posX: number; posY: number } {
  const pad = 20;
  const stepX = 140;
  const stepY = 130;
  const startX = 40;
  const startY = 40;
  const maxCols = 6;

  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < maxCols; col++) {
      const x = startX + col * stepX;
      const y = startY + row * stepY;
      const overlaps = existingTables.some((t) => {
        return !(
          x + width + pad <= t.posX ||
          x >= t.posX + t.width + pad ||
          y + height + pad <= t.posY ||
          y >= t.posY + t.height + pad
        );
      });
      if (!overlaps) {
        return { posX: x, posY: y };
      }
    }
  }

  return { posX: 40, posY: 40 };
}

export async function getFloorSnapshot(floorId?: string): Promise<FloorSnapshot> {
  const query = floorId ? `?floorId=${encodeURIComponent(floorId)}` : '';
  return apiRequest<FloorSnapshot>(`/floor${query}`);
}

export async function listAdminTables(includeInactive = false): Promise<FloorTable[]> {
  const query = includeInactive ? '?includeInactive=true' : '';
  const res = await apiRequest<{ tables: FloorTable[] }>(`/admin/tables${query}`);
  return res.tables;
}

export async function createFloor(
  input: CreateFloorInput,
): Promise<{ id: string; restaurantId: string; name: string; sortOrder: number }> {
  return apiRequest('/admin/floors', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateFloor(
  id: string,
  input: UpdateFloorInput,
): Promise<{ id: string; restaurantId: string; name: string; sortOrder: number }> {
  return apiRequest(`/admin/floors/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function deleteFloor(id: string): Promise<{ deleted: boolean; id: string }> {
  return apiRequest(`/admin/floors/${id}`, {
    method: 'DELETE',
  });
}

export async function createTable(input: CreateTableInput): Promise<FloorTable> {
  return apiRequest<FloorTable>('/admin/tables', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateTable(id: string, input: UpdateTableInput): Promise<FloorTable> {
  return apiRequest<FloorTable>(`/admin/tables/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function deactivateTable(
  id: string,
): Promise<{ deactivated: boolean; table: FloorTable }> {
  return apiRequest(`/admin/tables/${id}`, {
    method: 'DELETE',
  });
}
