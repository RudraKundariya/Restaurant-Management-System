import { useCallback, useEffect, useMemo, useState } from 'react';
import { FloorCanvas } from '../components/floor/FloorCanvas';
import { FloorFormModal } from '../components/floor/FloorFormModal';
import { QrSheetModal } from '../components/floor/QrSheetModal';
import { TableFormModal } from '../components/floor/TableFormModal';
import { TableInspectorPanel } from '../components/floor/TableInspectorPanel';
import { TableQrModal } from '../components/floor/TableQrModal';
import { ConfirmActionModal } from '../components/menu/ConfirmActionModal';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import {
  CheckCircleIcon,
  CloseIcon,
  EditIcon,
  GridIcon,
  NavIcon,
  PlusIcon,
  QrCodeIcon,
  RefreshIcon,
  SaveIcon,
  UndoIcon,
} from '../components/ui/Icons';
import { KpiCard } from '../components/ui/KpiCard';
import { ApiError } from '../lib/api';
import {
  createTable,
  deactivateTable,
  deleteFloor,
  findOpenTablePosition,
  getFloorSnapshot,
  getNextTableLabel,
  listAdminTables,
  updateTable,
} from '../lib/floorApi';
import type { StaffUser } from '../types/auth';
import type { Floor, FloorTable, UpdateTableInput } from '../types/floor';

interface FloorPageProps {
  user: StaffUser;
  searchQuery: string;
}

interface Notice {
  kind: 'success' | 'error';
  message: string;
}

type ConfirmTarget =
  | { kind: 'discard' }
  | { kind: 'delete-floor'; floor: Floor }
  | { kind: 'delete-table'; table: FloorTable }
  | null;

const EDITABLE_FIELDS: Array<keyof UpdateTableInput & keyof FloorTable> = [
  'floorId',
  'label',
  'capacity',
  'shape',
  'posX',
  'posY',
  'width',
  'height',
];

const GRID_SIZE = 10;

function pickTableDiff(original: FloorTable, candidate: FloorTable): UpdateTableInput | null {
  const diff: UpdateTableInput = {};
  let changed = false;
  for (const field of EDITABLE_FIELDS) {
    const origVal = original[field];
    const nextVal = candidate[field];
    if (origVal !== nextVal) {
      if (field === 'floorId') diff.floorId = candidate.floorId;
      if (field === 'label') diff.label = candidate.label.trim();
      if (field === 'capacity') diff.capacity = candidate.capacity;
      if (field === 'shape') diff.shape = candidate.shape;
      if (field === 'posX') diff.posX = candidate.posX;
      if (field === 'posY') diff.posY = candidate.posY;
      if (field === 'width') diff.width = candidate.width;
      if (field === 'height') diff.height = candidate.height;
      changed = true;
    }
  }
  return changed ? diff : null;
}

