import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { snapToGrid, TABLE_STATUS_LABELS } from '../../lib/floorApi';
import type { FloorTable, TableStatus } from '../../types/floor';
import { Badge } from '../ui/Badge';
import { AlertTriangleIcon, CheckCircleIcon, PlusIcon, UsersIcon } from '../ui/Icons';

interface FloorCanvasProps {
  floorName: string;
  tables: FloorTable[];
  selectedTableId: string | null;
  dirtyTableIds: Set<string>;
  editMode: boolean;
  snapEnabled: boolean;
  gridSize: number;
  searchQuery: string;
  onSelectTable: (tableId: string | null) => void;
  onUpdateTableLocal: (tableId: string, patch: Partial<FloorTable>) => void;
  onRequestAddTable: () => void;
}

type InteractionState =
  | {
      kind: 'drag';
      tableId: string;
      pointerId: number;
      startClientX: number;
      startClientY: number;
      originX: number;
      originY: number;
    }
  | {
      kind: 'resize';
      tableId: string;
      pointerId: number;
      startClientX: number;
      startClientY: number;
      originW: number;
      originH: number;
    };

function getTableSurfaceClasses(status: TableStatus, editMode: boolean): string {
  if (editMode) {
    return 'border-2 border-neutral-900 bg-white text-neutral-950 shadow-sm dark:border-neutral-100 dark:bg-neutral-900 dark:text-neutral-50';
  }

  switch (status) {
    case 'PAYMENT_PENDING':
      return 'border-2 border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950';
    case 'OCCUPIED':
      return 'border-2 border-neutral-950 bg-white text-neutral-950 dark:border-white dark:bg-neutral-900 dark:text-neutral-50';
    case 'RESERVED':
      return 'border border-neutral-400 bg-white text-neutral-950 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-50';
    case 'NEEDS_CLEANING':
    case 'CLEANING_IN_PROGRESS':
      return 'border border-neutral-200 bg-neutral-100 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200';
    case 'OUT_OF_SERVICE':
      return 'border border-dashed border-neutral-300 bg-neutral-50 text-neutral-400 dark:border-neutral-700 dark:bg-neutral-900/50 dark:text-neutral-500';
    case 'AVAILABLE':
    default:
      return 'border border-dashed border-neutral-300 bg-white text-neutral-950 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-50';
  }
}

