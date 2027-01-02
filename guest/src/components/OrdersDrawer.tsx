'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatInr } from '../lib/cart';
import type { GuestAlert } from '../lib/alerts';
import type { GuestOrder, GuestOrderItem } from '../lib/orders';
import { resolveGuestAssetUrl } from '../lib/session';
import type { RealtimeStatus } from './CartDrawer';
import { DietIcon } from './DietIcon';
import { HelpBar } from './HelpBar';

interface OrdersDrawerProps {
  open: boolean;
  orders: GuestOrder[];
  activeAlerts: GuestAlert[];
  helpBusy: 'waiter' | 'bill' | null;
  tableLabel: string;
  realtimeStatus: RealtimeStatus;
  busy?: boolean;
  onClose: () => void;
  onCancelItem: (orderItemId: string) => void;
  onCallWaiter: () => void;
  onRequestBill: () => void;
}

const TIMELINE_STEPS = ['Placed', 'Preparing', 'Ready', 'Served'] as const;

const STATUS_PILL_STYLES: Record<
  GuestOrderItem['status'],
  { label: string; bg: string; fg: string }
> = {
  PENDING: { label: 'Placed', bg: '#F0EFED', fg: '#4A4A4A' },
  ACCEPTED: { label: 'Accepted', bg: '#F0EFED', fg: '#4A4A4A' },
  PREPARING: { label: 'Preparing', bg: '#FBEEDF', fg: '#8A4B0F' },
  READY: { label: 'Ready', bg: '#E7F0FB', fg: '#1D4F91' },
  SERVED: { label: 'Served', bg: '#E3F0EE', fg: '#0F5F58' },
  CANCELLED: { label: 'Cancelled', bg: '#FEECEC', fg: '#B42318' },
};

function stepIndexForItem(status: GuestOrderItem['status']): number {
  switch (status) {
    case 'PENDING':
    case 'ACCEPTED':
      return 0;
    case 'PREPARING':
      return 1;
    case 'READY':
      return 2;
    case 'SERVED':
      return 3;
    case 'CANCELLED':
      return -1;
  }
}

function stepIndexForOrder(order: GuestOrder): number {
  const active = order.items.filter((i) => i.status !== 'CANCELLED');
  if (active.length === 0) return -1;
  if (active.every((i) => i.status === 'SERVED')) return 3;
  if (active.every((i) => i.status === 'READY' || i.status === 'SERVED')) return 2;
  if (active.some((i) => i.status === 'PREPARING' || i.status === 'READY')) return 1;
  return 0;
}

function headlineForOrder(order: GuestOrder): { title: string; subtitle: string } {
  const active = order.items.filter((i) => i.status !== 'CANCELLED');
  if (active.length === 0) {
    return { title: 'Order cancelled', subtitle: 'All items in this round were cancelled' };
  }
  const allServed = active.every((i) => i.status === 'SERVED');
  if (allServed) {
    return { title: 'Enjoy your meal', subtitle: 'All dishes in this round have been served' };
  }
  const anyReady = active.some((i) => i.status === 'READY');
  const allReadyOrServed = active.every((i) => i.status === 'READY' || i.status === 'SERVED');
  if (allReadyOrServed) {
    return { title: 'Ready to serve', subtitle: 'Heading to your table now' };
  }
  if (active.some((i) => i.status === 'PREPARING') || anyReady) {
    return { title: 'Cooking your food', subtitle: 'Kitchen is preparing your dishes' };
  }
  if (active.some((i) => i.status === 'ACCEPTED')) {
    return { title: 'Kitchen confirmed', subtitle: 'Your dishes will start shortly' };
  }
  return { title: 'Order received', subtitle: 'Sent straight to the kitchen' };
}

