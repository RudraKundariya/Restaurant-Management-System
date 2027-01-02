import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../lib/api';
import { TABLE_STATUS_LABELS } from '../../lib/floorApi';
import {
  formatInr,
  generateStaffIdempotencyKey,
  getStaffMenu,
  placeWaiterOrder,
} from '../../lib/waiterApi';
import type { KitchenTicket } from '../../types/kitchen';
import type {
  StaffMenuCategory,
  StaffMenuItem,
  StaffMenuModifierGroup,
  WaiterTableSummary,
} from '../../types/waiter';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { CloseIcon, DietMark, PlusIcon, SearchIcon, TrashIcon } from '../ui/Icons';

interface DraftLine {
  key: string;
  menuItemId: string;
  name: string;
  isVeg: boolean;
  variantId: string | null;
  variantName: string | null;
  modifierIds: string[];
  modifierLabels: string[];
  unitPrice: number;
  taxRate: number;
  quantity: number;
  note: string;
}

interface WaiterNewOrderModalProps {
  open: boolean;
  restaurantId: string;
  tables: WaiterTableSummary[];
  initialTableId?: string | null;
  onClose: () => void;
  onOrderPlaced: (order: KitchenTicket) => void;
}

function itemNeedsPicker(item: StaffMenuItem): boolean {
  return item.variants.length > 0 || item.modifierGroups.some((g) => g.modifiers.length > 0);
}

function buildLineKey(
  itemId: string,
  variantId: string | null,
  modifierIds: string[],
  note: string,
): string {
  const mods = [...modifierIds].sort().join(',');
  return `${itemId}|${variantId ?? ''}|${mods}|${note.trim().toLowerCase()}`;
}

