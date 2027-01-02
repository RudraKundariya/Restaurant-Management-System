import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { CheckCircleIcon, CloseIcon, PlusIcon, RefreshIcon } from '../components/ui/Icons';
import { WaiterNewOrderModal } from '../components/waiter/WaiterNewOrderModal';
import { ApiError, getStoredAccessToken } from '../lib/api';
import { createStaffSocket } from '../lib/realtime';
import {
  formatInr,
  getWaiterOrders,
  getWaiterTables,
  markOrderItemServed,
  serveReadyOrder,
} from '../lib/waiterApi';
import type { StaffUser } from '../types/auth';
import type { KitchenOrderItem, KitchenTicket } from '../types/kitchen';
import type { WaiterTableSummary } from '../types/waiter';

interface OrdersPageProps {
  user: StaffUser;
  searchQuery: string;
}

type OrderFilterTab = 'active' | 'ready' | 'served' | 'all';

const ITEM_LABELS: Record<KitchenOrderItem['status'], string> = {
  PENDING: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
  CANCELLED: 'Cancelled',
};

export function OrdersPage({ user, searchQuery }: OrdersPageProps) {
  const [orders, setOrders] = useState<KitchenTicket[]>([]);
  const [tables, setTables] = useState<WaiterTableSummary[]>([]);
  const [tab, setTab] = useState<OrderFilterTab>('active');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<string[]>([]);
  const [newOrderOpen, setNewOrderOpen] = useState(false);

  const loadOrders = useCallback(async (mode: 'initial' | 'refresh' | 'silent' = 'initial') => {
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const [ordersRes, tablesRes] = await Promise.all([getWaiterOrders(), getWaiterTables()]);
      setOrders(ordersRes.orders);
      setTables(tablesRes.floors.flatMap((f) => f.tables));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load orders.');
    } finally {
      if (mode === 'initial') setLoading(false);
      if (mode === 'refresh') setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders('initial');
  }, [loadOrders]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    const token = getStoredAccessToken();
    if (!token) return;
    const socket = createStaffSocket(token);
    let active = true;

    const refresh = () => {
      if (active) void loadOrders('silent');
    };

    socket.on('connect', refresh);
    socket.on('order.placed', refresh);
    socket.on('order.updated', refresh);
    socket.on('item.status', refresh);

    return () => {
      active = false;
      socket.disconnect();
    };
  }, [loadOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      const hasReady = order.items.some((i) => i.status === 'READY');
      if (tab === 'active' && (order.status === 'SERVED' || order.status === 'CANCELLED')) {
        return false;
      }
      if (tab === 'ready' && !hasReady) return false;
      if (tab === 'served' && order.status !== 'SERVED') return false;

      if (q) {
        const hay = [
          order.tableLabel ?? '',
          `#${order.orderNo}`,
          order.placedByType,
          ...order.items.map((i) => i.name),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, tab, searchQuery]);

  async function handleMarkItemServed(itemId: string) {
    if (busyIds.includes(itemId)) return;
    setBusyIds((prev) => [...prev, itemId]);
    try {
      await markOrderItemServed(itemId);
      await loadOrders('silent');
      setNotice('Item marked Served.');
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
      await loadOrders('silent');
      setNotice('Ready items marked Served.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to serve order.');
    } finally {
      setBusyIds((prev) => prev.filter((id) => id !== orderId));
    }
  }

  const tabs: Array<{ id: OrderFilterTab; label: string }> = [
    { id: 'active', label: 'Active' },
    { id: 'ready', label: 'Ready' },
    { id: 'served', label: 'Served today' },
    { id: 'all', label: 'All' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
            Orders
          </h1>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
            Live guest & waiter rounds · Take walk-in orders and mark ready dishes Served
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            loading={refreshing}
            onClick={() => void loadOrders('refresh')}
          >
            <RefreshIcon className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button size="sm" disabled={tables.length === 0} onClick={() => setNewOrderOpen(true)}>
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

      <div className="inline-flex rounded-xl border border-neutral-200 bg-white p-1 dark:border-neutral-800 dark:bg-neutral-900">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors ${
              tab === item.id
                ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <Card className="p-10 text-center text-sm text-neutral-500">Loading orders…</Card>
      ) : filteredOrders.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
            No orders in this view
          </p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            New guest or waiter orders will appear here live.
          </p>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredOrders.map((order) => {
            const readyCount = order.items.filter((i) => i.status === 'READY').length;
            const servingOrder = busyIds.includes(order.id);
            return (
              <Card
                key={order.id}
                className={`overflow-hidden ${readyCount > 0 ? 'border-2 border-neutral-950 dark:border-white' : ''}`}
              >
                <div className="flex items-center justify-between gap-2 border-b border-neutral-100 px-4 py-3 dark:border-neutral-800">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-semibold text-neutral-950 dark:text-neutral-50">
                        {order.tableLabel ?? 'Table'}
                      </span>
                      <span className="tabular-nums text-xs text-neutral-500 dark:text-neutral-400">
                        #{order.orderNo}
                      </span>
                      <Badge variant="outline">
                        {order.placedByType === 'STAFF' ? 'Waiter' : 'Guest'}
                      </Badge>
                    </div>
                    <p className="tabular-nums text-[11px] text-neutral-500 dark:text-neutral-400">
                      {new Date(order.placedAt).toLocaleTimeString('en-IN', {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>

                  {readyCount > 0 ? (
                    <Button
                      size="sm"
                      loading={servingOrder}
                      onClick={() => void handleServeOrder(order.id)}
                    >
                      Serve ({readyCount})
                    </Button>
                  ) : (
                    <Badge variant="outline">{order.status}</Badge>
                  )}
                </div>

                <ul className="divide-y divide-neutral-100 px-4 dark:divide-neutral-800">
                  {order.items.map((item) => {
                    const isReady = item.status === 'READY';
                    const isBusy = busyIds.includes(item.id) || servingOrder;
                    return (
                      <li
                        key={item.id}
                        className={`flex items-start justify-between gap-2 py-2.5 ${
                          item.status === 'CANCELLED' ? 'opacity-50 line-through' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
                            <span className="tabular-nums mr-1 font-semibold">
                              {item.quantity}×
                            </span>
                            {item.name}
                            {item.variantName ? ` (${item.variantName})` : ''}
                          </p>
                          <div className="mt-1">
                            <Badge variant={isReady ? 'solid' : 'outline'}>
                              {ITEM_LABELS[item.status]}
                            </Badge>
                          </div>
                        </div>

                        {isReady ? (
                          <Button
                            size="sm"
                            variant="outline"
                            loading={isBusy}
                            onClick={() => void handleMarkItemServed(item.id)}
                          >
                            Served
                          </Button>
                        ) : (
                          <span className="tabular-nums text-xs text-neutral-500 dark:text-neutral-400">
                            {formatInr(item.lineTotal)}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <div className="flex items-center justify-between border-t border-neutral-100 px-4 py-2.5 text-xs dark:border-neutral-800">
                  <span className="text-neutral-500 dark:text-neutral-400">Total incl. GST</span>
                  <span className="tabular-nums font-semibold text-neutral-950 dark:text-neutral-50">
                    {formatInr(order.total)}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <WaiterNewOrderModal
        open={newOrderOpen}
        restaurantId={user.restaurantId}
        tables={tables}
        onClose={() => setNewOrderOpen(false)}
        onOrderPlaced={(order) => {
          setNotice(`Order #${order.orderNo} sent to kitchen for ${order.tableLabel ?? 'table'}.`);
          void loadOrders('silent');
        }}
      />
    </div>
  );
}
