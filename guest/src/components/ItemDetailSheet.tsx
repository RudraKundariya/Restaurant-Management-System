'use client';

import { useEffect, useMemo, useState } from 'react';
import { buildCartLineKey, calculateUnitPrice, formatInr } from '../lib/cart';
import { resolveGuestAssetUrl } from '../lib/session';
import type {
  CartItem,
  CartModifierSelection,
  MenuModifierGroup,
  PublicMenuItem,
} from '../types/menu';
import { DietIcon } from './DietIcon';

interface ItemDetailSheetProps {
  item: PublicMenuItem | null;
  onClose: () => void;
  onAddToCart: (cartItem: CartItem) => void;
}

function formatGroupRule(group: MenuModifierGroup): string {
  if (group.minSelect > 0 && group.minSelect === group.maxSelect) {
    return `Required · Pick ${group.minSelect}`;
  }
  if (group.minSelect > 0) {
    return `Required · Pick ${group.minSelect}–${group.maxSelect}`;
  }
  if (group.maxSelect === 1) {
    return 'Optional · Pick 1';
  }
  return `Optional · up to ${group.maxSelect}`;
}

export function ItemDetailSheet({ item, onClose, onAddToCart }: ItemDetailSheetProps) {
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [selectedModsByGroup, setSelectedModsByGroup] = useState<Record<string, string[]>>({});
  const [note, setNote] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!item) return;
    setSelectedVariantId(item.variants.length > 0 ? item.variants[0].id : null);
    setSelectedModsByGroup({});
    setNote('');
    setQuantity(1);
    setValidationErrors({});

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
  }, [item, onClose]);

  const selectedVariant = useMemo(() => {
    if (!item || !selectedVariantId) return null;
    return item.variants.find((v) => v.id === selectedVariantId) ?? null;
  }, [item, selectedVariantId]);

  const selectedModifiers = useMemo<CartModifierSelection[]>(() => {
    if (!item) return [];
    const list: CartModifierSelection[] = [];
    for (const group of item.modifierGroups) {
      const ids = selectedModsByGroup[group.id] ?? [];
      for (const mod of group.modifiers) {
        if (ids.includes(mod.id)) {
          list.push({
            groupId: group.id,
            groupName: group.name,
            modifierId: mod.id,
            name: mod.name,
            priceDelta: mod.priceDelta,
          });
        }
      }
    }
    return list;
  }, [item, selectedModsByGroup]);

  if (!item) return null;

  const baseUnitPrice = selectedVariant ? selectedVariant.price : item.price;
  const unitPrice = calculateUnitPrice(baseUnitPrice, selectedModifiers);
  const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
  const heroUrl = resolveGuestAssetUrl(item.imageUrl);

  function toggleSingleModifier(group: MenuModifierGroup, modId: string) {
    setSelectedModsByGroup((prev) => {
      const current = prev[group.id] ?? [];
      const already = current.includes(modId);
      const next = already && group.minSelect === 0 ? [] : [modId];
      return { ...prev, [group.id]: next };
    });
    setValidationErrors((prev) => {
      if (!prev[group.id]) return prev;
      const next = { ...prev };
      delete next[group.id];
      return next;
    });
  }

  function toggleMultiModifier(group: MenuModifierGroup, modId: string) {
    setSelectedModsByGroup((prev) => {
      const current = prev[group.id] ?? [];
      if (current.includes(modId)) {
        return { ...prev, [group.id]: current.filter((id) => id !== modId) };
      }
      if (current.length >= group.maxSelect) {
        return prev;
      }
      return { ...prev, [group.id]: [...current, modId] };
    });
    setValidationErrors((prev) => {
      if (!prev[group.id]) return prev;
      const next = { ...prev };
      delete next[group.id];
      return next;
    });
  }

  function handleConfirmAdd() {
    if (!item || !item.isAvailable) return;

    const errors: Record<string, string> = {};
    let firstInvalidGroupId: string | null = null;

    if (item.variants.length > 0 && !selectedVariant) {
      errors['__variant__'] = 'Please choose a portion size.';
    }

    for (const group of item.modifierGroups) {
      if (group.modifiers.length === 0) continue;
      const count = (selectedModsByGroup[group.id] ?? []).length;
      if (count < group.minSelect) {
        errors[group.id] =
          group.minSelect === 1
            ? `Please select an option for ${group.name}.`
            : `Please select at least ${group.minSelect} options for ${group.name}.`;
        if (!firstInvalidGroupId) firstInvalidGroupId = group.id;
      }
    }

    if (Object.keys(errors).length > 0) {
      setValidationErrors(errors);
      if (firstInvalidGroupId) {
        document
          .getElementById(`mod-group-${firstInvalidGroupId}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    const trimmedNote = note.trim();
    const cartItem: CartItem = {
      lineKey: buildCartLineKey(
        item.id,
        selectedVariant?.id ?? null,
        selectedModifiers.map((m) => m.modifierId),
        trimmedNote,
      ),
      itemId: item.id,
      name: item.name,
      isVeg: item.isVeg,
      imageUrl: item.imageUrl,
      variantId: selectedVariant?.id ?? null,
      variantName: selectedVariant?.name ?? null,
      baseUnitPrice,
      modifiers: selectedModifiers,
      note: trimmedNote,
      quantity,
    };

    onAddToCart(cartItem);
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-detail-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-[430px] flex-col overflow-hidden rounded-t-[28px] bg-cream shadow-2xl sm:rounded-[28px]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto overscroll-contain pb-28">
          {/* Hero photo */}
          <div className="relative h-60 w-full overflow-hidden bg-accent-soft">
            {heroUrl ? (
              <img
                src={heroUrl}
                alt={item.name}
                className={`h-full w-full object-cover ${item.isAvailable ? '' : 'grayscale'}`}
              />
            ) : (
              <div
                className="flex h-full w-full flex-col items-center justify-center p-6 text-center"
                style={{
                  background:
                    'radial-gradient(circle at 25% 25%, rgba(242,163,58,0.38) 0%, rgba(254,243,226,1) 60%)',
                }}
              >
                <span className="font-display text-6xl font-bold text-brand/30">
                  {item.name.slice(0, 1)}
                </span>
                <span className="mt-1 text-xs font-semibold text-ink-muted">Freshly prepared</span>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Back to menu"
              className="absolute top-4 left-4 flex h-11 w-11 items-center justify-center rounded-[14px] bg-white/95 text-ink shadow-md backdrop-blur hover:bg-white"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 12H5M11 6l-6 6 6 6" />
              </svg>
            </button>

            {!item.isAvailable ? (
              <span className="absolute right-4 bottom-4 rounded-full bg-[#F1ECE6] px-3 py-1 text-xs font-extrabold tracking-wide text-ink-muted uppercase shadow">
                Sold out
              </span>
            ) : null}
          </div>

          <div className="space-y-5 px-5 pt-4">
            {/* Title & meta */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <DietIcon isVeg={item.isVeg} size="sm" />
                <span className="text-xs font-semibold text-ink-muted">
                  {item.isVeg ? 'Veg' : 'Non-veg'} · {item.prepTimeMin} min
                </span>
                {item.tags.slice(0, 2).map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-[#FDF0DC] px-2.5 py-0.5 text-[10px] font-extrabold tracking-wide text-[#9A5B05] uppercase"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              <h2
                id="item-detail-title"
                className="font-display text-[26px] leading-tight font-bold tracking-tight text-ink"
              >
                {item.name}
              </h2>
              {item.description ? (
                <p className="text-[15px] leading-relaxed text-ink-muted">{item.description}</p>
              ) : null}
            </div>

            {/* Variants (Portion) */}
            {item.variants.length > 0 ? (
              <fieldset className="space-y-2.5">
                <legend className="flex items-center gap-2 text-base font-bold text-ink">
                  <span>Portion</span>
                  <span className="text-xs font-semibold text-ink-muted">Required</span>
                </legend>
                <div className="grid grid-cols-2 gap-2.5">
                  {item.variants.map((variant) => {
                    const active = selectedVariantId === variant.id;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedVariantId(variant.id);
                          setValidationErrors((prev) => {
                            if (!prev['__variant__']) return prev;
                            const next = { ...prev };
                            delete next['__variant__'];
                            return next;
                          });
                        }}
                        className={`flex h-15 flex-col items-center justify-center rounded-[14px] border px-2 text-center transition-colors ${
                          active
                            ? 'border-2 border-brand bg-[#F7EFE4] font-bold text-ink'
                            : 'border-line bg-surface font-semibold text-ink hover:border-brand/40'
                        }`}
                      >
                        <span className="truncate text-[15px]">{variant.name}</span>
                        <span className="tabular-nums text-[13px] font-medium text-ink-muted">
                          {formatInr(variant.price)}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {validationErrors['__variant__'] ? (
                  <p role="alert" className="text-xs font-semibold text-[#B42318]">
                    {validationErrors['__variant__']}
                  </p>
                ) : null}
              </fieldset>
            ) : null}

            {/* Modifier groups */}
            {item.modifierGroups.map((group) => {
              if (group.modifiers.length === 0) return null;
              const selectedIds = selectedModsByGroup[group.id] ?? [];
              const isSingle = group.maxSelect === 1;
              const groupError = validationErrors[group.id];

              return (
                <fieldset key={group.id} id={`mod-group-${group.id}`} className="space-y-2.5">
                  <legend className="flex flex-wrap items-center gap-2 text-base font-bold text-ink">
                    <span>{group.name}</span>
                    <span
                      className={`text-xs font-semibold ${
                        groupError
                          ? 'text-[#B42318]'
                          : group.minSelect > 0
                            ? 'text-brand'
                            : 'text-ink-muted'
                      }`}
                    >
                      {formatGroupRule(group)}
                    </span>
                  </legend>

                  {isSingle ? (
                    <div className="flex flex-wrap gap-2">
                      {group.modifiers.map((mod) => {
                        const active = selectedIds.includes(mod.id);
                        return (
                          <button
                            key={mod.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleSingleModifier(group, mod.id)}
                            className={`flex min-h-11 flex-1 basis-[calc(33.33%-6px)] flex-col items-center justify-center rounded-[12px] border px-3 py-2 text-center text-sm font-semibold transition-colors ${
                              active
                                ? 'border-brand bg-brand text-white'
                                : 'border-line bg-surface text-ink hover:border-brand/40'
                            }`}
                          >
                            <span>{mod.name}</span>
                            {mod.priceDelta > 0 ? (
                              <span
                                className={`tabular-nums text-[11px] font-medium ${
                                  active ? 'text-white/85' : 'text-ink-muted'
                                }`}
                              >
                                +{formatInr(mod.priceDelta)}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="divide-y divide-line overflow-hidden rounded-[16px] border border-line bg-surface">
                      {group.modifiers.map((mod) => {
                        const checked = selectedIds.includes(mod.id);
                        const atMax = !checked && selectedIds.length >= group.maxSelect;
                        return (
                          <label
                            key={mod.id}
                            className={`flex min-h-[52px] cursor-pointer items-center gap-3 px-3.5 py-2.5 ${
                              atMax ? 'cursor-not-allowed opacity-50' : 'hover:bg-cream/70'
                            }`}
                          >
                            <span className="min-w-0 flex-1 text-[15px] font-medium text-ink">
                              {mod.name}
                            </span>
                            <span className="tabular-nums text-sm text-ink-muted">
                              {mod.priceDelta > 0 ? `+${formatInr(mod.priceDelta)}` : 'Free'}
                            </span>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={atMax}
                              onChange={() => toggleMultiModifier(group, mod.id)}
                              className="h-5 w-5 shrink-0 rounded accent-[#0F5F58]"
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {groupError ? (
                    <p role="alert" className="text-xs font-semibold text-[#B42318]">
                      {groupError}
                    </p>
                  ) : null}
                </fieldset>
              );
            })}

            {/* Kitchen note */}
            <label className="block space-y-2">
              <span className="text-base font-bold text-ink">
                Note for the kitchen{' '}
                <span className="text-xs font-normal text-ink-muted">(optional)</span>
              </span>
              <input
                type="text"
                maxLength={250}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. less oil, no onion, extra spicy"
                className="h-12 w-full rounded-[14px] border border-line bg-surface px-3.5 text-[15px] text-ink placeholder:text-ink-muted/70 focus:border-brand focus:outline-none"
              />
            </label>
          </div>
        </div>

        {/* Sticky bottom quantity + Add button */}
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 border-t border-line bg-cream/95 px-4 py-3.5 backdrop-blur">
          <div className="flex h-14 items-center rounded-[18px] border border-line bg-surface">
            <button
              type="button"
              aria-label="Decrease quantity"
              disabled={quantity <= 1}
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="flex h-full w-11 items-center justify-center text-xl font-semibold text-ink disabled:opacity-35"
            >
              −
            </button>
            <span className="tabular-nums w-6 text-center text-[17px] font-extrabold text-ink">
              {quantity}
            </span>
            <button
              type="button"
              aria-label="Increase quantity"
              disabled={quantity >= 20}
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              className="flex h-full w-11 items-center justify-center text-xl font-semibold text-ink disabled:opacity-35"
            >
              +
            </button>
          </div>

          <button
            type="button"
            disabled={!item.isAvailable}
            onClick={handleConfirmAdd}
            className="flex h-14 flex-1 items-center justify-between rounded-[18px] bg-brand px-4.5 text-base font-bold text-white shadow-sm transition-colors hover:bg-brand-dark disabled:cursor-not-allowed disabled:bg-[#F1ECE6] disabled:text-ink-muted"
          >
            <span>{item.isAvailable ? 'Add to cart' : 'Sold out'}</span>
            <span className="tabular-nums font-extrabold">{formatInr(lineTotal)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
