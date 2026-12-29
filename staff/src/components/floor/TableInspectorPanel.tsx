import { TABLE_SHAPE_PRESETS, TABLE_STATUS_LABELS } from '../../lib/floorApi';
import type { Floor, FloorTable, TableShape } from '../../types/floor';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/Card';
import {
  CopyIcon,
  EditIcon,
  MoveIcon,
  QrCodeIcon,
  RotateCcwIcon,
  ShapeGlyph,
  TrashIcon,
} from '../ui/Icons';

interface TableInspectorPanelProps {
  floor: Floor | null;
  allFloors: Floor[];
  selectedTable: FloorTable | null;
  isDirty: boolean;
  editMode: boolean;
  isOwner: boolean;
  canManageQr: boolean;
  hiddenTables: FloorTable[];
  restoringTableId: string | null;
  onUpdateTableLocal: (tableId: string, patch: Partial<FloorTable>) => void;
  onDuplicateTable: (table: FloorTable) => void;
  onRequestDeleteTable: (table: FloorTable) => void;
  onRestoreTable: (table: FloorTable) => void;
  onRenameFloor: () => void;
  onRequestDeleteFloor: () => void;
  onOpenTableQr: (table: FloorTable) => void;
}

const inputClass =
  'h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-50 dark:focus:border-white';

const labelClass = 'mb-1 block text-[11px] font-medium text-neutral-500 dark:text-neutral-400';

