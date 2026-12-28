import { useState, type DragEvent } from 'react';
import type { MenuCategory } from '../../types/menu';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../ui/Card';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  EditIcon,
  GripVerticalIcon,
  PlusIcon,
  RotateCcwIcon,
  TrashIcon,
} from '../ui/Icons';

interface CategoryManagerTabProps {
  categories: MenuCategory[];
  reordering: boolean;
  onAddCategory: () => void;
  onEditCategory: (category: MenuCategory) => void;
  onDeactivateCategory: (category: MenuCategory) => void;
  onRestoreCategory: (category: MenuCategory) => void;
  onReorderCategories: (orderedActiveIds: string[]) => void;
  onViewItems: (categoryId: string) => void;
}

export function CategoryManagerTab({
  categories,
  reordering,
  onAddCategory,
  onEditCategory,
  onDeactivateCategory,
  onRestoreCategory,
  onReorderCategories,
  onViewItems,
}: CategoryManagerTabProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const activeCategories = categories.filter((c) => c.isActive);
  const inactiveCategories = categories.filter((c) => !c.isActive);

  function moveByIndex(fromIndex: number, toIndex: number) {
    if (toIndex < 0 || toIndex >= activeCategories.length || fromIndex === toIndex) return;
    const ids = activeCategories.map((c) => c.id);
    const [moved] = ids.splice(fromIndex, 1);
    ids.splice(toIndex, 0, moved);
    onReorderCategories(ids);
  }

  function handleDragStart(event: DragEvent<HTMLDivElement>, id: string) {
    if (reordering) {
      event.preventDefault();
      return;
    }
    setDraggingId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>, targetId: string) {
    event.preventDefault();
    const sourceId = draggingId ?? event.dataTransfer.getData('text/plain');
    setDraggingId(null);
    setDragOverId(null);
    if (!sourceId || sourceId === targetId) return;

    const fromIndex = activeCategories.findIndex((c) => c.id === sourceId);
    const toIndex = activeCategories.findIndex((c) => c.id === targetId);
    if (fromIndex === -1 || toIndex === -1) return;
    moveByIndex(fromIndex, toIndex);
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Active categories</CardTitle>
            <CardDescription>
              Drag rows or use the arrow buttons to set the exact order shown on the guest menu.
            </CardDescription>
          </div>
          <Button variant="primary" size="sm" onClick={onAddCategory}>
            <PlusIcon className="h-3.5 w-3.5" />
            Add category
          </Button>
        </CardHeader>

        {activeCategories.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              No active menu categories yet. Add one to start building your menu.
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={onAddCategory}>
              <PlusIcon className="h-3.5 w-3.5" />
              Create category
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {activeCategories.map((cat, index) => {
              const isDragging = draggingId === cat.id;
              const isDragOver = dragOverId === cat.id && draggingId !== cat.id;

              return (
                <div
                  key={cat.id}
                  draggable={!reordering}
                  onDragStart={(e) => handleDragStart(e, cat.id)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverId !== cat.id) setDragOverId(cat.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverId === cat.id) setDragOverId(null);
                  }}
                  onDrop={(e) => handleDrop(e, cat.id)}
                  onDragEnd={() => {
                    setDraggingId(null);
                    setDragOverId(null);
                  }}
                  className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800/40 ${
                    isDragging ? 'opacity-40' : ''
                  } ${isDragOver ? 'ring-2 ring-inset ring-neutral-950 dark:ring-white' : ''}`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      title="Drag to reorder"
                      className="flex h-8 w-6 cursor-grab items-center justify-center rounded text-neutral-400 hover:text-neutral-700 active:cursor-grabbing dark:text-neutral-500 dark:hover:text-neutral-200"
                    >
                      <GripVerticalIcon className="h-4 w-4" />
                    </span>
                    <span className="tabular-nums w-6 text-xs font-medium text-neutral-400 dark:text-neutral-500">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-neutral-950 dark:text-neutral-50">
                        {cat.name}
                      </p>
                      <button
                        type="button"
                        onClick={() => onViewItems(cat.id)}
                        className="tabular-nums text-xs text-neutral-500 underline-offset-2 hover:text-neutral-950 hover:underline dark:text-neutral-400 dark:hover:text-white"
                      >
                        {cat.activeItemCount} active {cat.activeItemCount === 1 ? 'item' : 'items'}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <div className="mr-1 flex items-center rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
                      <button
                        type="button"
                        disabled={reordering || index === 0}
                        onClick={() => moveByIndex(index, index - 1)}
                        aria-label={`Move ${cat.name} up`}
                        className="flex h-7 w-7 items-center justify-center rounded-l-lg text-neutral-600 transition-colors hover:bg-neutral-100 disabled:opacity-30 dark:text-neutral-300 dark:hover:bg-neutral-800"
                      >
                        <ChevronUpIcon />
                      </button>
                      <div className="h-4 w-px bg-neutral-200 dark:bg-neutral-800" />
                      <button
                        type="button"
                        disabled={reordering || index === activeCategories.length - 1}
                        onClick={() => moveByIndex(index, index + 1)}
                        aria-label={`Move ${cat.name} down`}
                        className="flex h-7 w-7 items-center justify-center rounded-r-lg text-neutral-600 transition-colors hover:bg-neutral-100 disabled:opacity-30 dark:text-neutral-300 dark:hover:bg-neutral-800"
                      >
                        <ChevronDownIcon />
                      </button>
                    </div>

                    <Button variant="outline" size="sm" onClick={() => onEditCategory(cat)}>
                      <EditIcon className="h-3.5 w-3.5" />
                      Rename
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onDeactivateCategory(cat)}
                      aria-label={`Deactivate ${cat.name}`}
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                      Hide
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {inactiveCategories.length > 0 ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Hidden categories</CardTitle>
              <CardDescription>
                Soft-deleted categories are hidden from the guest menu and can be restored anytime.
              </CardDescription>
            </div>
            <Badge variant="dashed">{inactiveCategories.length} hidden</Badge>
          </CardHeader>
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {inactiveCategories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-3 px-4 py-3 text-neutral-500 dark:text-neutral-400"
              >
                <div className="flex items-center gap-3">
                  <span className="text-sm font-medium">{cat.name}</span>
                  <Badge variant="dashed">Hidden</Badge>
                  <span className="tabular-nums text-xs">
                    {cat.activeItemCount} active {cat.activeItemCount === 1 ? 'item' : 'items'}
                  </span>
                </div>
                <Button variant="outline" size="sm" onClick={() => onRestoreCategory(cat)}>
                  <RotateCcwIcon className="h-3.5 w-3.5" />
                  Restore
                </Button>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
