'use client';

import { useEffect } from 'react';
import { formatInr } from '../lib/cart';
import type { GuestOrder, GuestOrderItem } from '../lib/orders';

interface OrdersDrawerProps {
  open: boolean;
  orders: GuestOrder[];
  tableLabel: string;
  busy?: boolean;
  onClose: () => void;
  onCancelItem: (orderItemId: string) => void;
}

const ITEM_STATUS_LABELS: Record<GuestOrderItem['status'], string> = {
  PENDING: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
  CANCELLED: 'Cancelled',
};

export function OrdersDrawer({
  open,
  orders,
  tableLabel,
  busy = false,
  onClose,
  onCancelItem,
}: OrdersDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const grandTotal = Math.round(orders.reduce((sum, o) => sum + o.total, 0) * 100) / 100;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-orders-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-[430px] flex-col overflow-hidden rounded-t-[28px] bg-cream shadow-2xl sm:rounded-[28px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 id="guest-orders-title" className="font-display text-xl font-bold text-ink">
              Orders · {tableLabel}
            </h2>
            <p className="tabular-nums text-xs text-ink-muted">
              {orders.length} {orders.length === 1 ? 'round' : 'rounds'} placed this visit
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close orders"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
          {orders.length === 0 ? (
            <div className="rounded-[20px] border border-dashed border-line bg-surface px-5 py-10 text-center">
              <p className="font-display text-lg font-bold text-ink">No orders placed yet</p>
              <p className="mt-1 text-xs text-ink-muted">
                Add dishes to your cart and tap Place order to send them to the kitchen.
              </p>
            </div>
          ) : (
            orders.map((order, idx) => (
              <section
                key={order.id}
                className="overflow-hidden rounded-[20px] border border-line bg-surface"
              >
                <div className="flex items-center justify-between border-b border-line bg-cream/60 px-4 py-2.5">
                  <div>
                    <p className="text-sm font-extrabold text-ink">
                      Round {idx + 1} · #{order.orderNo}
                    </p>
                    <p className="tabular-nums text-[11px] text-ink-muted">
                      {new Date(order.placedAt).toLocaleTimeString('en-IN', {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                  <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-bold text-brand">
                    {order.status}
                  </span>
                </div>

                <ul className="divide-y divide-line px-4">
                  {order.items.map((item) => {
                    const canCancel = item.status === 'PENDING' || item.status === 'ACCEPTED';
                    const cancelled = item.status === 'CANCELLED';
                    return (
                      <li key={item.id} className={`py-3 ${cancelled ? 'opacity-55' : ''}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-bold text-ink ${cancelled ? 'line-through' : ''}`}
                            >
                              <span className="tabular-nums mr-1">{item.quantity}×</span>
                              {item.name}
                              {item.variantName ? ` (${item.variantName})` : ''}
                            </p>
                            {item.modifiers.length > 0 ? (
                              <p className="text-xs text-ink-muted">
                                {item.modifiers.map((m) => m.name).join(' · ')}
                              </p>
                            ) : null}
                            {item.instructions ? (
                              <p className="text-xs text-brand-muted italic">
                                Note: {item.instructions}
                              </p>
                            ) : null}
                          </div>
                          <span className="tabular-nums shrink-0 text-sm font-bold text-ink">
                            {formatInr(item.lineTotal)}
                          </span>
                        </div>

                        <div className="mt-2 flex items-center justify-between">
                          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-extrabold text-[#9A5B05] uppercase">
                            {ITEM_STATUS_LABELS[item.status]}
                          </span>
                          {canCancel ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onCancelItem(item.id)}
                              className="text-xs font-semibold text-ink-muted underline-offset-2 hover:text-[#B42318] hover:underline disabled:opacity-40"
                            >
                              Cancel item
                            </button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="flex items-center justify-between border-t border-line bg-cream/40 px-4 py-2 text-xs">
                  <span className="text-ink-muted">
                    Subtotal {formatInr(order.subtotal)} · GST {formatInr(order.taxTotal)}
                  </span>
                  <span className="tabular-nums font-extrabold text-ink">
                    {formatInr(order.total)}
                  </span>
                </div>
              </section>
            ))
          )}
        </div>

        <div className="space-y-2.5 border-t border-line bg-surface px-5 py-4">
          {orders.length > 0 ? (
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-muted">Running total (incl. GST)</span>
              <span className="tabular-nums text-base font-extrabold text-ink">
                {formatInr(grandTotal)}
              </span>
            </div>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="h-12 w-full rounded-[16px] bg-brand text-sm font-bold text-white hover:bg-brand-dark"
          >
            Add more items
          </button>
        </div>
      </div>
    </div>
  );
}
