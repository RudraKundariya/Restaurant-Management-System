'use client';

import { useEffect, useState } from 'react';
import { calculateCartTotals, calculateLineTotal, formatInr } from '../lib/cart';
import { resolveGuestAssetUrl } from '../lib/session';
import type { CartItem } from '../types/menu';
import { DietIcon } from './DietIcon';

export type RealtimeStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface CartDrawerProps {
  items: CartItem[];
  tableLabel: string;
  realtimeStatus: RealtimeStatus;
  busy?: boolean;
  placingOrder?: boolean;
  onUpdateQuantity: (line: CartItem, delta: number) => void;
  onRemoveLine: (line: CartItem) => void;
  onClearCart: () => void;
  onPlaceOrder: (orderNote: string) => Promise<boolean>;
}

export function CartDrawer({
  items,
  tableLabel,
  realtimeStatus,
  busy = false,
  placingOrder = false,
  onUpdateQuantity,
  onRemoveLine,
  onClearCart,
  onPlaceOrder,
}: CartDrawerProps) {
  const [open, setOpen] = useState(false);
  const [orderNote, setOrderNote] = useState('');
  const totals = calculateCartTotals(items);

  useEffect(() => {
    if (totals.count === 0 && open) {
      setOpen(false);
    }
  }, [totals.count, open]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (totals.count === 0) return null;

  const previewThumbs = items.slice(0, 3);
  const hasSoldOut = items.some((item) => item.isAvailable === false);

  return (
    <>
      {/* Floating Cart Bar (sits cleanly above always-visible HelpBar) */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[64px] z-30 flex justify-center px-4 pb-2.5">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="pointer-events-auto flex h-[60px] w-full max-w-[398px] items-center justify-between rounded-[18px] bg-brand px-2.5 text-white shadow-xl transition-transform hover:bg-brand-dark active:scale-[0.99]"
        >
          <span className="flex items-center gap-3">
            <span className="flex items-center">
              {previewThumbs.map((entry, idx) => {
                const imgSrc = resolveGuestAssetUrl(entry.imageUrl);
                return (
                  <span
                    key={entry.id ?? entry.lineKey}
                    className={`flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border-2 border-brand bg-accent-soft text-xs font-bold text-ink ${
                      idx > 0 ? '-ml-3' : ''
                    }`}
                  >
                    {imgSrc ? (
                      <img src={imgSrc} alt="" className="h-full w-full object-cover" />
                    ) : (
                      entry.name.slice(0, 1)
                    )}
                  </span>
                );
              })}
            </span>
            <span className="tabular-nums text-[15px] font-bold">
              {totals.count} {totals.count === 1 ? 'item' : 'items'} · View cart
            </span>
          </span>

          <span className="tabular-nums flex h-10 items-center rounded-[12px] bg-accent px-3.5 text-base font-extrabold text-ink">
            {formatInr(totals.subtotal)}
          </span>
        </button>
      </div>

      {/* Expandable Shared Cart Drawer */}
      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-cart-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 backdrop-blur-[1px] sm:items-center sm:p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="flex max-h-[86vh] w-full max-w-[430px] flex-col overflow-hidden rounded-t-[28px] bg-cream shadow-2xl sm:rounded-[28px]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 id="guest-cart-title" className="font-display text-xl font-bold text-ink">
                  Shared cart · {tableLabel}
                </h2>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      realtimeStatus === 'live'
                        ? 'bg-[#1E7B34]'
                        : realtimeStatus === 'offline'
                          ? 'bg-[#B42318]'
                          : 'bg-accent'
                    }`}
                  />
                  <span>
                    {realtimeStatus === 'live'
                      ? 'Synced live with everyone at this table'
                      : realtimeStatus === 'reconnecting'
                        ? 'Reconnecting to live table cart…'
                        : realtimeStatus === 'offline'
                          ? 'Offline — changes may not sync'
                          : 'Connecting live cart…'}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onClearCart}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-ink-muted hover:bg-line/60 hover:text-ink disabled:opacity-40"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close cart"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink"
                >
                  ✕
                </button>
              </div>
            </div>

            {hasSoldOut ? (
              <div className="mx-5 mt-3 rounded-[12px] border border-accent bg-accent-soft px-3 py-2 text-xs font-medium text-ink">
                One or more items were marked sold out. Please remove them before placing your
                order.
              </div>
            ) : null}

            {/* Cart lines */}
            <div className="flex-1 divide-y divide-line overflow-y-auto overscroll-contain px-5 py-2">
              {items.map((line) => {
                const imgSrc = resolveGuestAssetUrl(line.imageUrl);
                const soldOut = line.isAvailable === false;
                return (
                  <div
                    key={line.id ?? line.lineKey}
                    className={`flex items-start gap-3 py-3.5 ${soldOut ? 'opacity-65' : ''}`}
                  >
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-[12px] border border-line bg-accent-soft">
                      {imgSrc ? (
                        <img
                          src={imgSrc}
                          alt=""
                          className={`h-full w-full object-cover ${soldOut ? 'grayscale' : ''}`}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center font-display text-lg font-bold text-brand">
                          {line.name.slice(0, 1)}
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <DietIcon isVeg={line.isVeg} size="sm" />
                          <p className="truncate text-sm font-bold text-ink">{line.name}</p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onRemoveLine(line)}
                          aria-label={`Remove ${line.name}`}
                          className="text-xs font-medium text-ink-muted hover:text-ink disabled:opacity-40"
                        >
                          Remove
                        </button>
                      </div>

                      {soldOut ? (
                        <span className="mt-1 inline-block rounded-full bg-[#F1ECE6] px-2 py-0.5 text-[10px] font-extrabold text-ink-muted uppercase">
                          Sold out
                        </span>
                      ) : null}

                      {line.variantName || line.modifiers.length > 0 ? (
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {[line.variantName, ...line.modifiers.map((m) => m.name)]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      ) : null}

                      {line.note ? (
                        <p className="mt-0.5 text-xs text-brand-muted italic">Note: {line.note}</p>
                      ) : null}

                      {line.addedByLabel ? (
                        <p className="mt-0.5 text-[11px] text-ink-muted/80">
                          Added by {line.addedByLabel}
                        </p>
                      ) : null}

                      <div className="mt-2.5 flex items-center justify-between">
                        <span className="tabular-nums text-sm font-extrabold text-ink">
                          {formatInr(calculateLineTotal(line))}
                        </span>

                        <div className="flex h-8 items-center rounded-[10px] border border-line bg-surface">
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Decrease quantity of ${line.name}`}
                            onClick={() => onUpdateQuantity(line, -1)}
                            className="flex h-full w-8 items-center justify-center text-base font-bold text-ink disabled:opacity-40"
                          >
                            −
                          </button>
                          <span className="tabular-nums w-6 text-center text-xs font-extrabold text-ink">
                            {line.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase quantity of ${line.name}`}
                            disabled={busy || soldOut || line.quantity >= 20}
                            onClick={() => onUpdateQuantity(line, 1)}
                            className="flex h-full w-8 items-center justify-center text-base font-bold text-ink disabled:opacity-35"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer summary & Place Order CTA */}
            <div className="space-y-3 border-t border-line bg-surface px-5 py-4">
              <input
                type="text"
                maxLength={500}
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="Order note (optional, e.g. serve starters first)"
                className="h-10 w-full rounded-[12px] border border-line bg-cream px-3 text-xs text-ink placeholder:text-ink-muted/75 focus:border-brand focus:outline-none"
              />

              <div className="flex items-center justify-between text-sm">
                <span className="text-ink-muted">Server-priced subtotal</span>
                <span className="tabular-nums text-base font-extrabold text-ink">
                  {formatInr(totals.subtotal)}
                </span>
              </div>
              <p className="text-[11px] text-ink-muted">
                Exact GST and final totals are recalculated by the server when you place the order.
              </p>
              <button
                type="button"
                disabled={busy || placingOrder || hasSoldOut}
                onClick={async () => {
                  const ok = await onPlaceOrder(orderNote);
                  if (ok) {
                    setOrderNote('');
                    setOpen(false);
                  }
                }}
                className="flex h-13 w-full items-center justify-between rounded-[16px] bg-brand px-5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-55"
              >
                <span>{placingOrder ? 'Sending to kitchen…' : 'Place order'}</span>
                <span className="tabular-nums font-extrabold">
                  {placingOrder ? '···' : formatInr(totals.subtotal)}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
