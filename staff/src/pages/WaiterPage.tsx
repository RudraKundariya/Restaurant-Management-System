import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import {
  CheckCircleIcon,
  ClockIcon,
  CloseIcon,
  NavIcon,
  PlusIcon,
  RefreshIcon,
  UsersIcon,
} from '../components/ui/Icons';
import { KpiCard } from '../components/ui/KpiCard';
import { WaiterNewOrderModal } from '../components/waiter/WaiterNewOrderModal';
import { WaiterTableDrawer } from '../components/waiter/WaiterTableDrawer';
import { ApiError, getStoredAccessToken } from '../lib/api';
import { TABLE_STATUS_LABELS } from '../lib/floorApi';
import { createStaffSocket } from '../lib/realtime';
import { formatInr, getWaiterTables, markOrderItemServed, serveReadyOrder } from '../lib/waiterApi';
import type { StaffUser } from '../types/auth';
import type { TableStatus } from '../types/floor';
import type { WaiterFloor, WaiterStats, WaiterTableSummary } from '../types/waiter';

interface WaiterPageProps {
  user: StaffUser;
  searchQuery: string;
}

type RealtimeState = 'connecting' | 'live' | 'reconnecting';

function miniMapTileClasses(status: TableStatus, hasReady: boolean): string {
  if (hasReady) {
    return 'border-2 border-neutral-950 bg-neutral-950 text-white shadow-sm dark:border-white dark:bg-white dark:text-neutral-950';
  }
  switch (status) {
    case 'OCCUPIED':
    case 'PAYMENT_PENDING':
      return 'border-2 border-neutral-950 bg-white text-neutral-950 dark:border-white dark:bg-neutral-900 dark:text-neutral-50';
    case 'NEEDS_CLEANING':
    case 'CLEANING_IN_PROGRESS':
      return 'border border-neutral-300 bg-neutral-100 text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300';
    case 'OUT_OF_SERVICE':
      return 'border border-dashed border-neutral-300 bg-neutral-50 text-neutral-400 dark:border-neutral-700 dark:bg-neutral-900/50 dark:text-neutral-500';
    default:
      return 'border border-dashed border-neutral-300 bg-white text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100';
  }
}

