import { useCallback, useEffect, useMemo, useState } from 'react';
import { CategoryFormModal } from '../components/menu/CategoryFormModal';
import { CategoryManagerTab } from '../components/menu/CategoryManagerTab';
import { CategorySidebar } from '../components/menu/CategorySidebar';
import { ConfirmActionModal } from '../components/menu/ConfirmActionModal';
import { ItemFormModal } from '../components/menu/ItemFormModal';
import { ModifiersOverviewTab } from '../components/menu/ModifiersOverviewTab';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import {
  CheckCircleIcon,
  CloseIcon,
  DietMark,
  EditIcon,
  ImageIcon,
  PlusIcon,
  RefreshIcon,
  RotateCcwIcon,
  SearchIcon,
  TrashIcon,
} from '../components/ui/Icons';
import { Toggle } from '../components/ui/Toggle';
import { ApiError, resolveAssetUrl } from '../lib/api';
import {
  deactivateCategory,
  deactivateMenuItem,
  formatInr,
  listCategories,
  listMenuItems,
  reorderCategories,
  setItemAvailability,
  updateCategory,
  updateMenuItem,
} from '../lib/menuApi';
import type { MenuCategory, MenuItem } from '../types/menu';

type MenuTab = 'items' | 'categories' | 'modifiers';
type DietFilter = 'all' | 'veg' | 'nonveg';
type AvailabilityFilter = 'all' | 'available' | 'soldout';

interface MenuPageProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
}

interface Notice {
  kind: 'success' | 'error';
  message: string;
}

type ConfirmTarget =
  { type: 'category'; category: MenuCategory } | { type: 'item'; item: MenuItem } | null;