function formatClock(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function computeOrderEtaMinutes(order: GuestOrder, nowMs: number): number | null {
  const waiting = order.items.filter(
    (i) => i.status === 'PENDING' || i.status === 'ACCEPTED' || i.status === 'PREPARING',
  );
  if (waiting.length === 0) return null;

  const prepTargets = waiting
    .map((i) => i.prepTimeMin)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  if (prepTargets.length === 0) return null;

  const maxTargetMin = Math.max(...prepTargets);
  const placedMs = new Date(order.placedAt).getTime();
  const elapsedMin = Math.max(0, (nowMs - placedMs) / 60_000);
  return Math.max(1, Math.ceil(maxTargetMin - elapsedMin));
}

function itemHelperText(item: GuestOrderItem, orderPlacedAt: string, nowMs: number): string {
  if (item.status === 'CANCELLED') {
    return item.cancelReason ? `Cancelled · ${item.cancelReason}` : 'Cancelled';
  }
  if (item.status === 'SERVED') {
    const t = formatClock(item.servedAt);
    return t ? `Served at ${t}` : 'Served to your table';
  }
  if (item.status === 'READY') {
    return 'Coming to your table';
  }
  if (item.status === 'PREPARING') {
    if (typeof item.prepTimeMin === 'number' && item.prepTimeMin > 0) {
      const startIso = item.preparingAt ?? orderPlacedAt;
      const elapsedMin = Math.max(0, (nowMs - new Date(startIso).getTime()) / 60_000);
      const left = Math.max(1, Math.ceil(item.prepTimeMin - elapsedMin));
      return `About ${left} min`;
    }
    return 'Being prepared now';
  }
  if (item.status === 'ACCEPTED') {
    return 'Accepted by kitchen';
  }
  if (typeof item.prepTimeMin === 'number' && item.prepTimeMin > 0) {
    return `Target prep ~${item.prepTimeMin} min`;
  }
  return 'Queued for kitchen';
}

function stepTimestampsForItem(item: GuestOrderItem, orderPlacedAt: string): Array<string | null> {
  return [
    formatClock(orderPlacedAt),
    formatClock(item.preparingAt),
    formatClock(item.readyAt),
    formatClock(item.servedAt),
  ];
}

export function OrdersDrawer({
  open,
  orders,
  activeAlerts,
  helpBusy,
  tableLabel,
  realtimeStatus,
  busy = false,
  onClose,
  onCancelItem,
  onCallWaiter,
  onRequestBill,
}: OrdersDrawerProps) {
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Always focus the latest round whenever the sheet opens or a new round arrives
  const latestOrderId = orders.length > 0 ? orders[orders.length - 1].id : null;
  useEffect(() => {
    if (open && latestOrderId) {
      setSelectedOrderId(latestOrderId);
    }
  }, [open, latestOrderId]);

  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [open]);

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

  const activeOrder = useMemo(() => {
    if (orders.length === 0) return null;
    return orders.find((o) => o.id === selectedOrderId) ?? orders[orders.length - 1];
  }, [orders, selectedOrderId]);

  if (!open) return null;

  const grandTotal = Math.round(orders.reduce((sum, o) => sum + o.total, 0) * 100) / 100;
  const orderStepIdx = activeOrder ? stepIndexForOrder(activeOrder) : -1;
  const headline = activeOrder ? headlineForOrder(activeOrder) : null;
  const etaMin = activeOrder ? computeOrderEtaMinutes(activeOrder, nowMs) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-orders-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-[430px] flex-col overflow-hidden rounded-t-[28px] bg-cream shadow-2xl sm:rounded-[28px]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div>
            <div className="flex items-center gap-2">
              <h2 id="guest-orders-title" className="font-display text-xl font-bold text-ink">
                Order status
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] font-bold text-ink-muted">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    realtimeStatus === 'live'
                      ? 'bg-[#1E7B34]'
                      : realtimeStatus === 'offline'
                        ? 'bg-[#B42318]'
                        : 'bg-accent animate-pulse motion-reduce:animate-none'
                  }`}
                />
                {realtimeStatus === 'live'
                  ? 'Live'
                  : realtimeStatus === 'offline'
                    ? 'Offline'
                    : 'Syncing'}
              </span>
            </div>
            <p className="tabular-nums text-xs text-ink-muted">
              Table {tableLabel} · {orders.length} {orders.length === 1 ? 'round' : 'rounds'} this
              visit
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order status"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink hover:bg-cream"
          >
            ✕
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
          {orders.length === 0 || !activeOrder || !headline ? (
            <div className="rounded-[20px] border border-dashed border-line bg-surface px-5 py-10 text-center">
              <p className="font-display text-lg font-bold text-ink">No orders placed yet</p>
              <p className="mt-1 text-xs text-ink-muted">
                Add dishes to your cart and tap Place order to track them live here.
              </p>
            </div>
          ) : (
            <>
              {/* Round switcher (shown when guest has added more rounds) */}
              {orders.length > 1 ? (
                <div
                  role="tablist"
                  aria-label="Order rounds"
                  className="flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  {orders.map((order, idx) => {
                    const selected = order.id === activeOrder.id;
                    return (
                      <button
                        key={order.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setSelectedOrderId(order.id)}
                        className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                          selected
                            ? 'bg-brand text-white'
                            : 'border border-line bg-surface text-ink-muted hover:text-ink'
                        }`}
                      >
                        Round {idx + 1} · #{order.orderNo}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {/* Hi-fi Teal Hero Card */}
              <div className="rounded-[22px] bg-brand px-4.5 py-4 text-white shadow-sm">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="tabular-nums text-[11px] font-semibold tracking-[0.06em] text-white/75 uppercase">
                      ORDER #{activeOrder.orderNo} · {tableLabel}
                    </p>
                    <p className="text-[19px] leading-snug font-extrabold">{headline.title}</p>
                    <p className="text-xs text-white/80">{headline.subtitle}</p>
                  </div>

                  {etaMin !== null ? (
                    <div className="shrink-0 text-right">
                      <p className="tabular-nums text-[30px] leading-none font-extrabold">
                        {etaMin}
                      </p>
                      <p className="mt-0.5 text-[11px] text-white/75">min est.</p>
                    </div>
                  ) : orderStepIdx === 3 ? (
                    <div
                      aria-hidden="true"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-xl font-bold"
                    >
                      ✓
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Overall 4-Segment Progress Bar (hi-fi design) */}
              {orderStepIdx >= 0 ? (
                <div
                  className="grid grid-cols-4 gap-1.5"
                  aria-label={`Order progress: ${TIMELINE_STEPS[orderStepIdx]}`}
                >
                  {TIMELINE_STEPS.map((label, idx) => {
                    const reached = idx <= orderStepIdx;
                    return (
                      <div key={label} className="flex flex-col gap-1.5">
                        <span
                          className={`h-1.5 rounded-full transition-colors ${
                            reached ? 'bg-accent' : 'bg-line'
                          }`}
                        />
                        <span
                          className={`text-[11px] ${
                            reached ? 'font-bold text-ink' : 'font-medium text-ink-muted'
                          }`}
                        >
                          {label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {activeOrder.notes ? (
                <div className="rounded-[14px] border border-dashed border-line bg-surface px-3.5 py-2 text-xs text-ink-muted">
                  Order note: <span className="font-semibold text-ink">{activeOrder.notes}</span>
                </div>
              ) : null}

              {/* Per-Item Live Status & Timeline */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[15px] font-extrabold text-ink">Each dish</h3>
                  <span className="tabular-nums text-[11px] text-ink-muted">
                    Placed {formatClock(activeOrder.placedAt)}
                  </span>
                </div>

                <ul className="space-y-3">
                  {activeOrder.items.map((item) => {
                    const pill = STATUS_PILL_STYLES[item.status];
                    const itemStep = stepIndexForItem(item.status);
                    const cancelled = item.status === 'CANCELLED';
                    const canCancel = item.status === 'PENDING' || item.status === 'ACCEPTED';
                    const imgSrc = resolveGuestAssetUrl(item.imageUrl);
                    const stepTimes = stepTimestampsForItem(item, activeOrder.placedAt);

                    return (
                      <li
                        key={item.id}
                        className={`rounded-[18px] border border-line bg-surface p-3.5 transition-opacity ${
                          cancelled ? 'opacity-65' : ''
                        }`}
                      >
                        {/* Top row: image + title + status pill */}
                        <div className="flex items-start gap-3">
                          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-[14px] bg-accent-soft">
                            {imgSrc ? (
                              <img
                                src={imgSrc}
                                alt=""
                                className={`h-full w-full object-cover ${
                                  cancelled ? 'grayscale' : ''
                                }`}
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center font-display text-xl font-bold text-brand/50">
                                {item.name.slice(0, 1)}
                              </div>
                            )}
                            {typeof item.isVeg === 'boolean' ? (
                              <span className="absolute right-1 bottom-1 rounded-[3px] bg-white/95 p-[1px]">
                                <DietIcon isVeg={item.isVeg} size="sm" />
                              </span>
                            ) : null}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p
                                className={`text-[15px] leading-snug font-bold text-ink ${
                                  cancelled ? 'line-through' : ''
                                }`}
                              >
                                {item.name}
                                {item.quantity > 1 ? (
                                  <span className="tabular-nums font-extrabold">
                                    {' '}
                                    × {item.quantity}
                                  </span>
                                ) : null}
                              </p>
                              <span
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold"
                                style={{ backgroundColor: pill.bg, color: pill.fg }}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    item.status === 'PREPARING'
                                      ? 'animate-pulse motion-reduce:animate-none'
                                      : ''
                                  }`}
                                  style={{ backgroundColor: pill.fg }}
                                />
                                {pill.label}
                              </span>
                            </div>

                            <p className="mt-0.5 text-xs text-ink-muted">
                              {itemHelperText(item, activeOrder.placedAt, nowMs)}
                            </p>

                            {item.variantName || item.modifiers.length > 0 ? (
                              <p className="mt-0.5 text-[11px] text-ink-muted">
                                {[item.variantName, ...item.modifiers.map((m) => m.name)]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            ) : null}

                            {item.instructions ? (
                              <p className="mt-0.5 text-[11px] text-brand-muted italic">
                                Note: {item.instructions}
                              </p>
                            ) : null}
                          </div>
                        </div>

                        {/* Per-Item Timeline: Placed → Preparing → Ready → Served */}
                        {!cancelled ? (
                          <ol
                            aria-label={`${item.name} timeline`}
                            className="mt-3.5 grid grid-cols-4 gap-0 border-t border-line/80 pt-3"
                          >
                            {TIMELINE_STEPS.map((label, idx) => {
                              const done = idx < itemStep || (idx === 3 && itemStep === 3);
                              const current = idx === itemStep && itemStep < 3;
                              const active = idx <= itemStep;
                              const ts = stepTimes[idx];

                              return (
                                <li key={label} className="relative flex flex-col items-center">
                                  {/* Connecting line to next step */}
                                  {idx < TIMELINE_STEPS.length - 1 ? (
                                    <span
                                      aria-hidden="true"
                                      className={`absolute top-[9px] left-1/2 h-[2px] w-full transition-colors ${
                                        idx < itemStep ? 'bg-brand' : 'bg-line'
                                      }`}
                                    />
                                  ) : null}

                                  <span
                                    aria-current={current ? 'step' : undefined}
                                    className={`relative z-10 flex h-5 w-5 items-center justify-center rounded-full border-2 text-[10px] font-bold transition-colors ${
                                      done
                                        ? 'border-brand bg-brand text-white'
                                        : current
                                          ? 'border-accent bg-accent text-ink ring-3 ring-accent/25'
                                          : 'border-line bg-surface text-ink-muted'
                                    }`}
                                  >
                                    {done ? '✓' : ''}
                                  </span>

                                  <span
                                    className={`mt-1 text-[10px] ${
                                      active ? 'font-bold text-ink' : 'font-medium text-ink-muted'
                                    }`}
                                  >
                                    {label}
                                  </span>

                                  <span className="tabular-nums h-3.5 text-[9px] text-ink-muted">
                                    {ts ?? ''}
                                  </span>
                                </li>
                              );
                            })}
                          </ol>
                        ) : null}

                        {/* Bottom meta: price + optional cancel */}
                        <div className="mt-2 flex items-center justify-between border-t border-line/60 pt-2">
                          <span className="tabular-nums text-xs font-extrabold text-ink">
                            {formatInr(item.lineTotal)}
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
              </div>

              {/* Round Summary */}
              <div className="flex items-center justify-between rounded-[14px] border border-line bg-surface px-4 py-2.5 text-xs">
                <span className="text-ink-muted">
                  Round total · Subtotal {formatInr(activeOrder.subtotal)} · GST{' '}
                  {formatInr(activeOrder.taxTotal)}
                </span>
                <span className="tabular-nums font-extrabold text-ink">
                  {formatInr(activeOrder.total)}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="space-y-2.5 border-t border-line bg-cream px-5 py-4">
          {orders.length > 1 ? (
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-muted">All rounds (incl. GST)</span>
              <span className="tabular-nums text-base font-extrabold text-ink">
                {formatInr(grandTotal)}
              </span>
            </div>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-brand bg-surface text-sm font-bold text-brand hover:bg-brand-soft"
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            Add more items
          </button>
          <HelpBar
            variant="inline"
            activeAlerts={activeAlerts}
            busyAction={helpBusy}
            onCallWaiter={onCallWaiter}
            onRequestBill={onRequestBill}
          />
        </div>
      </div>
    </div>
  );
}
