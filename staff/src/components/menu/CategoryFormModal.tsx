import { useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '../../lib/api';
import { createCategory, updateCategory } from '../../lib/menuApi';
import type { MenuCategory } from '../../types/menu';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface CategoryFormModalProps {
  open: boolean;
  category: MenuCategory | null;
  nextSortOrder: number;
  onClose: () => void;
  onSaved: (message: string, createdCategoryId?: string) => void;
}

export function CategoryFormModal({
  open,
  category,
  nextSortOrder,
  onClose,
  onSaved,
}: CategoryFormModalProps) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(category?.name ?? '');
    setError(null);
  }, [open, category]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Category name is required.');
      return;
    }
    if (trimmed.length > 100) {
      setError('Category name must be 100 characters or fewer.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (category) {
        await updateCategory(category.id, { name: trimmed });
        onSaved(`Renamed category to "${trimmed}".`);
      } else {
        const created = await createCategory({ name: trimmed, sortOrder: nextSortOrder });
        onSaved(`Added category "${created.name}".`, created.id);
      }
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to save category. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={category ? 'Rename category' : 'Add category'}
      description={
        category
          ? 'Update how this section appears on the guest menu and POS.'
          : 'Group dishes into sections like Starters, Main Course, Breads, or Desserts.'
      }
      maxWidthClass="max-w-md"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="srms-category-form"
            variant="primary"
            size="sm"
            loading={saving}
          >
            {category ? 'Save changes' : 'Create category'}
          </Button>
        </>
      }
    >
      <form id="srms-category-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div>
          <label
            htmlFor="category-name"
            className="mb-1.5 block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            Category name
          </label>
          <input
            id="category-name"
            type="text"
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
            placeholder="e.g. Desserts"
            maxLength={100}
            className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-50 dark:placeholder:text-neutral-500 dark:focus:border-white"
          />
          {error ? (
            <p
              role="alert"
              className="mt-2 text-xs font-medium text-neutral-900 dark:text-neutral-100"
            >
              {error}
            </p>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