export function WaiterNewOrderModal({
  open,
  restaurantId,
  tables,
  initialTableId = null,
  onClose,
  onOrderPlaced,
}: WaiterNewOrderModalProps) {
  const [categories, setCategories] = useState<StaffMenuCategory[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);

  const [tableId, setTableId] = useState<string>('');
  const [guestCount, setGuestCount] = useState<string>('2');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [orderNote, setOrderNote] = useState('');
  const [draft, setDraft] = useState<DraftLine[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const pendingKeyRef = useRef<string | null>(null);
  const wasOpenRef = useRef(false);

  // Inline customisation sub-picker
  const [pickingItem, setPickingItem] = useState<StaffMenuItem | null>(null);
  const [pickVariantId, setPickVariantId] = useState<string | null>(null);
  const [pickMods, setPickMods] = useState<Record<string, string[]>>({});
  const [pickNote, setPickNote] = useState('');
  const [pickQty, setPickQty] = useState(1);
  const [pickError, setPickError] = useState<string | null>(null);

  const selectableTables = useMemo(
    () => tables.filter((t) => t.status !== 'OUT_OF_SERVICE'),
    [tables],
  );

  // Only reset draft & fetch menu when modal transitions from closed -> open
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;

    setSubmitError(null);
    setOrderNote('');
    setDraft([]);
    setSearch('');
    setVegOnly(false);
    setActiveCategoryId('ALL');
    setPickingItem(null);
    pendingKeyRef.current = null;

    const preferred =
      initialTableId && selectableTables.some((t) => t.id === initialTableId)
        ? initialTableId
        : (selectableTables[0]?.id ?? '');
    setTableId(preferred);
    setGuestCount('2');

    setMenuLoading(true);
    setMenuError(null);
    getStaffMenu(restaurantId)
      .then((cats) => setCategories(cats))
      .catch((err) =>
        setMenuError(err instanceof ApiError ? err.message : 'Unable to load menu items.'),
      )
      .finally(() => setMenuLoading(false));
  }, [open, restaurantId, initialTableId, selectableTables]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (pickingItem) setPickingItem(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, pickingItem, onClose]);

  const selectedTable = useMemo(
    () => selectableTables.find((t) => t.id === tableId) ?? null,
    [selectableTables, tableId],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const out: StaffMenuItem[] = [];
    for (const cat of categories) {
      if (activeCategoryId !== 'ALL' && cat.id !== activeCategoryId) continue;
      for (const item of cat.items) {
        if (vegOnly && !item.isVeg) continue;
        if (q) {
          const hay = [item.name, cat.name, item.description ?? '', ...item.tags]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) continue;
        }
        out.push(item);
      }
    }
    return out;
  }, [categories, activeCategoryId, search, vegOnly]);

  const totals = useMemo(() => {
    let count = 0;
    let subtotal = 0;
    let tax = 0;
    for (const line of draft) {
      count += line.quantity;
      const lineSub = line.unitPrice * line.quantity;
      subtotal += lineSub;
      tax += (lineSub * line.taxRate) / 100;
    }
    return {
      count,
      subtotal: Math.round(subtotal * 100) / 100,
      tax: Math.round(tax * 100) / 100,
      total: Math.round((subtotal + tax) * 100) / 100,
    };
  }, [draft]);

  if (!open) return null;

  function addDraftLine(line: DraftLine) {
    pendingKeyRef.current = null;
    setSubmitError(null);
    setDraft((prev) => {
      const existing = prev.find((l) => l.key === line.key);
      if (existing) {
        return prev.map((l) =>
          l.key === line.key ? { ...l, quantity: Math.min(20, l.quantity + line.quantity) } : l,
        );
      }
      return [...prev, line];
    });
  }

  function handleQuickTapItem(item: StaffMenuItem) {
    if (!item.isAvailable) return;
    if (itemNeedsPicker(item)) {
      setPickingItem(item);
      setPickVariantId(item.variants.length > 0 ? item.variants[0].id : null);
      setPickMods({});
      setPickNote('');
      setPickQty(1);
      setPickError(null);
      return;
    }

    addDraftLine({
      key: buildLineKey(item.id, null, [], ''),
      menuItemId: item.id,
      name: item.name,
      isVeg: item.isVeg,
      variantId: null,
      variantName: null,
      modifierIds: [],
      modifierLabels: [],
      unitPrice: item.price,
      taxRate: item.taxRate,
      quantity: 1,
      note: '',
    });
  }

  function togglePickModifier(group: StaffMenuModifierGroup, modId: string) {
    setPickError(null);
    setPickMods((prev) => {
      const current = prev[group.id] ?? [];
      if (group.maxSelect === 1) {
        const next = current.includes(modId) && group.minSelect === 0 ? [] : [modId];
        return { ...prev, [group.id]: next };
      }
      if (current.includes(modId)) {
        return { ...prev, [group.id]: current.filter((id) => id !== modId) };
      }
      if (current.length >= group.maxSelect) return prev;
      return { ...prev, [group.id]: [...current, modId] };
    });
  }

  function handleConfirmPick() {
    if (!pickingItem) return;
    if (pickingItem.variants.length > 0 && !pickVariantId) {
      setPickError('Select a portion size.');
      return;
    }
    const modifierIds: string[] = [];
    const modifierLabels: string[] = [];
    let delta = 0;

    for (const group of pickingItem.modifierGroups) {
      if (group.modifiers.length === 0) continue;
      const chosen = pickMods[group.id] ?? [];
      if (chosen.length < group.minSelect) {
        setPickError(`Select at least ${group.minSelect} option(s) for ${group.name}.`);
        return;
      }
      for (const mod of group.modifiers) {
        if (chosen.includes(mod.id)) {
          modifierIds.push(mod.id);
          modifierLabels.push(mod.name);
          delta += mod.priceDelta;
        }
      }
    }

    const variant = pickingItem.variants.find((v) => v.id === pickVariantId) ?? null;
    const base = variant ? variant.price : pickingItem.price;
    const trimmedNote = pickNote.trim();

    addDraftLine({
      key: buildLineKey(pickingItem.id, variant?.id ?? null, modifierIds, trimmedNote),
      menuItemId: pickingItem.id,
      name: pickingItem.name,
      isVeg: pickingItem.isVeg,
      variantId: variant?.id ?? null,
      variantName: variant?.name ?? null,
      modifierIds,
      modifierLabels,
      unitPrice: Math.round((base + delta) * 100) / 100,
      taxRate: pickingItem.taxRate,
      quantity: pickQty,
      note: trimmedNote,
    });
    setPickingItem(null);
  }

  function updateLineQty(key: string, delta: number) {
    pendingKeyRef.current = null;
    setDraft((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  }

  function removeLine(key: string) {
    pendingKeyRef.current = null;
    setDraft((prev) => prev.filter((l) => l.key !== key));
  }

  async function handleSubmit() {
    if (!tableId || draft.length === 0 || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (!pendingKeyRef.current) {
        pendingKeyRef.current = generateStaffIdempotencyKey();
      }
      const parsedGuests = Number.parseInt(guestCount, 10);
      const sendGuests =
        !selectedTable?.activeSessionId &&
        Number.isFinite(parsedGuests) &&
        parsedGuests >= 1 &&
        parsedGuests <= 50
          ? parsedGuests
          : undefined;

      const { order } = await placeWaiterOrder(
        {
          tableId,
          guestCount: sendGuests,
          notes: orderNote.trim() || undefined,
          items: draft.map((line) => ({
            menuItemId: line.menuItemId,
            variantId: line.variantId,
            modifierIds: line.modifierIds,
            note: line.note || undefined,
            quantity: line.quantity,
          })),
        },
        pendingKeyRef.current,
      );
      pendingKeyRef.current = null;
      onOrderPlaced(order);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Unable to send order to kitchen.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="waiter-new-order-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-3 backdrop-blur-[1px] sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-5 py-3.5 dark:border-neutral-800">
          <div>
            <h2
              id="waiter-new-order-title"
              className="text-base font-semibold text-neutral-950 dark:text-neutral-50"
            >
              New waiter order
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Fast entry for walk-in tables · Server recalculates exact GST & totals
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new order dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          {/* Left: Fast menu browser */}
          <div className="flex min-h-0 flex-col border-b border-neutral-200 lg:col-span-7 lg:border-r lg:border-b-0 dark:border-neutral-800">
            {/* Table selector & filters */}
            <div className="space-y-3 border-b border-neutral-100 p-4 dark:border-neutral-800">
              <div className="grid gap-2.5 sm:grid-cols-3">
                <label className="sm:col-span-2">
                  <span className="mb-1 block text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    Table
                  </span>
                  <select
                    value={tableId}
                    onChange={(e) => setTableId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-2.5 text-sm font-medium text-neutral-950 focus:border-neutral-950 focus:outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-50 dark:focus:border-white"
                  >
                    {selectableTables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} · {t.floorName} ({t.capacity} seats ·{' '}
                        {TABLE_STATUS_LABELS[t.status]})
                      </option>
                    ))}
                  </select>
                </label>

                {!selectedTable?.activeSessionId ? (
                  <label>
                    <span className="mb-1 block text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                      Guests
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={guestCount}
                      onChange={(e) => setGuestCount(e.target.value)}
                      className="tabular-nums h-9 w-full rounded-lg border border-neutral-200 bg-white px-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-50 dark:focus:border-white"
                    />
                  </label>
                ) : (
                  <div className="flex flex-col justify-end">
                    <span className="mb-1 block text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                      Session
                    </span>
                    <div className="flex h-9 items-center rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 text-xs font-medium text-neutral-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">
                      Active session · Adding round
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search dish…"
                    className="h-9 w-full rounded-lg border border-neutral-200 bg-white pr-3 pl-8 text-xs text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-50 dark:focus:border-white"
                  />
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={vegOnly}
                  onClick={() => setVegOnly((v) => !v)}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                    vegOnly
                      ? 'border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950'
                      : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300'
                  }`}
                >
                  <DietMark isVeg={true} className="h-3.5 w-3.5" />
                  Veg
                </button>
              </div>

              <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setActiveCategoryId('ALL')}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
                    activeCategoryId === 'ALL'
                      ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                      : 'border border-neutral-200 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800'
                  }`}
                >
                  All
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategoryId(cat.id)}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
                      activeCategoryId === cat.id
                        ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                        : 'border border-neutral-200 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Menu items grid */}
            <div className="flex-1 overflow-y-auto p-4">
              {menuLoading ? (
                <p className="py-12 text-center text-xs text-neutral-500">Loading menu…</p>
              ) : menuError ? (
                <p className="py-12 text-center text-xs text-neutral-900 dark:text-neutral-100">
                  {menuError}
                </p>
              ) : filteredItems.length === 0 ? (
                <p className="py-12 text-center text-xs text-neutral-500">No matching items.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {filteredItems.map((item) => {
                    const customisable = itemNeedsPicker(item);
                    const minPrice =
                      item.variants.length > 0
                        ? Math.min(...item.variants.map((v) => v.price))
                        : item.price;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!item.isAvailable}
                        onClick={() => handleQuickTapItem(item)}
                        className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-left transition-colors ${
                          item.isAvailable
                            ? 'border-neutral-200 bg-white hover:border-neutral-950 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-white'
                            : 'border-dashed border-neutral-200 bg-neutral-50 opacity-50 dark:border-neutral-800 dark:bg-neutral-900/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <DietMark
                              isVeg={item.isVeg}
                              className="h-3.5 w-3.5 text-neutral-600 dark:text-neutral-300"
                            />
                            <p className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                              {item.name}
                            </p>
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                            <span className="tabular-nums font-semibold text-neutral-900 dark:text-neutral-100">
                              {formatInr(minPrice)}
                              {item.variants.length > 1 ? '+' : ''}
                            </span>
                            {!item.isAvailable ? (
                              <Badge variant="outline">Sold out</Badge>
                            ) : customisable ? (
                              <span className="text-[11px]">Options</span>
                            ) : null}
                          </div>
                        </div>
                        {item.isAvailable ? (
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-50">
                            <PlusIcon className="h-3.5 w-3.5" />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Draft order cart & Send to kitchen */}
          <div className="flex min-h-0 flex-col bg-neutral-50/70 lg:col-span-5 dark:bg-neutral-900/40">
            <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <p className="text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                Order ticket · {selectedTable?.label ?? 'Select table'}
              </p>
              <span className="tabular-nums text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                {totals.count} {totals.count === 1 ? 'item' : 'items'}
              </span>
            </div>

            {/* Sub-picker overlay when choosing variants/modifiers */}
            {pickingItem ? (
              <div className="flex-1 space-y-4 overflow-y-auto bg-white p-4 dark:bg-neutral-950">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                      {pickingItem.name}
                    </p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Choose options to add
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPickingItem(null)}
                    className="rounded-md border border-neutral-200 px-2 py-1 text-xs text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
                  >
                    Cancel
                  </button>
                </div>

                {pickingItem.variants.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                      Portion (required)
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {pickingItem.variants.map((v) => {
                        const active = pickVariantId === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              setPickVariantId(v.id);
                              setPickError(null);
                            }}
                            className={`rounded-lg border px-2.5 py-2 text-xs font-medium ${
                              active
                                ? 'border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950'
                                : 'border-neutral-200 bg-white text-neutral-800 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200'
                            }`}
                          >
                            {v.name} · {formatInr(v.price)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {pickingItem.modifierGroups.map((group) => (
                  <div key={group.id} className="space-y-1.5">
                    <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                      {group.name}{' '}
                      <span className="font-normal text-neutral-500">
                        ({group.minSelect > 0 ? `min ${group.minSelect}` : 'optional'}, max{' '}
                        {group.maxSelect})
                      </span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {group.modifiers.map((mod) => {
                        const active = (pickMods[group.id] ?? []).includes(mod.id);
                        return (
                          <button
                            key={mod.id}
                            type="button"
                            onClick={() => togglePickModifier(group, mod.id)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                              active
                                ? 'border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950'
                                : 'border-neutral-200 bg-white text-neutral-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300'
                            }`}
                          >
                            {mod.name}
                            {mod.priceDelta > 0 ? ` +${formatInr(mod.priceDelta)}` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    Item note (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={250}
                    value={pickNote}
                    onChange={(e) => setPickNote(e.target.value)}
                    placeholder="e.g. less spicy, no onion"
                    className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-2.5 text-xs text-neutral-950 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-50"
                  />
                </div>

                {pickError ? (
                  <p role="alert" className="text-xs font-medium text-neutral-950 dark:text-white">
                    {pickError}
                  </p>
                ) : null}

                <div className="flex items-center gap-2 pt-1">
                  <div className="flex h-9 items-center rounded-lg border border-neutral-200 dark:border-neutral-700">
                    <button
                      type="button"
                      onClick={() => setPickQty((q) => Math.max(1, q - 1))}
                      className="h-full w-8 text-sm font-bold"
                    >
                      −
                    </button>
                    <span className="tabular-nums w-6 text-center text-xs font-semibold">
                      {pickQty}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPickQty((q) => Math.min(20, q + 1))}
                      className="h-full w-8 text-sm font-bold"
                    >
                      +
                    </button>
                  </div>
                  <Button className="flex-1" size="sm" onClick={handleConfirmPick}>
                    Add to ticket
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex-1 divide-y divide-neutral-200 overflow-y-auto px-4 dark:divide-neutral-800">
                {draft.length === 0 ? (
                  <p className="py-12 text-center text-xs text-neutral-500">
                    Tap any dish on the left to add it to this table’s order.
                  </p>
                ) : (
                  draft.map((line) => (
                    <div key={line.key} className="flex items-start justify-between gap-2 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
                          {line.name}
                          {line.variantName ? (
                            <span className="text-neutral-500"> ({line.variantName})</span>
                          ) : null}
                        </p>
                        {line.modifierLabels.length > 0 ? (
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                            {line.modifierLabels.join(' · ')}
                          </p>
                        ) : null}
                        {line.note ? (
                          <p className="text-[11px] text-neutral-600 italic dark:text-neutral-300">
                            Note: {line.note}
                          </p>
                        ) : null}
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="flex h-7 items-center rounded-md border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
                            <button
                              type="button"
                              aria-label={`Decrease ${line.name}`}
                              onClick={() => updateLineQty(line.key, -1)}
                              className="h-full w-7 text-xs font-bold"
                            >
                              −
                            </button>
                            <span className="tabular-nums w-5 text-center text-xs font-semibold">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase ${line.name}`}
                              onClick={() => updateLineQty(line.key, 1)}
                              className="h-full w-7 text-xs font-bold"
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeLine(line.key)}
                            aria-label={`Remove ${line.name}`}
                            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                          >
                            <TrashIcon className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <span className="tabular-nums text-xs font-semibold text-neutral-950 dark:text-neutral-50">
                        {formatInr(line.unitPrice * line.quantity)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Footer */}
            <div className="space-y-2.5 border-t border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950">
              <input
                type="text"
                maxLength={500}
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="Order note (optional, e.g. starters first)"
                className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-2.5 text-xs text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-50 dark:focus:border-white"
              />

              {submitError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-neutral-950 bg-neutral-950 px-3 py-2 text-xs text-white dark:border-white dark:bg-white dark:text-neutral-950"
                >
                  {submitError}
                </p>
              ) : null}

              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-neutral-500 dark:text-neutral-400">
                  <span>Est. subtotal</span>
                  <span className="tabular-nums">{formatInr(totals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-neutral-500 dark:text-neutral-400">
                  <span>Est. GST</span>
                  <span className="tabular-nums">{formatInr(totals.tax)}</span>
                </div>
                <div className="flex justify-between text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                  <span>Est. total</span>
                  <span className="tabular-nums">{formatInr(totals.total)}</span>
                </div>
              </div>

              <Button
                className="w-full"
                loading={submitting}
                disabled={!tableId || draft.length === 0}
                onClick={() => void handleSubmit()}
              >
                Send to kitchen · {formatInr(totals.total)}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