export function TableInspectorPanel({
  floor,
  allFloors,
  selectedTable,
  isDirty,
  editMode,
  isOwner,
  canManageQr,
  hiddenTables,
  restoringTableId,
  onUpdateTableLocal,
  onDuplicateTable,
  onRequestDeleteTable,
  onRestoreTable,
  onRenameFloor,
  onRequestDeleteFloor,
  onOpenTableQr,
}: TableInspectorPanelProps) {
  function handleShapeChange(shape: TableShape) {
    if (!selectedTable) return;
    const preset = TABLE_SHAPE_PRESETS[shape];
    onUpdateTableLocal(selectedTable.id, {
      shape,
      width: preset.width,
      height: preset.height,
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        {selectedTable ? (
          <>
            <CardHeader>
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle>
                    {selectedTable.label} · {floor?.name ?? 'Floor'}
                  </CardTitle>
                  {isDirty && editMode ? <Badge variant="solid">Modified</Badge> : null}
                </div>
                <CardDescription>
                  {editMode
                    ? 'Changes apply on Save layout'
                    : `${TABLE_SHAPE_PRESETS[selectedTable.shape].label} · ${selectedTable.capacity} seats`}
                </CardDescription>
              </div>
              <Badge variant={selectedTable.status === 'AVAILABLE' ? 'outline' : 'solid'}>
                {TABLE_STATUS_LABELS[selectedTable.status]}
              </Badge>
            </CardHeader>

            <CardContent className="space-y-4">
              {editMode ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="inspector-label" className={labelClass}>
                        Label
                      </label>
                      <input
                        id="inspector-label"
                        type="text"
                        maxLength={20}
                        value={selectedTable.label}
                        onChange={(e) =>
                          onUpdateTableLocal(selectedTable.id, { label: e.target.value })
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="inspector-seats" className={labelClass}>
                        Seats (1–50)
                      </label>
                      <input
                        id="inspector-seats"
                        type="number"
                        min={1}
                        max={50}
                        step={1}
                        value={selectedTable.capacity}
                        onChange={(e) => {
                          if (e.target.value === '') return;
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) {
                            onUpdateTableLocal(selectedTable.id, {
                              capacity: Math.round(parsed),
                            });
                          }
                        }}
                        onBlur={() => {
                          const clamped = Math.min(50, Math.max(1, selectedTable.capacity));
                          if (clamped !== selectedTable.capacity) {
                            onUpdateTableLocal(selectedTable.id, { capacity: clamped });
                          }
                        }}
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                  </div>

                  {/* Shape picker */}
                  <div>
                    <span className={labelClass}>Shape</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['square', 'rect', 'round'] as TableShape[]).map((shape) => {
                        const active = selectedTable.shape === shape;
                        return (
                          <button
                            key={shape}
                            type="button"
                            onClick={() => handleShapeChange(shape)}
                            className={`flex flex-col items-center justify-center gap-1 rounded-lg border py-2 text-[11px] font-medium transition-colors ${
                              active
                                ? 'border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950'
                                : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800'
                            }`}
                          >
                            <ShapeGlyph shape={shape} className="h-4 w-4" />
                            <span>{TABLE_SHAPE_PRESETS[shape].label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Floor selector */}
                  <div>
                    <label htmlFor="inspector-floor" className={labelClass}>
                      Floor
                    </label>
                    <select
                      id="inspector-floor"
                      value={selectedTable.floorId}
                      onChange={(e) =>
                        onUpdateTableLocal(selectedTable.id, { floorId: e.target.value })
                      }
                      className={inputClass}
                    >
                      {allFloors.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Exact position & size */}
                  <div className="grid grid-cols-2 gap-3 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                    <div>
                      <label htmlFor="inspector-x" className={labelClass}>
                        Position X (px)
                      </label>
                      <input
                        id="inspector-x"
                        type="number"
                        min={0}
                        step={1}
                        value={selectedTable.posX}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) {
                            onUpdateTableLocal(selectedTable.id, {
                              posX: Math.max(0, Math.round(parsed)),
                            });
                          }
                        }}
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                    <div>
                      <label htmlFor="inspector-y" className={labelClass}>
                        Position Y (px)
                      </label>
                      <input
                        id="inspector-y"
                        type="number"
                        min={0}
                        step={1}
                        value={selectedTable.posY}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) {
                            onUpdateTableLocal(selectedTable.id, {
                              posY: Math.max(0, Math.round(parsed)),
                            });
                          }
                        }}
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                    <div>
                      <label htmlFor="inspector-w" className={labelClass}>
                        Width (px)
                      </label>
                      <input
                        id="inspector-w"
                        type="number"
                        min={20}
                        max={400}
                        step={1}
                        value={selectedTable.width}
                        onChange={(e) => {
                          if (e.target.value === '') return;
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) {
                            onUpdateTableLocal(selectedTable.id, { width: Math.round(parsed) });
                          }
                        }}
                        onBlur={() => {
                          const clamped = Math.min(400, Math.max(20, selectedTable.width));
                          if (clamped !== selectedTable.width) {
                            onUpdateTableLocal(selectedTable.id, { width: clamped });
                          }
                        }}
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                    <div>
                      <label htmlFor="inspector-h" className={labelClass}>
                        Height (px)
                      </label>
                      <input
                        id="inspector-h"
                        type="number"
                        min={20}
                        max={400}
                        step={1}
                        value={selectedTable.height}
                        onChange={(e) => {
                          if (e.target.value === '') return;
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) {
                            onUpdateTableLocal(selectedTable.id, { height: Math.round(parsed) });
                          }
                        }}
                        onBlur={() => {
                          const clamped = Math.min(400, Math.max(20, selectedTable.height));
                          if (clamped !== selectedTable.height) {
                            onUpdateTableLocal(selectedTable.id, { height: clamped });
                          }
                        }}
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                  </div>

                  {/* Quick actions */}
                  <div className="flex items-center gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => onDuplicateTable(selectedTable)}
                    >
                      <CopyIcon className="h-3.5 w-3.5" />
                      Duplicate
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onRequestDeleteTable(selectedTable)}
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                      Remove
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-neutral-100 bg-neutral-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950">
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Seats</p>
                      <p className="tabular-nums mt-0.5 text-lg font-semibold text-neutral-950 dark:text-neutral-50">
                        {selectedTable.capacity}
                      </p>
                    </div>
                    <div className="rounded-lg border border-neutral-100 bg-neutral-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950">
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Shape</p>
                      <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                        <ShapeGlyph shape={selectedTable.shape} className="h-4 w-4" />
                        {TABLE_SHAPE_PRESETS[selectedTable.shape].label}
                      </p>
                    </div>
                  </div>

                  <dl className="divide-y divide-neutral-100 text-xs dark:divide-neutral-800">
                    <div className="flex items-center justify-between py-2">
                      <dt className="text-neutral-500 dark:text-neutral-400">Coordinates</dt>
                      <dd className="tabular-nums font-medium text-neutral-950 dark:text-neutral-50">
                        X {selectedTable.posX}px · Y {selectedTable.posY}px
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <dt className="text-neutral-500 dark:text-neutral-400">Size</dt>
                      <dd className="tabular-nums font-medium text-neutral-950 dark:text-neutral-50">
                        {selectedTable.width} × {selectedTable.height}px
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <dt className="text-neutral-500 dark:text-neutral-400">QR deep link</dt>
                      <dd className="text-neutral-900 dark:text-neutral-100">
                        {canManageQr ? 'Active · /t/{token}' : 'Managed by Owner'}
                      </dd>
                    </div>
                  </dl>

                  {canManageQr ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => onOpenTableQr(selectedTable)}
                    >
                      <QrCodeIcon className="h-3.5 w-3.5" />
                      {isOwner ? 'View / rotate QR' : 'View QR code'}
                    </Button>
                  ) : null}
                </>
              )}
            </CardContent>
          </>
        ) : (
          <CardContent className="py-8 text-center">
            <div className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-400">
              <MoveIcon className="h-4 w-4" />
            </div>
            <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
              No table selected
            </p>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              {editMode
                ? 'Click any table on the canvas to edit its label, seats, shape, floor, or coordinates.'
                : 'Click any table tile to inspect its seating capacity, shape, and layout coordinates.'}
            </p>
          </CardContent>
        )}
      </Card>

      {/* Floor settings card (Owner edit mode) */}
      {isOwner && editMode && floor ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Floor settings</CardTitle>
              <CardDescription>{floor.name}</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="flex-1" onClick={onRenameFloor}>
              <EditIcon className="h-3.5 w-3.5" />
              Rename
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={floor.tables.length > 0}
              title={
                floor.tables.length > 0
                  ? 'Move or remove all tables on this floor first'
                  : `Delete ${floor.name}`
              }
              onClick={onRequestDeleteFloor}
            >
              <TrashIcon className="h-3.5 w-3.5" />
              Delete
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {/* Hidden tables restore card (Owner edit mode) */}
      {isOwner && editMode && hiddenTables.length > 0 ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Removed tables</CardTitle>
              <CardDescription>Restore hidden tables back onto the floor map.</CardDescription>
            </div>
            <Badge variant="dashed">{hiddenTables.length}</Badge>
          </CardHeader>
          <CardContent className="divide-y divide-neutral-100 py-2 dark:divide-neutral-800">
            {hiddenTables.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-neutral-900 dark:text-neutral-100">
                    {t.label}
                  </p>
                  <p className="tabular-nums text-[11px] text-neutral-500 dark:text-neutral-400">
                    {t.capacity} seats · {TABLE_SHAPE_PRESETS[t.shape].label}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  loading={restoringTableId === t.id}
                  onClick={() => onRestoreTable(t)}
                >
                  <RotateCcwIcon className="h-3 w-3" />
                  Restore
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
