import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../lib/api';
import {
  createTable,
  findOpenTablePosition,
  getNextTableLabel,
  TABLE_SHAPE_PRESETS,
} from '../../lib/floorApi';
import type { Floor, FloorTable, TableShape } from '../../types/floor';
import { Button } from '../ui/Button';
import { ShapeGlyph } from '../ui/Icons';
import { Modal } from '../ui/Modal';

interface TableFormModalProps {
  open: boolean;
  floors: Floor[];
  defaultFloorId: string | null;
  allExistingLabels: string[];
  onClose: () => void;
  onCreated: (table: FloorTable) => void;
}

const inputClass =
  'h-9 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-50 dark:placeholder:text-neutral-500 dark:focus:border-white';

const labelClass = 'mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300';

export function TableFormModal({
  open,
  floors,
  defaultFloorId,
  allExistingLabels,
  onClose,
  onCreated,
}: TableFormModalProps) {
  const [floorId, setFloorId] = useState('');
  const [label, setLabel] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [shape, setShape] = useState<TableShape>('rect');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const initialFloor =
        defaultFloorId && floors.some((f) => f.id === defaultFloorId)
          ? defaultFloorId
          : (floors[0]?.id ?? '');
      setFloorId(initialFloor);
      setLabel(getNextTableLabel(allExistingLabels));
      setCapacity('4');
      setShape('rect');
      setError(null);
    }
    wasOpenRef.current = open;
  }, [open, defaultFloorId, floors, allExistingLabels]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!floorId) {
      setError('Select a floor first.');
      return;
    }
    const trimmedLabel = label.trim();
    if (!trimmedLabel) {
      setError('Table label is required.');
      return;
    }
    if (trimmedLabel.length > 20) {
      setError('Table label must be 20 characters or fewer.');
      return;
    }
    const parsedSeats = Number(capacity);
    if (!Number.isInteger(parsedSeats) || parsedSeats < 1 || parsedSeats > 50) {
      setError('Seats must be a whole number between 1 and 50.');
      return;
    }

    const preset = TABLE_SHAPE_PRESETS[shape];
    const targetFloor = floors.find((f) => f.id === floorId);
    const { posX, posY } = findOpenTablePosition(
      targetFloor?.tables ?? [],
      preset.width,
      preset.height,
    );

    setSaving(true);
    setError(null);
    try {
      const created = await createTable({
        floorId,
        label: trimmedLabel,
        capacity: parsedSeats,
        shape,
        posX,
        posY,
        width: preset.width,
        height: preset.height,
      });
      onCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create table. Please try again.');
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
      title="Add table"
      description="Place a new table onto the floor canvas. You can drag and resize it afterwards."
      maxWidthClass="max-w-md"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="srms-table-form"
            variant="primary"
            size="sm"
            loading={saving}
            disabled={floors.length === 0}
          >
            Add table
          </Button>
        </>
      }
    >
      <form id="srms-table-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-neutral-950 bg-neutral-100 px-3 py-2 text-xs font-medium text-neutral-950 dark:border-white dark:bg-neutral-800 dark:text-white"
          >
            {error}
          </div>
        ) : null}

        <div>
          <label htmlFor="new-table-floor" className={labelClass}>
            Floor
          </label>
          <select
            id="new-table-floor"
            value={floorId}
            onChange={(e) => setFloorId(e.target.value)}
            className={inputClass}
          >
            {floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="new-table-label" className={labelClass}>
              Label
            </label>
            <input
              id="new-table-label"
              type="text"
              autoFocus
              maxLength={20}
              value={label}
              onChange={(e) => {
                setLabel(e.target.value);
                if (error) setError(null);
              }}
              placeholder="T16"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="new-table-seats" className={labelClass}>
              Seats
            </label>
            <input
              id="new-table-seats"
              type="number"
              min={1}
              max={50}
              step={1}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </div>
        </div>

        <div>
          <span className={labelClass}>Shape</span>
          <div className="grid grid-cols-3 gap-2">
            {(['square', 'rect', 'round'] as TableShape[]).map((s) => {
              const active = shape === s;
              const preset = TABLE_SHAPE_PRESETS[s];
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setShape(s)}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-3 text-xs font-medium transition-colors ${
                    active
                      ? 'border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950'
                      : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800'
                  }`}
                >
                  <ShapeGlyph shape={s} className="h-5 w-5" />
                  <span>{preset.label}</span>
                  <span
                    className={`tabular-nums text-[10px] ${
                      active ? 'opacity-80' : 'text-neutral-400 dark:text-neutral-500'
                    }`}
                  >
                    {preset.width}×{preset.height}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </form>
    </Modal>
  );
}
