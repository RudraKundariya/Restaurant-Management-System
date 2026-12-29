import { useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '../../lib/api';
import { createFloor, updateFloor } from '../../lib/floorApi';
import type { Floor } from '../../types/floor';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface FloorFormModalProps {
  open: boolean;
  floor: Floor | null;
  nextSortOrder: number;
  onClose: () => void;
  onSaved: (message: string, createdFloorId?: string) => void;
}

export function FloorFormModal({
  open,
  floor,
  nextSortOrder,
  onClose,
  onSaved,
}: FloorFormModalProps) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(floor?.name ?? '');
    setError(null);
  }, [open, floor]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Floor name is required.');
      return;
    }
    if (trimmed.length > 80) {
      setError('Floor name must be 80 characters or fewer.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (floor) {
        await updateFloor(floor.id, { name: trimmed });
        onSaved(`Renamed floor to "${trimmed}".`);
      } else {
        const created = await createFloor({ name: trimmed, sortOrder: nextSortOrder });
        onSaved(`Added floor "${created.name}".`, created.id);
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save floor. Please try again.');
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
      title={floor ? 'Rename floor' : 'Add floor'}
      description={
        floor
          ? 'Update the tab label shown to staff on the floor map.'
          : 'Create a dining area such as Indoor, Terrace, Family, or Rooftop.'
      }
      maxWidthClass="max-w-md"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="srms-floor-form" variant="primary" size="sm" loading={saving}>
            {floor ? 'Save changes' : 'Create floor'}
          </Button>
        </>
      }
    >
      <form id="srms-floor-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        <div>
          <label
            htmlFor="floor-name"
            className="mb-1.5 block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            Floor name
          </label>
          <input
            id="floor-name"
            type="text"
            autoFocus
            maxLength={80}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
            placeholder="e.g. Rooftop"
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
