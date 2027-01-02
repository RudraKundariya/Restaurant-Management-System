import { TABLE_STATUS_LABELS } from '../../lib/floorApi';
import { formatInr } from '../../lib/waiterApi';
import type { KitchenOrderItem, KitchenTicket } from '../../types/kitchen';
import type { WaiterTableSummary } from '../../types/waiter';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { CheckCircleIcon, CloseIcon, PlusIcon, UsersIcon } from '../ui/Icons';

interface WaiterTableDrawerProps {
  table: WaiterTableSummary | null;
  busyIds: string[];
  onClose: () => void;
  onNewOrder: (tableId: string) => void;
  onMarkItemServed: (itemId: string) => void;
  onServeOrder: (orderId: string) => void;
}

const ITEM_STATUS_LABELS: Record<KitchenOrderItem['status'], string> = {
  PENDING: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
  CANCELLED: 'Cancelled',
};

export function WaiterTableDrawer({
  table,
  busyIds,
  onClose,
  onNewOrder,
  onMarkItemServed,
  onServeOrder,
}: WaiterTableDrawerProps) {
  if (!table) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="waiter-table-drawer-title"
      className="fixed inset-0 z-40 flex justify-end bg-neutral-950/50 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="waiter-table-drawer-title"
                className="text-xl font-semibold text-neutral-950 dark:text-neutral-50"
              >
                {table.label}
              </h2>
              <Badge variant={table.readyItemCount > 0 ? 'solid' : 'outline'}>
                {TABLE_STATUS_LABELS[table.status]}
              </Badge>
              {table.readyItemCount > 0 ? (
                <Badge variant="solid">{table.readyItemCount} ready</Badge>
              ) : null}
            </div>
            <p className="mt-1 inline-flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
              <span>{table.floorName}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <UsersIcon className="h-3.5 w-3.5" />
                {table.guestCount
                  ? `${table.guestCount} / ${table.capacity}`
                  : `${table.capacity} seats`}
              </span>
              {table.openBillTotal > 0 ? (
                <>
                  <span>·</span>
                  <span className="tabular-nums font-semibold text-neutral-900 dark:text-neutral-100">
                    {formatInr(table.openBillTotal)}
                  </span>
                </>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close table details"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Actions bar */}
        <div className="border-b border-neutral-100 px-5 py-3 dark:border-neutral-800">
          <Button
            className="w-full"
            disabled={table.status === 'OUT_OF_SERVICE'}
            onClick={() => onNewOrder(table.id)}
          >
            <PlusIcon className="h-4 w-4" />
            New order for {table.label}
          </Button>
        </div>

        {/* Orders list */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {table.orders.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-200 px-4 py-10 text-center dark:border-neutral-800">
              <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                No active orders
              </p>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Tap New order to take items for guests without a phone.
              </p>
            </div>
          ) : (
            table.orders.map((order: KitchenTicket, idx) => {
              const readyItems = order.items.filter((i) => i.status === 'READY');
              const servingOrder = busyIds.includes(order.id);
              return (
                <section
                  key={order.id}
                  className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-neutral-100 bg-neutral-50 px-3.5 py-2.5 dark:border-neutral-800 dark:bg-neutral-900/70">
                    <div>
                      <p className="tabular-nums text-xs font-semibold text-neutral-950 dark:text-neutral-50">
                        Round {idx + 1} · #{order.orderNo}
                      </p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {order.placedByType === 'STAFF' ? 'Waiter' : 'Guest'} ·{' '}
                        {new Date(order.placedAt).toLocaleTimeString('en-IN', {
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                    {readyItems.length > 0 ? (
                      <Button
                        size="sm"
                        loading={servingOrder}
                        onClick={() => onServeOrder(order.id)}
                      >
                        <CheckCircleIcon className="h-3.5 w-3.5" />
                        Serve ready ({readyItems.length})
                      </Button>
                    ) : (
                      <Badge variant="outline">{order.status}</Badge>
                    )}
                  </div>

                  <ul className="divide-y divide-neutral-100 px-3.5 dark:divide-neutral-800">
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
                            {item.modifiers.length > 0 ? (
                              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                {item.modifiers.map((m) => m.name).join(' · ')}
                              </p>
                            ) : null}
                            {item.instructions ? (
                              <p className="text-[11px] text-neutral-600 italic dark:text-neutral-300">
                                Note: {item.instructions}
                              </p>
                            ) : null}
                            <div className="mt-1">
                              <Badge variant={isReady ? 'solid' : 'outline'}>
                                {ITEM_STATUS_LABELS[item.status]}
                              </Badge>
                            </div>
                          </div>

                          {isReady ? (
                            <Button
                              size="sm"
                              variant="outline"
                              loading={isBusy}
                              onClick={() => onMarkItemServed(item.id)}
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

                  <div className="flex items-center justify-between border-t border-neutral-100 px-3.5 py-2 text-xs dark:border-neutral-800">
                    <span className="text-neutral-500 dark:text-neutral-400">Order total</span>
                    <span className="tabular-nums font-semibold text-neutral-950 dark:text-neutral-50">
                      {formatInr(order.total)}
                    </span>
                  </div>
                </section>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