export function FloorPage({ user, searchQuery }: FloorPageProps) {
  const isOwner = user.role === 'OWNER';
  const canManageQr = user.role === 'OWNER' || user.role === 'MANAGER';

  const [floors, setFloors] = useState<Floor[]>([]);
  const [hiddenTables, setHiddenTables] = useState<FloorTable[]>([]);
  const [activeFloorId, setActiveFloorId] = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [dirtyEdits, setDirtyEdits] = useState<Record<string, Partial<FloorTable>>>({});

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingLayout, setSavingLayout] = useState(false);
  const [restoringTableId, setRestoringTableId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Modals
  const [floorModalOpen, setFloorModalOpen] = useState(false);
  const [editingFloor, setEditingFloor] = useState<Floor | null>(null);
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [qrSheetModalOpen, setQrSheetModalOpen] = useState(false);
  const [qrTable, setQrTable] = useState<FloorTable | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget>(null);

  const showNotice = useCallback((kind: Notice['kind'], message: string) => {
    setNotice({ kind, message });
  }, []);

  useEffect(() => {
    if (!notice || notice.kind !== 'success') return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const loadSnapshot = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (mode === 'initial') {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setLoadError(null);

      try {
        const snapshot = await getFloorSnapshot();
        setFloors(snapshot.floors);
        setActiveFloorId((prev) => {
          if (prev && snapshot.floors.some((f) => f.id === prev)) return prev;
          return snapshot.floors[0]?.id ?? null;
        });

        if (isOwner) {
          try {
            const adminTables = await listAdminTables(true);
            setHiddenTables(adminTables.filter((t) => !t.isActive));
          } catch {
            // Keep existing hiddenTables if admin list fails
          }
        }
      } catch (err) {
        setLoadError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load floor layout. Make sure the backend API is running.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isOwner],
  );

  useEffect(() => {
    void loadSnapshot('initial');
  }, [loadSnapshot]);

  // Base lookup of server tables
  const baseTablesById = useMemo(() => {
    const map = new Map<string, FloorTable>();
    for (const floor of floors) {
      for (const table of floor.tables) {
        map.set(table.id, table);
      }
    }
    return map;
  }, [floors]);

  // Overlay local unsaved edits onto the server floors snapshot
  const mergedFloors = useMemo<Floor[]>(() => {
    const allMergedTables: FloorTable[] = [];
    for (const floor of floors) {
      for (const table of floor.tables) {
        const patch = dirtyEdits[table.id];
        allMergedTables.push(patch ? { ...table, ...patch } : table);
      }
    }

    return floors.map((floor) => ({
      ...floor,
      tables: allMergedTables
        .filter((t) => t.floorId === floor.id)
        .sort((a, b) => a.label.localeCompare(b.label)),
    }));
  }, [floors, dirtyEdits]);

  const dirtyTableIds = useMemo(() => {
    const set = new Set<string>();
    for (const [id, patch] of Object.entries(dirtyEdits)) {
      const original = baseTablesById.get(id);
      if (!original) continue;
      if (pickTableDiff(original, { ...original, ...patch })) {
        set.add(id);
      }
    }
    return set;
  }, [dirtyEdits, baseTablesById]);

  const dirtyCount = dirtyTableIds.size;

  // Warn before closing tab with unsaved layout changes
  useEffect(() => {
    if (dirtyCount === 0) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirtyCount]);

  const activeFloor = useMemo(
    () => mergedFloors.find((f) => f.id === activeFloorId) ?? mergedFloors[0] ?? null,
    [mergedFloors, activeFloorId],
  );

  const selectedTable = useMemo(() => {
    if (!selectedTableId) return null;
    for (const f of mergedFloors) {
      const found = f.tables.find((t) => t.id === selectedTableId);
      if (found) return found;
    }
    return null;
  }, [mergedFloors, selectedTableId]);

  const allExistingLabels = useMemo(() => {
    const activeLabels = mergedFloors.flatMap((f) => f.tables.map((t) => t.label));
    const hiddenLabels = hiddenTables.map((t) => t.label);
    return [...activeLabels, ...hiddenLabels];
  }, [mergedFloors, hiddenTables]);

  // Overall KPI metrics (live from DB)
  const kpis = useMemo(() => {
    const allTables = mergedFloors.flatMap((f) => f.tables);
    const totalTables = allTables.length;
    const totalSeats = allTables.reduce((sum, t) => sum + t.capacity, 0);
    const occupiedTables = allTables.filter(
      (t) => t.status === 'OCCUPIED' || t.status === 'PAYMENT_PENDING',
    ).length;
    const freeTables = allTables.filter((t) => t.status === 'AVAILABLE').length;
    const pct = totalTables > 0 ? Math.round((occupiedTables / totalTables) * 100) : 0;
    return { totalTables, totalSeats, occupiedTables, freeTables, pct };
  }, [mergedFloors]);

  const handleUpdateTableLocal = useCallback(
    (tableId: string, patch: Partial<FloorTable>) => {
      const original = baseTablesById.get(tableId);
      if (!original) return;

      setDirtyEdits((prev) => {
        const mergedPatch = { ...(prev[tableId] ?? {}), ...patch };
        const candidate = { ...original, ...mergedPatch };
        const diff = pickTableDiff(original, candidate);
        if (!diff) {
          const next = { ...prev };
          delete next[tableId];
          return next;
        }
        return { ...prev, [tableId]: mergedPatch };
      });

      // Follow table across floor tabs when reassigned via inspector
      if (patch.floorId && patch.floorId !== activeFloorId) {
        setActiveFloorId(patch.floorId);
      }
    },
    [baseTablesById, activeFloorId],
  );

  // Keyboard arrow nudging in Owner edit mode
  useEffect(() => {
    if (!editMode || !selectedTableId) return;

    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const step = event.shiftKey ? 1 : GRID_SIZE;
      if (!selectedTable) return;

      let dx = 0;
      let dy = 0;
      if (event.key === 'ArrowLeft') dx = -step;
      else if (event.key === 'ArrowRight') dx = step;
      else if (event.key === 'ArrowUp') dy = -step;
      else if (event.key === 'ArrowDown') dy = step;
      else return;

      event.preventDefault();
      handleUpdateTableLocal(selectedTable.id, {
        posX: Math.max(0, selectedTable.posX + dx),
        posY: Math.max(0, selectedTable.posY + dy),
      });
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editMode, selectedTableId, selectedTable, handleUpdateTableLocal]);

  async function handleSaveLayout() {
    if (!isOwner || dirtyCount === 0) return;

    const updates: Array<{ id: string; label: string; payload: UpdateTableInput }> = [];
    const seenLabels = new Set<string>();

    // Validate all tables across all floors (prevents saving duplicate labels)
    for (const floor of mergedFloors) {
      for (const table of floor.tables) {
        const trimmedLabel = table.label.trim();
        if (!trimmedLabel) {
          showNotice('error', 'Every table must have a non-empty label.');
          setActiveFloorId(floor.id);
          setSelectedTableId(table.id);
          return;
        }
        const key = trimmedLabel.toLowerCase();
        if (seenLabels.has(key)) {
          showNotice('error', `Duplicate table label "${trimmedLabel}". Make each label unique.`);
          setActiveFloorId(floor.id);
          setSelectedTableId(table.id);
          return;
        }
        seenLabels.add(key);

        if (dirtyTableIds.has(table.id)) {
          if (!Number.isInteger(table.capacity) || table.capacity < 1 || table.capacity > 50) {
            showNotice('error', `Table "${trimmedLabel}": seats must be between 1 and 50.`);
            setActiveFloorId(floor.id);
            setSelectedTableId(table.id);
            return;
          }
          if (table.posX < 0 || table.posY < 0 || table.width < 20 || table.height < 20) {
            showNotice(
              'error',
              `Table "${trimmedLabel}": invalid position or size (min size 20×20px).`,
            );
            setActiveFloorId(floor.id);
            setSelectedTableId(table.id);
            return;
          }

          const original = baseTablesById.get(table.id);
          if (original) {
            const payload = pickTableDiff(original, table);
            if (payload) {
              updates.push({ id: table.id, label: trimmedLabel, payload });
            }
          }
        }
      }
    }

    if (updates.length === 0) {
      setDirtyEdits({});
      return;
    }

    setSavingLayout(true);
    const results = await Promise.allSettled(updates.map((u) => updateTable(u.id, u.payload)));

    const savedIds = new Set<string>();
    const failures: string[] = [];
    results.forEach((result, idx) => {
      if (result.status === 'fulfilled') {
        savedIds.add(updates[idx].id);
      } else {
        const msg = result.reason instanceof ApiError ? result.reason.message : 'failed to save';
        failures.push(`${updates[idx].label}: ${msg}`);
      }
    });

    setDirtyEdits((prev) => {
      const next = { ...prev };
      for (const id of savedIds) {
        delete next[id];
      }
      return next;
    });

    await loadSnapshot('refresh');
    setSavingLayout(false);

    if (failures.length > 0) {
      showNotice(
        'error',
        `Saved ${savedIds.size} of ${updates.length} table(s). Failed — ${failures.join('; ')}`,
      );
    } else {
      showNotice(
        'success',
        `Saved layout (${savedIds.size} ${savedIds.size === 1 ? 'table' : 'tables'} updated).`,
      );
    }
  }

  function handleDiscardEdits() {
    setDirtyEdits({});
    showNotice('success', 'Discarded unsaved layout changes.');
  }

  function handleExitEditMode() {
    if (dirtyCount > 0) {
      setConfirmTarget({ kind: 'discard' });
      return;
    }
    setEditMode(false);
  }

  async function handleDuplicateTable(source: FloorTable) {
    const floorTables = activeFloor?.tables ?? [];
    const nextLabel = getNextTableLabel(allExistingLabels);
    const { posX, posY } = findOpenTablePosition(floorTables, source.width, source.height);

    try {
      const created = await createTable({
        floorId: source.floorId,
        label: nextLabel,
        capacity: source.capacity,
        shape: source.shape,
        posX,
        posY,
        width: source.width,
        height: source.height,
      });
      await loadSnapshot('refresh');
      setActiveFloorId(created.floorId);
      setSelectedTableId(created.id);
      showNotice('success', `Duplicated "${source.label}" as "${created.label}".`);
    } catch (err) {
      showNotice('error', err instanceof ApiError ? err.message : 'Unable to duplicate table.');
    }
  }

  async function handleRestoreTable(table: FloorTable) {
    setRestoringTableId(table.id);
    try {
      const restored = await updateTable(table.id, { isActive: true });
      await loadSnapshot('refresh');
      setActiveFloorId(restored.floorId);
      setSelectedTableId(restored.id);
      showNotice('success', `Restored table "${restored.label}".`);
    } catch (err) {
      showNotice('error', err instanceof ApiError ? err.message : 'Unable to restore table.');
    } finally {
      setRestoringTableId(null);
    }
  }

  async function handleConfirmAction() {
    if (!confirmTarget) return;

    if (confirmTarget.kind === 'discard') {
      setDirtyEdits({});
      setEditMode(false);
      setConfirmTarget(null);
      return;
    }

    setConfirming(true);
    try {
      if (confirmTarget.kind === 'delete-floor') {
        await deleteFloor(confirmTarget.floor.id);
        setSelectedTableId(null);
        await loadSnapshot('refresh');
        showNotice('success', `Deleted floor "${confirmTarget.floor.name}".`);
      } else if (confirmTarget.kind === 'delete-table') {
        await deactivateTable(confirmTarget.table.id);
        setDirtyEdits((prev) => {
          const next = { ...prev };
          delete next[confirmTarget.table.id];
          return next;
        });
        if (selectedTableId === confirmTarget.table.id) {
          setSelectedTableId(null);
        }
        await loadSnapshot('refresh');
        showNotice('success', `Removed table "${confirmTarget.table.label}" from the floor.`);
      }
      setConfirmTarget(null);
    } catch (err) {
      showNotice(
        'error',
        err instanceof ApiError ? err.message : 'Unable to complete action. Please try again.',
      );
    } finally {
      setConfirming(false);
    }
  }

  const nextFloorSortOrder =
    floors.length > 0 ? Math.max(...floors.map((f) => f.sortOrder)) + 1 : 1;

  const confirmTitle =
    confirmTarget?.kind === 'discard'
      ? 'Discard unsaved changes?'
      : confirmTarget?.kind === 'delete-floor'
        ? `Delete "${confirmTarget.floor.name}"?`
        : confirmTarget?.kind === 'delete-table'
          ? `Remove "${confirmTarget.table.label}"?`
          : '';

  const confirmDescription =
    confirmTarget?.kind === 'discard'
      ? `You have ${dirtyCount} unsaved table change(s). Leaving edit mode will discard them and revert to the saved database layout.`
      : confirmTarget?.kind === 'delete-floor'
        ? 'This empty floor will be permanently deleted.'
        : confirmTarget?.kind === 'delete-table'
          ? confirmTarget.table.status !== 'AVAILABLE'
            ? `This table is currently marked "${confirmTarget.table.status}". Removing it hides it from the floor map until restored under Removed tables.`
            : 'This table will be hidden from the floor map and can be restored anytime under Removed tables.'
          : '';

  const confirmLabel =
    confirmTarget?.kind === 'discard'
      ? 'Discard & exit'
      : confirmTarget?.kind === 'delete-floor'
        ? 'Delete floor'
        : 'Remove table';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
              {editMode ? 'Table designer' : 'Live floor'}
            </h1>
            {!isOwner ? <Badge variant="outline">Read-only</Badge> : null}
            {dirtyCount > 0 ? (
              <Badge variant="solid">
                {dirtyCount} unsaved {dirtyCount === 1 ? 'change' : 'changes'}
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
            {editMode
              ? 'Drag tables to match your dining room, adjust shapes & seats, then save to database'
              : isOwner
                ? 'Tap a table to inspect details · Click Edit layout to redesign floors'
                : 'Tap a table to inspect seating & status · Only the Owner can edit floor layouts'}
          </p>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {!editMode ? (
            <>
              <Button
                variant="outline"
                size="sm"
                loading={refreshing}
                onClick={() => void loadSnapshot('refresh')}
              >
                <RefreshIcon className="h-3.5 w-3.5" />
                Refresh
              </Button>
              {canManageQr ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={kpis.totalTables === 0}
                  onClick={() => setQrSheetModalOpen(true)}
                >
                  <QrCodeIcon className="h-3.5 w-3.5" />
                  QR Sheet (PDF)
                </Button>
              ) : null}
              {isOwner ? (
                <Button variant="primary" size="sm" onClick={() => setEditMode(true)}>
                  <EditIcon className="h-3.5 w-3.5" />
                  Edit layout
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <Button
                variant={snapEnabled ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => setSnapEnabled((prev) => !prev)}
                title="Toggle 10px grid snapping"
              >
                <GridIcon className="h-3.5 w-3.5" />
                Snap {snapEnabled ? 'on' : 'off'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={floors.length === 0}
                onClick={() => setTableModalOpen(true)}
              >
                <PlusIcon className="h-3.5 w-3.5" />
                Add table
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={dirtyCount === 0 || savingLayout}
                onClick={handleDiscardEdits}
              >
                <UndoIcon className="h-3.5 w-3.5" />
                Discard
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={savingLayout}
                disabled={dirtyCount === 0}
                onClick={() => void handleSaveLayout()}
              >
                <SaveIcon className="h-3.5 w-3.5" />
                Save layout
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={savingLayout}
                onClick={handleExitEditMode}
              >
                Done
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Inline feedback notice */}
      {notice ? (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm ${
            notice.kind === 'error'
              ? 'border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950'
              : 'border-neutral-200 bg-white text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.kind === 'success' ? <CheckCircleIcon className="h-4 w-4 shrink-0" /> : null}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
            className="rounded p-0.5 opacity-70 hover:opacity-100"
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Floor tabs */}
      {!loading && !loadError ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Floors"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-neutral-200 bg-white p-1 dark:border-neutral-800 dark:bg-neutral-900"
          >
            {mergedFloors.map((floor) => {
              const active = floor.id === activeFloor?.id;
              return (
                <button
                  key={floor.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => {
                    setActiveFloorId(floor.id);
                    setSelectedTableId(null);
                  }}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white'
                  }`}
                >
                  <span>{floor.name}</span>
                  <span
                    className={`tabular-nums rounded-full px-1.5 py-0 text-[10px] ${
                      active
                        ? 'bg-white/20 text-white dark:bg-neutral-950/15 dark:text-neutral-950'
                        : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400'
                    }`}
                  >
                    {floor.tables.length}
                  </span>
                </button>
              );
            })}

            {isOwner && editMode ? (
              <button
                type="button"
                onClick={() => {
                  setEditingFloor(null);
                  setFloorModalOpen(true);
                }}
                aria-label="Add floor"
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                Add floor
              </button>
            ) : null}
          </div>

          {activeFloor ? (
            <p className="tabular-nums text-xs text-neutral-500 dark:text-neutral-400">
              {activeFloor.tables.reduce((sum, t) => sum + t.capacity, 0)} seats on{' '}
              {activeFloor.name}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* KPI cards */}
      {!loading && !loadError ? (
        <section aria-label="Floor summary" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Occupied"
            value={`${kpis.occupiedTables} / ${kpis.totalTables}`}
            subtitle={`${kpis.pct}% tables occupied`}
            icon={<NavIcon name="floor" className="h-3.5 w-3.5" />}
          />
          <KpiCard
            label="Total seats"
            value={String(kpis.totalSeats)}
            subtitle={`Across ${mergedFloors.length} ${mergedFloors.length === 1 ? 'floor' : 'floors'}`}
            icon={<NavIcon name="staff" className="h-3.5 w-3.5" />}
          />
          <KpiCard
            label="Free tables"
            value={String(kpis.freeTables)}
            subtitle="Ready to seat"
            icon={<CheckCircleIcon className="h-3.5 w-3.5" />}
          />
          <KpiCard
            label="Capacity"
            value={`${kpis.pct}%`}
            subtitle={editMode ? 'Live layout editor active' : 'Live snapshot from /api/v1/floor'}
            icon={<NavIcon name="dashboard" className="h-3.5 w-3.5" />}
          />
        </section>
      ) : null}

      {/* Main workspace */}
      {loading ? (
        <Card className="p-10 text-center">
          <div className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-neutral-950 border-t-transparent dark:border-white dark:border-t-transparent" />
          <p className="text-sm text-neutral-500 dark:text-neutral-400">Loading floor layout...</p>
        </Card>
      ) : loadError ? (
        <Card className="p-10 text-center">
          <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">{loadError}</p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Verify the backend server and database are running, then retry.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => void loadSnapshot('initial')}
          >
            <RefreshIcon className="h-3.5 w-3.5" />
            Retry
          </Button>
        </Card>
      ) : !activeFloor ? (
        <Card className="p-12 text-center">
          <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
            No floors configured yet
          </p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            {isOwner
              ? 'Create your first floor (e.g. Indoor) to begin arranging tables.'
              : 'Ask the Owner to create a floor and lay out tables.'}
          </p>
          {isOwner ? (
            <Button
              variant="primary"
              size="sm"
              className="mt-4"
              onClick={() => {
                setEditMode(true);
                setEditingFloor(null);
                setFloorModalOpen(true);
              }}
            >
              <PlusIcon className="h-3.5 w-3.5" />
              Create first floor
            </Button>
          ) : null}
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <FloorCanvas
            floorName={activeFloor.name}
            tables={activeFloor.tables}
            selectedTableId={selectedTableId}
            dirtyTableIds={dirtyTableIds}
            editMode={editMode && isOwner}
            snapEnabled={snapEnabled}
            gridSize={GRID_SIZE}
            searchQuery={searchQuery}
            onSelectTable={setSelectedTableId}
            onUpdateTableLocal={handleUpdateTableLocal}
            onRequestAddTable={() => setTableModalOpen(true)}
          />

          <TableInspectorPanel
            floor={activeFloor}
            allFloors={mergedFloors}
            selectedTable={selectedTable}
            isDirty={selectedTable ? dirtyTableIds.has(selectedTable.id) : false}
            editMode={editMode && isOwner}
            isOwner={isOwner}
            canManageQr={canManageQr}
            hiddenTables={hiddenTables}
            restoringTableId={restoringTableId}
            onUpdateTableLocal={handleUpdateTableLocal}
            onDuplicateTable={(table) => void handleDuplicateTable(table)}
            onRequestDeleteTable={(table) => setConfirmTarget({ kind: 'delete-table', table })}
            onRestoreTable={(table) => void handleRestoreTable(table)}
            onRenameFloor={() => {
              setEditingFloor(activeFloor);
              setFloorModalOpen(true);
            }}
            onRequestDeleteFloor={() =>
              setConfirmTarget({ kind: 'delete-floor', floor: activeFloor })
            }
            onOpenTableQr={(table) => setQrTable(table)}
          />
        </div>
      )}

      {/* Floor modal */}
      <FloorFormModal
        open={floorModalOpen}
        floor={editingFloor}
        nextSortOrder={nextFloorSortOrder}
        onClose={() => setFloorModalOpen(false)}
        onSaved={(message, createdFloorId) => {
          showNotice('success', message);
          if (createdFloorId) {
            setActiveFloorId(createdFloorId);
            setSelectedTableId(null);
          }
          void loadSnapshot('refresh');
        }}
      />

      {/* New table modal */}
      <TableFormModal
        open={tableModalOpen}
        floors={mergedFloors}
        defaultFloorId={activeFloor?.id ?? null}
        allExistingLabels={allExistingLabels}
        onClose={() => setTableModalOpen(false)}
        onCreated={(created) => {
          setActiveFloorId(created.floorId);
          setSelectedTableId(created.id);
          showNotice('success', `Added table "${created.label}". Drag it to position and save.`);
          void loadSnapshot('refresh');
        }}
      />

      {/* Printable QR Sheet modal */}
      <QrSheetModal
        open={qrSheetModalOpen}
        floors={mergedFloors}
        activeFloorId={activeFloor?.id ?? null}
        onClose={() => setQrSheetModalOpen(false)}
        onGenerated={(message) => showNotice('success', message)}
      />

      {/* Single table QR preview & rotate modal */}
      <TableQrModal
        open={qrTable !== null}
        table={qrTable}
        isOwner={isOwner}
        onClose={() => setQrTable(null)}
        onRotated={(message) => showNotice('success', message)}
      />

      {/* Confirmation modal */}
      <ConfirmActionModal
        open={confirmTarget !== null}
        title={confirmTitle}
        description={confirmDescription}
        confirmLabel={confirmLabel}
        loading={confirming}
        onConfirm={() => void handleConfirmAction()}
        onClose={() => setConfirmTarget(null)}
      />
    </div>
  );
}
