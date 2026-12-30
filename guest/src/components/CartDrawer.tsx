'use client';

import { useEffect, useState } from 'react';
import { calculateCartTotals, calculateLineTotal, formatInr } from '../lib/cart';
import { resolveGuestAssetUrl } from '../lib/session';
import type { CartItem } from '../types/menu';
import { DietIcon } from './DietIcon';

interface CartDrawerProps {
  items: CartItem[];
  tableLabel: string;
  onUpdateQuantity: (lineKey: string, delta: number) => void;
  onRemoveLine: (lineKey: string) => void;
  onClearCart: () => void;
}

export function CartDrawer({
  items,
  tableLabel,
  onUpdateQuantity,
  onRemoveLine,
  onClearCart,
}: CartDrawerProps) {
  const [open, setOpen] = useState(false);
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

  return (
    <>
      {/* Floating Cart Bar */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-4">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="pointer-events-auto flex h-[60px] w-full max-w-[398px] items-center justify-between rounded-[18px] bg-brand px-2.5 pl-2.5 text-white shadow-xl transition-transform active:scale-[0.99] hover:bg-brand-dark"
        >
          <span className="flex items-center gap-3">
            <span className="flex items-center">
              {previewThumbs.map((entry, idx) => {
                const imgSrc = resolveGuestAssetUrl(entry.imageUrl);
                return (
                  <span
                    key={entry.lineKey}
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

      {/* Expandable Cart Drawer */}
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
                  Your cart · {tableLabel}
                </h2>
                <p className="tabular-nums text-xs text-ink-muted">
                  {totals.count} {totals.count === 1 ? 'item' : 'items'} saved on this device
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClearCart}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-ink-muted hover:bg-line/60 hover:text-ink"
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

            {/* Cart lines */}
            <div className="flex-1 divide-y divide-line overflow-y-auto px-5 py-2">
              {items.map((line) => {
                const imgSrc = resolveGuestAssetUrl(line.imageUrl);
                return (
                  <div key={line.lineKey} className="flex items-start gap-3 py-3.5">
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-[12px] border border-line bg-accent-soft">
                      {imgSrc ? (
                        <img src={imgSrc} alt="" className="h-full w-full object-cover" />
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
                          onClick={() => onRemoveLine(line.lineKey)}
                          aria-label={`Remove ${line.name}`}
                          className="text-xs font-medium text-ink-muted hover:text-ink"
                        >
                          Remove
                        </button>
                      </div>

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

                      <div className="mt-2.5 flex items-center justify-between">
                        <span className="tabular-nums text-sm font-extrabold text-ink">
                          {formatInr(calculateLineTotal(line))}
                        </span>

                        <div className="flex h-8 items-center rounded-[10px] border border-line bg-surface">
                          <button
                            type="button"
                            aria-label={`Decrease quantity of ${line.name}`}
                            onClick={() => onUpdateQuantity(line.lineKey, -1)}
                            className="flex h-full w-8 items-center justify-center text-base font-bold text-ink"
                          >
                            −
                          </button>
                          <span className="tabular-nums w-6 text-center text-xs font-extrabold text-ink">
                            {line.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase quantity of ${line.name}`}
                            disabled={line.quantity >= 20}
                            onClick={() => onUpdateQuantity(line.lineKey, 1)}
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

            {/* Footer summary */}
            <div className="space-y-3 border-t border-line bg-surface px-5 py-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-ink-muted">Items subtotal</span>
                <span className="tabular-nums text-base font-extrabold text-ink">
                  {formatInr(totals.subtotal)}
                </span>
              </div>
              <p className="text-[11px] text-ink-muted">
                Estimated total before GST &amp; charges. Shared table cart sync arrives on Day 13,
                and order placement arrives on Day 15.
              </p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="h-12 w-full rounded-[16px] bg-brand text-sm font-bold text-white hover:bg-brand-dark"
              >
                Continue browsing menu
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