export function WaiterPage({ user, searchQuery }: WaiterPageProps) {
  const [floors, setFloors] = useState<WaiterFloor[]>([]);
  const [stats, setStats] = useState<WaiterStats>({
    totalTables: 0,
    myTablesCount: 0,
    occupiedTablesCount: 0,
    readyItemsCount: 0,
    tablesWithReadyItems: 0,
    activeOrdersCount: 0,
  });
  const [activeFloorId, setActiveFloorId] = useState<string | null>(null);
  const [onlyMyTables, setOnlyMyTables] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [realtimeState, setRealtimeState] = useState<RealtimeState>('connecting');
  const [busyIds, setBusyIds] = useState<string[]>([]);

  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [newOrderTableId, setNewOrderTableId] = useState<string | null>(null);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const loadSnapshot = useCallback(async (mode: 'initial' | 'refresh' | 'silent' = 'initial') => {
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const data = await getWaiterTables();
      setFloors(data.floors);
      setStats(data.stats);
      setError(null);
      setActiveFloorId((prev) => {
        if (prev && data.floors.some((f) => f.id === prev)) return prev;
        return data.floors[0]?.id ?? null;
      });
      if (mode === 'initial' && data.stats.myTablesCount === 0) {
        setOnlyMyTables(false);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to load waiter tables. Check backend connection.',
      );
    } finally {
      if (mode === 'initial') setLoading(false);
      if (mode === 'refresh') setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot('initial');
  }, [loadSnapshot]);

  // Live Socket.IO sync with fresh REST resync on connect/reconnect
  useEffect(() => {
    const token = getStoredAccessToken();
    if (!token) return;

    const socket = createStaffSocket(token);
    let active = true;

    socket.on('connect', () => {
      if (!active) return;
      setRealtimeState('live');
      void loadSnapshot('silent');
    });
    socket.on('disconnect', () => {
      if (active) setRealtimeState('reconnecting');
    });
    socket.on('connect_error', () => {
      if (active) setRealtimeState('reconnecting');
    });
    socket.on('order.placed', () => {
      if (active) void loadSnapshot('silent');
    });
    socket.on('order.updated', () => {
      if (active) void loadSnapshot('silent');
    });
    socket.on('item.status', () => {
      if (active) void loadSnapshot('silent');
    });
    socket.on('table.updated', () => {
      if (active) void loadSnapshot('silent');
    });

    return () => {
      active = false;
      socket.disconnect();
    };
  }, [loadSnapshot]);

  const allTables = useMemo(() => floors.flatMap((f) => f.tables), [floors]);

  const selectedTable = useMemo(
    () => allTables.find((t) => t.id === selectedTableId) ?? null,
    [allTables, selectedTableId],
  );

  const activeFloor = useMemo(
    () => floors.find((f) => f.id === activeFloorId) ?? floors[0] ?? null,
    [floors, activeFloorId],
  );

  const visibleTables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allTables.filter((t) => {
      if (onlyMyTables && stats.myTablesCount > 0 && !t.isAssignedToMe) return false;
      if (q) {
        const hay = `${t.label} ${t.floorName} ${TABLE_STATUS_LABELS[t.status]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Sort: Ready to serve first, then active orders, then occupied, then label
    return [...list].sort((a, b) => {
      if (b.readyItemCount !== a.readyItemCount) return b.readyItemCount - a.readyItemCount;
      if (b.activeOrderCount !== a.activeOrderCount) return b.activeOrderCount - a.activeOrderCount;
      const aOcc = a.status === 'OCCUPIED' || a.status === 'PAYMENT_PENDING' ? 1 : 0;
      const bOcc = b.status === 'OCCUPIED' || b.status === 'PAYMENT_PENDING' ? 1 : 0;
      if (bOcc !== aOcc) return bOcc - aOcc;
      return a.label.localeCompare(b.label);
    });
  }, [allTables, onlyMyTables, stats.myTablesCount, searchQuery]);

  // Mini-map scaled bounds for active floor
  const miniMap = useMemo(() => {
    const tables = activeFloor?.tables ?? [];
    const maxR = Math.max(760, ...tables.map((t) => t.posX + t.width + 40));
    const maxB = Math.max(320, ...tables.map((t) => t.posY + t.height + 40));
    return { tables, maxR, maxB };
  }, [activeFloor]);

  async function handleMarkItemServed(itemId: string) {
    if (busyIds.includes(itemId)) return;
    setBusyIds((prev) => [...prev, itemId]);
    try {
      await markOrderItemServed(itemId);
      await loadSnapshot('silent');
      showNotice('Item marked Served.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to mark item served.');
    } finally {
      setBusyIds((prev) => prev.filter((id) => id !== itemId));
    }
  }

  async function handleServeOrder(orderId: string) {
    if (busyIds.includes(orderId)) return;
    setBusyIds((prev) => [...prev, orderId]);
    try {
      await serveReadyOrder(orderId);
      await loadSnapshot('silent');
      showNotice('Ready items marked Served.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to serve order.');
    } finally {
      setBusyIds((prev) => prev.filter((id) => id !== orderId));
    }
  }

  async function handleServeTableReady(table: WaiterTableSummary) {
    const readyOrderIds = table.orders
      .filter((o) => o.items.some((i) => i.status === 'READY'))
      .map((o) => o.id);
    if (readyOrderIds.length === 0) return;

    setBusyIds((prev) => [...prev, ...readyOrderIds]);
    try {
      await Promise.all(readyOrderIds.map((id) => serveReadyOrder(id)));
      await loadSnapshot('silent');
      showNotice(`Served ready items for ${table.label}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to serve ready items.');
    } finally {
      setBusyIds((prev) => prev.filter((id) => !readyOrderIds.includes(id)));
    }
  }

  function openNewOrder(tableId?: string | null) {
    setNewOrderTableId(tableId ?? null);
    setNewOrderOpen(true);
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
              My tables
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-neutral-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  realtimeState === 'live'
                    ? 'bg-neutral-950 dark:bg-white'
                    : 'animate-pulse bg-neutral-400'
                }`}
              />
              {realtimeState === 'live' ? 'Live' : 'Syncing'}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
            Floor mini-map, fast walk-in ordering, and one-tap Served updates
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {stats.myTablesCount > 0 ? (
            <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-0.5 dark:border-neutral-800 dark:bg-neutral-900">
              <button
                type="button"
                onClick={() => setOnlyMyTables(true)}
                className={`h-8 rounded-md px-3 text-xs font-medium ${
                  onlyMyTables
                    ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                My tables ({stats.myTablesCount})
              </button>
              <button
                type="button"
                onClick={() => setOnlyMyTables(false)}
                className={`h-8 rounded-md px-3 text-xs font-medium ${
                  !onlyMyTables
                    ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                All ({stats.totalTables})
              </button>
            </div>
          ) : null}

          <Button
            variant="outline"
            size="sm"
            loading={refreshing}
            onClick={() => void loadSnapshot('refresh')}
          >
            <RefreshIcon className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button
            size="sm"
            disabled={allTables.length === 0}
            onClick={() => openNewOrder(selectedTableId)}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            New order
          </Button>
        </div>
      </div>

      {notice ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-sm text-neutral-950 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-50"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircleIcon className="h-4 w-4" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss"
            className="opacity-60 hover:opacity-100"
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-neutral-950 bg-neutral-950 px-4 py-2.5 text-sm text-white dark:border-white dark:bg-white dark:text-neutral-950"
        >
          {error}
        </div>
      ) : null}

      {/* KPI Strip */}
      <section aria-label="Waiter summary" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Ready to serve"
          value={String(stats.readyItemsCount)}
          subtitle={`${stats.tablesWithReadyItems} ${stats.tablesWithReadyItems === 1 ? 'table' : 'tables'} waiting`}
          icon={<CheckCircleIcon className="h-3.5 w-3.5" />}
        />
        <KpiCard
          label="Occupied"
          value={`${stats.occupiedTablesCount} / ${stats.totalTables}`}
          subtitle="Active tables on floor"
          icon={<UsersIcon className="h-3.5 w-3.5" />}
        />
        <KpiCard
          label="Active orders"
          value={String(stats.activeOrdersCount)}
          subtitle="Open across dining room"
          icon={<ClockIcon className="h-3.5 w-3.5" />}
        />
        <KpiCard
          label="My assigned"
          value={String(stats.myTablesCount)}
          subtitle={`Assigned to ${user.name}`}
          icon={<NavIcon name="floor" className="h-3.5 w-3.5" />}
        />
      </section>

      {loading ? (
        <Card className="p-10 text-center text-sm text-neutral-500">Loading waiter tables…</Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-12">
          {/* Left: Scaled Mini-Map */}
          <Card className="overflow-hidden xl:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-3 dark:border-neutral-800">
              <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                Floor mini-map
              </p>
              <div className="inline-flex gap-1">
                {floors.map((floor) => (
                  <button
                    key={floor.id}
                    type="button"
                    onClick={() => setActiveFloorId(floor.id)}
                    className={`h-7 rounded-md px-2.5 text-xs font-medium ${
                      floor.id === activeFloor?.id
                        ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                        : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {floor.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4">
              {miniMap.tables.length === 0 ? (
                <p className="py-10 text-center text-xs text-neutral-500">
                  No tables on this floor
                </p>
              ) : (
                <div
                  className="relative w-full overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950"
                  style={{ aspectRatio: `${miniMap.maxR} / ${miniMap.maxB}` }}
                >
                  {miniMap.tables.map((t) => {
                    const hasReady = t.readyItemCount > 0;
                    const shapeClass = t.shape === 'round' ? 'rounded-full' : 'rounded-lg';
                    const isSelected = t.id === selectedTableId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedTableId(t.id)}
                        title={`${t.label} · ${TABLE_STATUS_LABELS[t.status]}${hasReady ? ` · ${t.readyItemCount} ready` : ''}`}
                        style={{
                          left: `${(t.posX / miniMap.maxR) * 100}%`,
                          top: `${(t.posY / miniMap.maxB) * 100}%`,
                          width: `${(t.width / miniMap.maxR) * 100}%`,
                          height: `${(t.height / miniMap.maxB) * 100}%`,
                        }}
                        className={`absolute flex flex-col items-center justify-center p-0.5 text-center transition-shadow ${shapeClass} ${miniMapTileClasses(
                          t.status,
                          hasReady,
                        )} ${
                          isSelected
                            ? 'z-20 ring-2 ring-neutral-950 ring-offset-2 dark:ring-white dark:ring-offset-neutral-950'
                            : 'z-10'
                        }`}
                      >
                        <span className="text-[10px] leading-none font-bold sm:text-xs">
                          {t.label}
                        </span>
                        {hasReady ? (
                          <span className="tabular-nums mt-0.5 text-[9px] leading-none font-bold">
                            {t.readyItemCount}R
                          </span>
                        ) : t.activeOrderCount > 0 ? (
                          <span className="tabular-nums mt-0.5 text-[9px] leading-none opacity-75">
                            {t.activeOrderCount}O
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Monochrome legend */}
              <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] border border-dashed border-neutral-400" />
                  Free
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] border-2 border-neutral-950 dark:border-white" />
                  Occupied
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-neutral-950 dark:bg-white" />
                  Ready to serve
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] border border-neutral-300 bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-800" />
                  Cleaning
                </span>
              </div>
            </div>
          </Card>

          {/* Right: Sorted Table Action List */}
          <div className="space-y-3 xl:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                Tables ({visibleTables.length})
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Sorted by Ready items first
              </p>
            </div>

            {visibleTables.length === 0 ? (
              <Card className="p-8 text-center text-sm text-neutral-500">
                No matching tables found.
              </Card>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {visibleTables.map((table) => {
                  const hasReady = table.readyItemCount > 0;
                  const readyOrderIds = table.orders
                    .filter((o) => o.items.some((i) => i.status === 'READY'))
                    .map((o) => o.id);
                  const serving = readyOrderIds.some((id) => busyIds.includes(id));

                  return (
                    <Card
                      key={table.id}
                      className={`flex flex-col justify-between gap-3 p-4 transition-shadow hover:shadow-md ${
                        hasReady ? 'border-2 border-neutral-950 dark:border-white' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedTableId(table.id)}
                              className="text-lg font-semibold tracking-tight text-neutral-950 hover:underline dark:text-neutral-50"
                            >
                              {table.label}
                            </button>
                            <Badge variant={hasReady ? 'solid' : 'outline'}>
                              {TABLE_STATUS_LABELS[table.status]}
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                            {table.floorName} ·{' '}
                            {table.guestCount
                              ? `${table.guestCount} / ${table.capacity} guests`
                              : `${table.capacity} seats`}
                          </p>
                        </div>

                        {table.openBillTotal > 0 ? (
                          <span className="tabular-nums text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                            {formatInr(table.openBillTotal)}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {hasReady ? (
                          <Badge variant="solid">{table.readyItemCount} ready to serve</Badge>
                        ) : null}
                        {table.preparingItemCount > 0 ? (
                          <Badge variant="outline">{table.preparingItemCount} preparing</Badge>
                        ) : null}
                        {table.pendingItemCount > 0 ? (
                          <Badge variant="outline">{table.pendingItemCount} queued</Badge>
                        ) : null}
                        {!hasReady &&
                        table.preparingItemCount === 0 &&
                        table.pendingItemCount === 0 &&
                        table.servedItemCount > 0 ? (
                          <Badge variant="outline">{table.servedItemCount} served</Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {hasReady ? (
                          <Button
                            size="sm"
                            loading={serving}
                            onClick={() => void handleServeTableReady(table)}
                          >
                            <CheckCircleIcon className="h-3.5 w-3.5" />
                            Serve ({table.readyItemCount})
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant={hasReady ? 'outline' : 'primary'}
                          disabled={table.status === 'OUT_OF_SERVICE'}
                          onClick={() => openNewOrder(table.id)}
                        >
                          <PlusIcon className="h-3.5 w-3.5" />
                          Order
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedTableId(table.id)}
                        >
                          Details
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Table details & per-item Mark served drawer */}
      <WaiterTableDrawer
        table={selectedTable}
        busyIds={busyIds}
        onClose={() => setSelectedTableId(null)}
        onNewOrder={(tableId) => openNewOrder(tableId)}
        onMarkItemServed={(itemId) => void handleMarkItemServed(itemId)}
        onServeOrder={(orderId) => void handleServeOrder(orderId)}
      />

      {/* Fast walk-in new-order modal */}
      <WaiterNewOrderModal
        open={newOrderOpen}
        restaurantId={user.restaurantId}
        tables={allTables}
        initialTableId={newOrderTableId}
        onClose={() => setNewOrderOpen(false)}
        onOrderPlaced={(order) => {
          showNotice(`Order #${order.orderNo} sent to kitchen for ${order.tableLabel ?? 'table'}.`);
          void loadSnapshot('silent');
        }}
      />
    </div>
  );
}