function formatPriceRange(item: MenuItem): string | null {
  if (item.variants.length === 0) return null;
  const prices = item.variants.map((v) => v.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  if (min === max) return `Var ${formatInr(min)}`;
  return `${formatInr(min)}–${formatInr(max)}`;
}

export function MenuPage({ searchQuery, onSearchChange }: MenuPageProps) {
  const [activeTab, setActiveTab] = useState<MenuTab>('items');
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Filters
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [dietFilter, setDietFilter] = useState<DietFilter>('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all');
  const [showInactive, setShowInactive] = useState(false);

  // Async action tracking
  const [reordering, setReordering] = useState(false);
  const [togglingIds, setTogglingIds] = useState<string[]>([]);
  const [restoringIds, setRestoringIds] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);

  // Modals
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<MenuCategory | null>(null);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget>(null);

  const showNotice = useCallback((kind: Notice['kind'], message: string) => {
    setNotice({ kind, message });
  }, []);

  useEffect(() => {
    if (!notice || notice.kind !== 'success') return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const loadMenu = useCallback(async (mode: 'initial' | 'refresh' = 'initial') => {
    if (mode === 'initial') {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    setLoadError(null);

    try {
      const [cats, menuItems] = await Promise.all([
        listCategories(true),
        listMenuItems({ includeInactive: true }),
      ]);
      setCategories(cats);
      setItems(menuItems);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Unable to load menu data. Make sure the backend API is running.';
      setLoadError(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadMenu('initial');
  }, [loadMenu]);

  // Derived stats
  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const activeCategories = useMemo(() => categories.filter((c) => c.isActive), [categories]);
  const soldOutCount = useMemo(
    () => activeItems.filter((i) => !i.isAvailable).length,
    [activeItems],
  );
  const totalModifierGroups = useMemo(
    () => activeItems.reduce((sum, i) => sum + i.modifierGroups.length, 0),
    [activeItems],
  );
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  // Sync activeItemCount per category accurately after optimistic mutations
  const categoriesWithCounts = useMemo(
    () =>
      categories.map((cat) => ({
        ...cat,
        activeItemCount: activeItems.filter((item) => item.categoryId === cat.id).length,
      })),
    [categories, activeItems],
  );

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (!showInactive && !item.isActive) return false;
      if (selectedCategoryId && item.categoryId !== selectedCategoryId) return false;
      if (dietFilter === 'veg' && !item.isVeg) return false;
      if (dietFilter === 'nonveg' && item.isVeg) return false;
      if (availabilityFilter === 'available' && !item.isAvailable) return false;
      if (availabilityFilter === 'soldout' && item.isAvailable) return false;
      if (query) {
        const catName = categoryById.get(item.categoryId)?.name.toLowerCase() ?? '';
        const haystack = [item.name, item.description ?? '', catName, ...item.tags]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [
    items,
    showInactive,
    selectedCategoryId,
    dietFilter,
    availabilityFilter,
    searchQuery,
    categoryById,
  ]);

  const hasFilters =
    selectedCategoryId !== null ||
    dietFilter !== 'all' ||
    availabilityFilter !== 'all' ||
    showInactive ||
    searchQuery.trim().length > 0;

  function clearFilters() {
    setSelectedCategoryId(null);
    setDietFilter('all');
    setAvailabilityFilter('all');
    setShowInactive(false);
    onSearchChange('');
  }

  function openAddCategory() {
    setEditingCategory(null);
    setCategoryModalOpen(true);
  }

  function openEditCategory(category: MenuCategory) {
    setEditingCategory(category);
    setCategoryModalOpen(true);
  }

  function openAddItem() {
    setEditingItem(null);
    setItemModalOpen(true);
  }

  function openEditItem(item: MenuItem) {
    setEditingItem(item);
    setItemModalOpen(true);
  }

  async function handleReorderCategories(orderedActiveIds: string[]) {
    const previous = categories;
    const byId = new Map(categories.map((c) => [c.id, c]));
    const inactiveIds = categories.filter((c) => !c.isActive).map((c) => c.id);
    const fullOrderedIds = [...orderedActiveIds, ...inactiveIds];

    const optimistic = fullOrderedIds
      .map((id, idx) => {
        const cat = byId.get(id);
        return cat ? { ...cat, sortOrder: idx + 1 } : null;
      })
      .filter((c): c is MenuCategory => c !== null);

    setCategories(optimistic);
    setReordering(true);

    try {
      const saved = await reorderCategories(fullOrderedIds);
      setCategories(saved);
      showNotice('success', 'Category order saved.');
    } catch (err) {
      setCategories(previous);
      showNotice('error', err instanceof ApiError ? err.message : 'Failed to save category order.');
    } finally {
      setReordering(false);
    }
  }

  async function handleToggleAvailability(item: MenuItem, nextAvailable: boolean) {
    if (!item.isActive || togglingIds.includes(item.id)) return;

    const previousItem = item;
    setTogglingIds((prev) => [...prev, item.id]);
    setItems((prev) =>
      prev.map((i) =>
        i.id === item.id ? { ...i, isAvailable: nextAvailable, autoUnavailable: false } : i,
      ),
    );

    try {
      const updated = await setItemAvailability(item.id, nextAvailable);
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      showNotice(
        'success',
        `"${updated.name}" marked ${updated.isAvailable ? 'available' : 'sold out'}.`,
      );
    } catch (err) {
      setItems((prev) => prev.map((i) => (i.id === previousItem.id ? previousItem : i)));
      showNotice(
        'error',
        err instanceof ApiError ? err.message : 'Unable to update item availability.',
      );
    } finally {
      setTogglingIds((prev) => prev.filter((id) => id !== item.id));
    }
  }

  async function handleRestoreCategory(category: MenuCategory) {
    setRestoringIds((prev) => [...prev, category.id]);
    try {
      await updateCategory(category.id, { isActive: true });
      await loadMenu('refresh');
      showNotice('success', `Restored category "${category.name}".`);
    } catch (err) {
      showNotice('error', err instanceof ApiError ? err.message : 'Unable to restore category.');
    } finally {
      setRestoringIds((prev) => prev.filter((id) => id !== category.id));
    }
  }

  async function handleRestoreItem(item: MenuItem) {
    setRestoringIds((prev) => [...prev, item.id]);
    try {
      const updated = await updateMenuItem(item.id, { isActive: true, isAvailable: true });
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      showNotice('success', `Restored "${updated.name}" and marked it available.`);
    } catch (err) {
      showNotice('error', err instanceof ApiError ? err.message : 'Unable to restore item.');
    } finally {
      setRestoringIds((prev) => prev.filter((id) => id !== item.id));
    }
  }

  async function handleConfirmAction() {
    if (!confirmTarget) return;
    setConfirming(true);

    try {
      if (confirmTarget.type === 'category') {
        await deactivateCategory(confirmTarget.category.id);
        if (selectedCategoryId === confirmTarget.category.id) {
          setSelectedCategoryId(null);
        }
        await loadMenu('refresh');
        showNotice('success', `Hidden category "${confirmTarget.category.name}".`);
      } else {
        const res = await deactivateMenuItem(confirmTarget.item.id);
        setItems((prev) => prev.map((i) => (i.id === res.item.id ? res.item : i)));
        showNotice('success', `Hidden "${confirmTarget.item.name}" from the menu.`);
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

  const nextCategorySortOrder =
    categories.length > 0 ? Math.max(...categories.map((c) => c.sortOrder)) + 1 : 1;

  const nextItemSortOrder = useMemo(() => {
    const scope = selectedCategoryId
      ? items.filter((i) => i.categoryId === selectedCategoryId)
      : items;
    return scope.length > 0 ? Math.max(...scope.map((i) => i.sortOrder)) + 1 : 1;
  }, [items, selectedCategoryId]);

  const confirmDialogTitle =
    confirmTarget?.type === 'category'
      ? `Hide "${confirmTarget.category.name}"?`
      : confirmTarget?.type === 'item'
        ? `Hide "${confirmTarget.item.name}"?`
        : '';

  const confirmDialogDescription =
    confirmTarget?.type === 'category'
      ? confirmTarget.category.activeItemCount > 0
        ? `This category currently has ${confirmTarget.category.activeItemCount} active item(s). Hiding it removes the section from the guest menu until you restore it.`
        : 'Hiding this category removes it from the guest menu. You can restore it anytime under Hidden categories.'
      : confirmTarget?.type === 'item'
        ? 'This item will be marked inactive and unavailable on the guest menu. You can restore it anytime by enabling "Show hidden".'
        : '';

  return (
    <div className="space-y-5">
      {/* Page header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
            Menu & pricing
          </h1>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
            {activeItems.length} {activeItems.length === 1 ? 'item' : 'items'} ·{' '}
            {activeCategories.length} {activeCategories.length === 1 ? 'category' : 'categories'}
            {soldOutCount > 0 ? ` · ${soldOutCount} sold out` : ''} · changes reach the guest menu
            immediately
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            loading={refreshing}
            onClick={() => void loadMenu('refresh')}
          >
            <RefreshIcon className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={openAddCategory}>
            <PlusIcon className="h-3.5 w-3.5" />
            Add category
          </Button>
          <Button variant="primary" size="sm" onClick={openAddItem}>
            <PlusIcon className="h-3.5 w-3.5" />
            Add item
          </Button>
        </div>
      </div>

      {/* Inline toast/notice */}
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

      {/* Tab bar */}
      <div className="border-b border-neutral-200 dark:border-neutral-800">
        <nav className="-mb-px flex gap-6" aria-label="Menu sections">
          {(
            [
              { id: 'items', label: 'Items', count: activeItems.length },
              { id: 'categories', label: 'Categories', count: activeCategories.length },
              { id: 'modifiers', label: 'Modifiers', count: totalModifierGroups },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 border-b-2 px-0.5 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'border-neutral-950 text-neutral-950 dark:border-white dark:text-white'
                    : 'border-transparent text-neutral-500 hover:border-neutral-300 hover:text-neutral-900 dark:text-neutral-400 dark:hover:border-neutral-700 dark:hover:text-neutral-100'
                }`}
              >
                <span>{tab.label}</span>
                <span className="tabular-nums rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Loading / Error states */}
      {loading ? (
        <Card className="p-10 text-center">
          <div className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-neutral-950 border-t-transparent dark:border-white dark:border-t-transparent" />
          <p className="text-sm text-neutral-500 dark:text-neutral-400">Loading menu...</p>
        </Card>
      ) : loadError ? (
        <Card className="p-10 text-center">
          <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">{loadError}</p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Verify the backend server and database are up, then retry.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => void loadMenu('initial')}
          >
            <RefreshIcon className="h-3.5 w-3.5" />
            Retry
          </Button>
        </Card>
      ) : activeTab === 'items' ? (
        <div className="grid gap-4 lg:grid-cols-[248px_minmax(0,1fr)]">
          {/* Desktop draggable category sidebar */}
          <div className="hidden lg:block">
            <CategorySidebar
              categories={categoriesWithCounts}
              totalActiveItems={activeItems.length}
              selectedCategoryId={selectedCategoryId}
              reordering={reordering}
              onSelectCategory={setSelectedCategoryId}
              onAddCategory={openAddCategory}
              onEditCategory={openEditCategory}
              onReorderCategories={(ids) => void handleReorderCategories(ids)}
            />
          </div>

          {/* Items table card */}
          <Card className="min-w-0 overflow-hidden">
            {/* Search & filters */}
            <div className="flex flex-wrap items-center gap-2 border-b border-neutral-100 p-3.5 dark:border-neutral-800">
              <div className="relative min-w-[200px] flex-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400 dark:text-neutral-500" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search items, descriptions, tags"
                  className="h-9 w-full rounded-lg border border-neutral-200 bg-neutral-50 pr-3 pl-8 text-xs text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:focus:border-neutral-600"
                />
              </div>

              {/* Mobile/tablet category selector */}
              <select
                value={selectedCategoryId ?? ''}
                onChange={(e) => setSelectedCategoryId(e.target.value || null)}
                aria-label="Filter by category"
                className="h-9 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs text-neutral-900 focus:border-neutral-400 focus:outline-none lg:hidden dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100"
              >
                <option value="">All categories ({activeItems.length})</option>
                {categoriesWithCounts
                  .filter((c) => c.isActive)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.activeItemCount})
                    </option>
                  ))}
              </select>

              <select
                value={dietFilter}
                onChange={(e) => setDietFilter(e.target.value as DietFilter)}
                aria-label="Filter by type"
                className="h-9 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs text-neutral-900 focus:border-neutral-400 focus:outline-none dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100"
              >
                <option value="all">Type: All</option>
                <option value="veg">Type: Veg</option>
                <option value="nonveg">Type: Non-veg</option>
              </select>

              <select
                value={availabilityFilter}
                onChange={(e) => setAvailabilityFilter(e.target.value as AvailabilityFilter)}
                aria-label="Filter by availability"
                className="h-9 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs text-neutral-900 focus:border-neutral-400 focus:outline-none dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100"
              >
                <option value="all">Availability: All</option>
                <option value="available">Available only</option>
                <option value="soldout">Sold out only</option>
              </select>

              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs text-neutral-700 select-none dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">
                <input
                  type="checkbox"
                  checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)}
                  className="h-3.5 w-3.5 accent-neutral-950 dark:accent-white"
                />
                Show hidden
              </label>

              {hasFilters ? (
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  Clear
                </Button>
              ) : null}
            </div>

            {/* Table */}
            <div className="w-full overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-800">
                    <th className="px-4 py-2.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      Item
                    </th>
                    <th className="px-3 py-2.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      Type
                    </th>
                    <th className="px-3 py-2.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      Category
                    </th>
                    <th className="px-3 py-2.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      Options
                    </th>
                    <th className="px-3 py-2.5 text-right text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      Price
                    </th>
                    <th className="px-3 py-2.5 text-center text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      Available
                    </th>
                    <th className="px-4 py-2.5 text-right text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center">
                        <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                          {activeItems.length === 0 && !showInactive
                            ? 'Your menu is empty'
                            : 'No items match your filters'}
                        </p>
                        <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                          {activeItems.length === 0 && !showInactive
                            ? activeCategories.length === 0
                              ? 'Create your first category, then add dishes with photos, variants, and modifiers.'
                              : 'Add your first dish to publish it to the guest menu.'
                            : 'Try adjusting your search or clearing active filters.'}
                        </p>
                        <div className="mt-4 flex items-center justify-center gap-2">
                          {hasFilters ? (
                            <Button variant="outline" size="sm" onClick={clearFilters}>
                              Clear filters
                            </Button>
                          ) : null}
                          {activeCategories.length === 0 ? (
                            <Button variant="primary" size="sm" onClick={openAddCategory}>
                              <PlusIcon className="h-3.5 w-3.5" />
                              Add category
                            </Button>
                          ) : (
                            <Button variant="primary" size="sm" onClick={openAddItem}>
                              <PlusIcon className="h-3.5 w-3.5" />
                              Add item
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((item) => {
                      const category = categoryById.get(item.categoryId);
                      const imageSrc = resolveAssetUrl(item.imageUrl);
                      const priceRange = formatPriceRange(item);
                      const isToggling = togglingIds.includes(item.id);
                      const isRestoring = restoringIds.includes(item.id);

                      return (
                        <tr
                          key={item.id}
                          className={`transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800/40 ${
                            !item.isActive ? 'opacity-60' : ''
                          }`}
                        >
                          {/* Item + thumb */}
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-800">
                                {imageSrc ? (
                                  <img
                                    src={imageSrc}
                                    alt={item.name}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <ImageIcon className="h-4 w-4 text-neutral-400 dark:text-neutral-500" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`truncate font-medium ${
                                      item.isActive && item.isAvailable
                                        ? 'text-neutral-950 dark:text-neutral-50'
                                        : 'text-neutral-500 dark:text-neutral-400'
                                    }`}
                                  >
                                    {item.name}
                                  </span>
                                  {!item.isActive ? (
                                    <Badge variant="dashed" className="px-1.5 py-0 text-[10px]">
                                      Hidden
                                    </Badge>
                                  ) : !item.isAvailable ? (
                                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                      {item.autoUnavailable ? 'Auto sold out' : 'Sold out'}
                                    </Badge>
                                  ) : null}
                                </div>
                                {item.description || item.tags.length > 0 ? (
                                  <p className="mt-0.5 max-w-[260px] truncate text-xs text-neutral-500 dark:text-neutral-400">
                                    {item.description || item.tags.map((t) => `#${t}`).join(' ')}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          </td>

                          {/* Type */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 text-xs text-neutral-700 dark:text-neutral-300">
                              <DietMark isVeg={item.isVeg} className="h-3.5 w-3.5" />
                              {item.isVeg ? 'Veg' : 'Non-veg'}
                            </span>
                          </td>

                          {/* Category */}
                          <td className="px-3 py-3 text-xs whitespace-nowrap text-neutral-600 dark:text-neutral-300">
                            {category ? category.name : '—'}
                            {category && !category.isActive ? (
                              <span className="ml-1 text-neutral-400">(hidden)</span>
                            ) : null}
                          </td>

                          {/* Variants / Modifiers */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="flex flex-wrap items-center gap-1">
                              {item.variants.length > 0 ? (
                                <Badge variant="subtle" className="px-2 py-0 text-[10px]">
                                  {item.variants.length}{' '}
                                  {item.variants.length === 1 ? 'variant' : 'variants'}
                                </Badge>
                              ) : null}
                              {item.modifierGroups.length > 0 ? (
                                <Badge variant="outline" className="px-2 py-0 text-[10px]">
                                  {item.modifierGroups.length}{' '}
                                  {item.modifierGroups.length === 1 ? 'mod group' : 'mod groups'}
                                </Badge>
                              ) : null}
                              {item.variants.length === 0 && item.modifierGroups.length === 0 ? (
                                <span className="text-xs text-neutral-400 dark:text-neutral-500">
                                  —
                                </span>
                              ) : null}
                            </div>
                          </td>

                          {/* Price */}
                          <td className="tabular-nums px-3 py-3 text-right whitespace-nowrap">
                            <div className="font-semibold text-neutral-950 dark:text-neutral-50">
                              {formatInr(item.price)}
                            </div>
                            {priceRange ? (
                              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                {priceRange}
                              </div>
                            ) : null}
                          </td>

                          {/* Availability toggle */}
                          <td className="px-3 py-3 text-center">
                            <div className="inline-flex justify-center">
                              <Toggle
                                checked={item.isActive && item.isAvailable}
                                disabled={!item.isActive}
                                loading={isToggling}
                                label={`Mark ${item.name} ${item.isAvailable ? 'sold out' : 'available'}`}
                                onChange={(next) => void handleToggleAvailability(item, next)}
                              />
                            </div>
                          </td>

                          {/* Actions */}
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditItem(item)}
                                aria-label={`Edit ${item.name}`}
                                title="Edit item"
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                              >
                                <EditIcon className="h-3.5 w-3.5" />
                              </button>
                              {item.isActive ? (
                                <button
                                  type="button"
                                  onClick={() => setConfirmTarget({ type: 'item', item })}
                                  aria-label={`Hide ${item.name}`}
                                  title="Hide item"
                                  className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                                >
                                  <TrashIcon className="h-3.5 w-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isRestoring}
                                  onClick={() => void handleRestoreItem(item)}
                                  aria-label={`Restore ${item.name}`}
                                  title="Restore item"
                                  className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                                >
                                  <RotateCcwIcon className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 px-4 py-2.5 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              <span className="tabular-nums">
                Showing {filteredItems.length} of {showInactive ? items.length : activeItems.length}{' '}
                {showInactive ? 'total' : 'active'} items
              </span>
              <span>Toggle switches update availability live for guests and kitchen</span>
            </div>
          </Card>
        </div>
      ) : activeTab === 'categories' ? (
        <CategoryManagerTab
          categories={categoriesWithCounts}
          reordering={reordering}
          onAddCategory={openAddCategory}
          onEditCategory={openEditCategory}
          onDeactivateCategory={(category) => setConfirmTarget({ type: 'category', category })}
          onRestoreCategory={(category) => void handleRestoreCategory(category)}
          onReorderCategories={(ids) => void handleReorderCategories(ids)}
          onViewItems={(categoryId) => {
            setSelectedCategoryId(categoryId);
            setActiveTab('items');
          }}
        />
      ) : (
        <ModifiersOverviewTab
          items={activeItems}
          categories={categoriesWithCounts}
          onEditItem={openEditItem}
        />
      )}

      {/* Category Modal */}
      <CategoryFormModal
        open={categoryModalOpen}
        category={editingCategory}
        nextSortOrder={nextCategorySortOrder}
        onClose={() => setCategoryModalOpen(false)}
        onSaved={(message, createdCategoryId) => {
          showNotice('success', message);
          if (createdCategoryId && !editingCategory) {
            setSelectedCategoryId(createdCategoryId);
          }
          void loadMenu('refresh');
        }}
      />

      {/* Item Form Modal */}
      <ItemFormModal
        open={itemModalOpen}
        item={editingItem}
        categories={categoriesWithCounts}
        defaultCategoryId={selectedCategoryId}
        nextSortOrder={nextItemSortOrder}
        onClose={() => setItemModalOpen(false)}
        onRequestAddCategory={() => {
          setItemModalOpen(false);
          openAddCategory();
        }}
        onSaved={(savedItem, message) => {
          setItems((prev) => {
            const exists = prev.some((i) => i.id === savedItem.id);
            if (exists) {
              return prev.map((i) => (i.id === savedItem.id ? savedItem : i));
            }
            return [...prev, savedItem];
          });
          showNotice('success', message);
          void loadMenu('refresh');
        }}
      />

      {/* Confirm hide modal */}
      <ConfirmActionModal
        open={confirmTarget !== null}
        title={confirmDialogTitle}
        description={confirmDialogDescription}
        confirmLabel={confirmTarget?.type === 'category' ? 'Hide category' : 'Hide item'}
        loading={confirming}
        onConfirm={() => void handleConfirmAction()}
        onClose={() => setConfirmTarget(null)}
      />
    </div>
  );
}
