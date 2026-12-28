import { useState, type DragEvent } from 'react';
import type { MenuCategory } from '../../types/menu';
import { Card } from '../ui/Card';
import { EditIcon, GripVerticalIcon, PlusIcon } from '../ui/Icons';

interface CategorySidebarProps {
  categories: MenuCategory[];
  totalActiveItems: number;
  selectedCategoryId: string | null;
  reordering: boolean;
  onSelectCategory: (categoryId: string | null) => void;
  onAddCategory: () => void;
  onEditCategory: (category: MenuCategory) => void;
  onReorderCategories: (orderedActiveIds: string[]) => void;
}

export function CategorySidebar({
  categories,
  totalActiveItems,
  selectedCategoryId,
  reordering,
  onSelectCategory,
  onAddCategory,
  onEditCategory,
  onReorderCategories,
}: CategorySidebarProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const visibleCategories = categories.filter((c) => c.isActive);

  function handleDragStart(event: DragEvent<HTMLDivElement>, id: string) {
    if (reordering) {
      event.preventDefault();
      return;
    }
    setDraggingId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>, targetId: string) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (targetId !== dragOverId) {
      setDragOverId(targetId);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>, targetId: string) {
    event.preventDefault();
    const sourceId = draggingId ?? event.dataTransfer.getData('text/plain');
    setDraggingId(null);
    setDragOverId(null);

    if (!sourceId || sourceId === targetId) return;
    const ids = visibleCategories.map((c) => c.id);
    const fromIndex = ids.indexOf(sourceId);
    const toIndex = ids.indexOf(targetId);
    if (fromIndex === -1 || toIndex === -1) return;

    const next = [...ids];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    onReorderCategories(next);
  }

  function handleDragEnd() {
    setDraggingId(null);
    setDragOverId(null);
  }

  return (
    <Card className="p-3">
      <div className="mb-2 flex items-center justify-between px-1.5">
        <h2 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Categories</h2>
        <button
          type="button"
          onClick={onAddCategory}
          aria-label="Add category"
          title="Add category"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition-colors hover:bg-neutral-50 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <PlusIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-0.5">
        <button
          type="button"
          onClick={() => onSelectCategory(null)}
          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
            selectedCategoryId === null
              ? 'bg-neutral-100 font-semibold text-neutral-950 dark:bg-neutral-800 dark:text-white'
              : 'text-neutral-700 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-neutral-800/50'
          }`}
        >
          <span>All items</span>
          <span className="tabular-nums text-xs text-neutral-500 dark:text-neutral-400">
            {totalActiveItems}
          </span>
        </button>

        {visibleCategories.length === 0 ? (
          <div className="rounded-lg border border-dashed border-neutral-200 px-3 py-5 text-center dark:border-neutral-800">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">No categories yet.</p>
            <button
              type="button"
              onClick={onAddCategory}
              className="mt-2 text-xs font-medium text-neutral-950 underline underline-offset-2 dark:text-white"
            >
              Create first category
            </button>
          </div>
        ) : (
          visibleCategories.map((cat) => {
            const isSelected = selectedCategoryId === cat.id;
            const isDragging = draggingId === cat.id;
            const isDragOver = dragOverId === cat.id && draggingId !== cat.id;

            return (
              <div
                key={cat.id}
                draggable={!reordering}
                onDragStart={(e) => handleDragStart(e, cat.id)}
                onDragOver={(e) => handleDragOver(e, cat.id)}
                onDragLeave={() => {
                  if (dragOverId === cat.id) setDragOverId(null);
                }}
                onDrop={(e) => handleDrop(e, cat.id)}
                onDragEnd={handleDragEnd}
                className={`group flex items-center gap-1 rounded-lg px-1 py-1 transition-all ${
                  isSelected
                    ? 'bg-neutral-100 font-semibold text-neutral-950 dark:bg-neutral-800 dark:text-white'
                    : 'text-neutral-700 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-neutral-800/50'
                } ${isDragging ? 'opacity-40' : ''} ${
                  isDragOver ? 'ring-2 ring-inset ring-neutral-950 dark:ring-white' : ''
                }`}
              >
                <span
                  title="Drag to reorder"
                  className="flex h-7 w-5 shrink-0 cursor-grab items-center justify-center text-neutral-300 transition-colors group-hover:text-neutral-500 active:cursor-grabbing dark:text-neutral-600 dark:group-hover:text-neutral-400"
                >
                  <GripVerticalIcon className="h-3.5 w-3.5" />
                </span>
                <button
                  type="button"
                  onClick={() => onSelectCategory(cat.id)}
                  className="min-w-0 flex-1 truncate py-1 text-left text-sm"
                >
                  {cat.name}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditCategory(cat);
                  }}
                  aria-label={`Edit ${cat.name}`}
                  title={`Rename ${cat.name}`}
                  className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-200 hover:text-neutral-950 group-hover:flex focus-visible:flex dark:hover:bg-neutral-700 dark:hover:text-white"
                >
                  <EditIcon className="h-3 w-3" />
                </button>
                <span className="tabular-nums w-6 shrink-0 pr-1 text-right text-xs text-neutral-500 dark:text-neutral-400">
                  {cat.activeItemCount}
                </span>
              </div>
            );
          })
        )}
      </div>

      {visibleCategories.length > 1 ? (
        <p className="mt-3 border-t border-neutral-100 px-1.5 pt-2.5 text-[11px] text-neutral-400 dark:border-neutral-800 dark:text-neutral-500">
          {reordering ? 'Saving new order...' : 'Drag categories to reorder guest menu tabs.'}
        </p>
      ) : null}
    </Card>
  );
}