export function FloorCanvas({
  floorName,
  tables,
  selectedTableId,
  dirtyTableIds,
  editMode,
  snapEnabled,
  gridSize,
  searchQuery,
  onSelectTable,
  onUpdateTableLocal,
  onRequestAddTable,
}: FloorCanvasProps) {
  const interactionRef = useRef<InteractionState | null>(null);
  const [activeInteraction, setActiveInteraction] = useState<{
    kind: 'drag' | 'resize';
    tableId: string;
  } | null>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  // Compute virtual canvas size so exact DB coordinates fit cleanly with breathing room
  const canvasBounds = useMemo(() => {
    const maxRight = tables.reduce((acc, t) => Math.max(acc, t.posX + t.width), 0);
    const maxBottom = tables.reduce((acc, t) => Math.max(acc, t.posY + t.height), 0);
    return {
      width: Math.max(880, Math.ceil((maxRight + 80) / 40) * 40),
      height: Math.max(460, Math.ceil((maxBottom + 80) / 40) * 40),
    };
  }, [tables]);

  const gridStyle: CSSProperties | undefined = editMode
    ? {
        backgroundImage:
          'linear-gradient(to right, rgba(115, 115, 115, 0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(115, 115, 115, 0.14) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }
    : undefined;

  function handleTablePointerDown(event: PointerEvent<HTMLDivElement>, table: FloorTable) {
    event.stopPropagation();
    onSelectTable(table.id);

    if (!editMode || event.button !== 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    interactionRef.current = {
      kind: 'drag',
      tableId: table.id,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: table.posX,
      originY: table.posY,
    };
    setActiveInteraction({ kind: 'drag', tableId: table.id });
  }

  function handleTablePointerMove(event: PointerEvent<HTMLDivElement>) {
    const state = interactionRef.current;
    if (!state || state.kind !== 'drag' || state.pointerId !== event.pointerId) return;

    const dx = event.clientX - state.startClientX;
    const dy = event.clientY - state.startClientY;
    const nextX = snapToGrid(state.originX + dx, gridSize, snapEnabled);
    const nextY = snapToGrid(state.originY + dy, gridSize, snapEnabled);

    onUpdateTableLocal(state.tableId, { posX: nextX, posY: nextY });
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    const state = interactionRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    interactionRef.current = null;
    setActiveInteraction(null);
  }

  function handleResizePointerDown(event: PointerEvent<HTMLDivElement>, table: FloorTable) {
    event.stopPropagation();
    if (!editMode || event.button !== 0) return;

    onSelectTable(table.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    interactionRef.current = {
      kind: 'resize',
      tableId: table.id,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originW: table.width,
      originH: table.height,
    };
    setActiveInteraction({ kind: 'resize', tableId: table.id });
  }

  function handleResizePointerMove(event: PointerEvent<HTMLDivElement>) {
    const state = interactionRef.current;
    if (!state || state.kind !== 'resize' || state.pointerId !== event.pointerId) return;

    const dx = event.clientX - state.startClientX;
    const dy = event.clientY - state.startClientY;
    const rawW = Math.min(280, Math.max(60, state.originW + dx));
    const rawH = Math.min(280, Math.max(60, state.originH + dy));
    const nextW = Math.max(60, snapToGrid(rawW, gridSize, snapEnabled));
    const nextH = Math.max(60, snapToGrid(rawH, gridSize, snapEnabled));

    onUpdateTableLocal(state.tableId, { width: nextW, height: nextH });
  }

  return (
    <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
      {/* Canvas header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-3 dark:border-neutral-800">
        <div>
          <h2 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
            {floorName}
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {tables.length} {tables.length === 1 ? 'table' : 'tables'} ·{' '}
            {editMode
              ? 'Drag tables to rearrange, drag corner handle to resize, or use arrow keys'
              : 'Select any table to inspect details'}
          </p>
        </div>
        {editMode ? (
          <Badge variant="solid">Edit mode · {snapEnabled ? `${gridSize}px snap` : 'Free'}</Badge>
        ) : null}
      </div>

      {/* Scrollable canvas viewport (preserves 1:1 DB coordinates) */}
      <div className="overflow-auto bg-neutral-50/70 p-4 dark:bg-neutral-950/70">
        <div
          onClick={() => onSelectTable(null)}
          style={{
            width: `${canvasBounds.width}px`,
            height: `${canvasBounds.height}px`,
            ...gridStyle,
          }}
          className={`relative rounded-xl border transition-colors ${
            editMode
              ? 'border-neutral-300 bg-white dark:border-neutral-700 dark:bg-neutral-950'
              : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950'
          }`}
        >
          {tables.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                No tables on {floorName}
              </p>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                {editMode
                  ? 'Add your first table to begin designing this floor.'
                  : 'An Owner can switch to Edit layout to add tables to this floor.'}
              </p>
              {editMode ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestAddTable();
                  }}
                  className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg bg-neutral-950 px-3 text-xs font-medium text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  Add table
                </button>
              ) : null}
            </div>
          ) : (
            tables.map((table) => {
              const isSelected = table.id === selectedTableId;
              const isDirty = dirtyTableIds.has(table.id);
              const isInteracting = activeInteraction?.tableId === table.id;
              const matchesSearch =
                !normalizedQuery || table.label.toLowerCase().includes(normalizedQuery);
              const shapeClass = table.shape === 'round' ? 'rounded-full' : 'rounded-xl';
              const isInverted = !editMode && table.status === 'PAYMENT_PENDING';

              return (
                <div
                  key={table.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Table ${table.label}, ${table.capacity} seats, ${TABLE_STATUS_LABELS[table.status]}`}
                  aria-pressed={isSelected}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectTable(table.id);
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => handleTablePointerDown(e, table)}
                  onPointerMove={handleTablePointerMove}
                  onPointerUp={handlePointerEnd}
                  onPointerCancel={handlePointerEnd}
                  style={{
                    left: `${table.posX}px`,
                    top: `${table.posY}px`,
                    width: `${table.width}px`,
                    height: `${table.height}px`,
                    touchAction: editMode ? 'none' : 'auto',
                  }}
                  className={`group absolute flex flex-col items-center justify-center p-2 text-center select-none transition-shadow focus-visible:outline-none ${shapeClass} ${getTableSurfaceClasses(
                    table.status,
                    editMode,
                  )} ${editMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} ${
                    isSelected
                      ? 'z-20 ring-2 ring-neutral-950 ring-offset-2 ring-offset-white dark:ring-white dark:ring-offset-neutral-950'
                      : 'z-10 hover:shadow-md'
                  } ${isInteracting ? 'z-30 shadow-lg' : ''} ${matchesSearch ? '' : 'opacity-30'}`}
                >
                  {/* Unsaved indicator dot */}
                  {isDirty && editMode ? (
                    <span
                      title="Unsaved changes"
                      className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-neutral-950 dark:bg-white"
                    />
                  ) : null}

                  {/* Floating live coordinate / size readout while dragging or resizing */}
                  {isInteracting ? (
                    <span className="tabular-nums pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 rounded-md bg-neutral-950 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-white shadow dark:bg-white dark:text-neutral-950">
                      {activeInteraction?.kind === 'resize'
                        ? `${table.width}×${table.height}`
                        : `${table.posX}, ${table.posY}`}
                    </span>
                  ) : null}

                  <span className="text-sm font-semibold tracking-tight">{table.label}</span>

                  <span
                    className={`tabular-nums mt-0.5 inline-flex items-center gap-1 text-[11px] ${
                      isInverted
                        ? 'text-neutral-200 dark:text-neutral-700'
                        : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    <UsersIcon className="h-3 w-3" />
                    {table.capacity}
                  </span>

                  {!editMode ? (
                    <span
                      className={`mt-1 inline-flex items-center gap-1 text-[10px] font-medium leading-none ${
                        isInverted
                          ? 'text-neutral-100 dark:text-neutral-800'
                          : table.status === 'OUT_OF_SERVICE'
                            ? 'text-neutral-400 dark:text-neutral-500'
                            : 'text-neutral-600 dark:text-neutral-300'
                      }`}
                    >
                      {table.status === 'OUT_OF_SERVICE' ? (
                        <AlertTriangleIcon className="h-2.5 w-2.5" />
                      ) : table.status === 'AVAILABLE' ? (
                        <CheckCircleIcon className="h-2.5 w-2.5" />
                      ) : null}
                      {TABLE_STATUS_LABELS[table.status]}
                    </span>
                  ) : null}

                  {/* Corner resize handle in Edit Mode */}
                  {editMode && isSelected ? (
                    <div
                      role="presentation"
                      title="Drag to resize"
                      onPointerDown={(e) => handleResizePointerDown(e, table)}
                      onPointerMove={handleResizePointerMove}
                      onPointerUp={handlePointerEnd}
                      onPointerCancel={handlePointerEnd}
                      className="absolute -right-1.5 -bottom-1.5 flex h-4 w-4 cursor-nwse-resize items-center justify-center rounded-sm border border-neutral-950 bg-white shadow-sm dark:border-white dark:bg-neutral-950"
                    >
                      <span className="h-1.5 w-1.5 rounded-[1px] bg-neutral-950 dark:bg-white" />
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Legend footer (matches Monochrome UI page 2) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 px-4 py-2.5 text-[11px] text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
        <div className="flex flex-wrap items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[3px] border border-dashed border-neutral-400 bg-white dark:bg-neutral-900" />
            Free
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[3px] border-2 border-neutral-950 bg-white dark:border-white dark:bg-neutral-900" />
            Occupied
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[3px] bg-neutral-950 dark:bg-white" />
            Paying
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[3px] border border-neutral-300 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800" />
            Cleaning
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-[3px] border border-neutral-400 bg-white dark:border-neutral-500 dark:bg-neutral-900" />
            Reserved
          </span>
        </div>
        <span className="tabular-nums">
          Canvas {canvasBounds.width} × {canvasBounds.height}px
        </span>
      </div>
    </div>
  );
}
