import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { ApiError, resolveAssetUrl } from '../../lib/api';
import { createMenuItem, updateMenuItem, uploadMenuImage } from '../../lib/menuApi';
import type {
  ItemVariantInput,
  MenuCategory,
  MenuItem,
  ModifierGroupInput,
} from '../../types/menu';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  DietMark,
  ImageIcon,
  PlusIcon,
  TrashIcon,
  UploadIcon,
} from '../ui/Icons';
import { Modal } from '../ui/Modal';
import { Toggle } from '../ui/Toggle';

interface VariantDraft {
  key: string;
  name: string;
  price: string;
}

interface ModifierDraft {
  key: string;
  name: string;
  priceDelta: string;
}

interface ModifierGroupDraft {
  key: string;
  name: string;
  minSelect: string;
  maxSelect: string;
  modifiers: ModifierDraft[];
}

interface ItemFormModalProps {
  open: boolean;
  item: MenuItem | null;
  categories: MenuCategory[];
  defaultCategoryId: string | null;
  nextSortOrder: number;
  onClose: () => void;
  onSaved: (savedItem: MenuItem, message: string) => void;
  onRequestAddCategory: () => void;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;

let draftCounter = 0;
function nextKey(prefix: string): string {
  draftCounter += 1;
  return `${prefix}-${draftCounter}`;
}

function isValidMoney(value: string): boolean {
  if (value.trim() === '') return false;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return false;
  return /^\d+(\.\d{1,2})?$/.test(value.trim());
}

function swapItems<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

const inputClass =
  'h-9 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:outline-none disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-50 dark:placeholder:text-neutral-500 dark:focus:border-white';

const labelClass = 'mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300';

export function ItemFormModal({
  open,
  item,
  categories,
  defaultCategoryId,
  nextSortOrder,
  onClose,
  onSaved,
  onRequestAddCategory,
}: ItemFormModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [categoryId, setCategoryId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [taxRate, setTaxRate] = useState('5');
  const [prepTimeMin, setPrepTimeMin] = useState('15');
  const [isVeg, setIsVeg] = useState(true);
  const [isAvailable, setIsAvailable] = useState(true);
  const [imageUrl, setImageUrl] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [modifierGroups, setModifierGroups] = useState<ModifierGroupDraft[]>([]);

  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const activeCategories = categories.filter((c) => c.isActive);
  const selectableCategories =
    item && !activeCategories.some((c) => c.id === item.categoryId)
      ? [...activeCategories, ...categories.filter((c) => c.id === item.categoryId)]
      : activeCategories;

  useEffect(() => {
    if (!open) return;

    const fallbackCat =
      defaultCategoryId && activeCategories.some((c) => c.id === defaultCategoryId)
        ? defaultCategoryId
        : (activeCategories[0]?.id ?? '');

    setCategoryId(item?.categoryId ?? fallbackCat);
    setName(item?.name ?? '');
    setDescription(item?.description ?? '');
    setPrice(item ? String(item.price) : '');
    setTaxRate(item ? String(item.taxRate) : '5');
    setPrepTimeMin(item ? String(item.prepTimeMin) : '15');
    setIsVeg(item?.isVeg ?? true);
    setIsAvailable(item?.isAvailable ?? true);
    setImageUrl(item?.imageUrl ?? '');
    setShowUrlInput(false);
    setTags(item?.tags ?? []);
    setTagInput('');
    setVariants(
      item?.variants.map((v) => ({
        key: v.id || nextKey('v'),
        name: v.name,
        price: String(v.price),
      })) ?? [],
    );
    setModifierGroups(
      item?.modifierGroups.map((mg) => ({
        key: mg.id || nextKey('mg'),
        name: mg.name,
        minSelect: String(mg.minSelect),
        maxSelect: String(mg.maxSelect),
        modifiers: mg.modifiers.map((m) => ({
          key: m.id || nextKey('m'),
          name: m.name,
          priceDelta: String(m.priceDelta),
        })),
      })) ?? [],
    );
    setUploadError(null);
    setFormError(null);
    setDragActive(false);
  }, [open, item]);

  // Keep category selected if a new category was just created while modal was open or before
  useEffect(() => {
    if (!open || item || categoryId) return;
    const firstActive = categories.find((c) => c.isActive);
    if (firstActive) setCategoryId(firstActive.id);
  }, [open, item, categoryId, categories]);

  async function handleImageFile(file: File) {
    setUploadError(null);
    const mimeOk = ALLOWED_MIME_TYPES.has(file.type);
    const extOk = !file.type && ALLOWED_EXTENSIONS.test(file.name);
    if (!mimeOk && !extOk) {
      setUploadError('Only JPEG, PNG, and WebP images are allowed.');
      return;
    }
    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      setUploadError('Image must be non-empty and 5 MB or smaller.');
      return;
    }

    setUploading(true);
    try {
      const uploaded = await uploadMenuImage(file);
      setImageUrl(uploaded.url);
    } catch (err) {
      if (err instanceof ApiError) {
        setUploadError(err.message);
      } else {
        setUploadError('Image upload failed. Please try again.');
      }
    } finally {
      setUploading(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleImageFile(file);
    }
  }

  function addTagFromInput() {
    const cleaned = tagInput
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (cleaned.length === 0) return;
    setTags((prev) => {
      const next = [...prev];
      for (const tag of cleaned) {
        if (!next.includes(tag) && next.length < 20) {
          next.push(tag);
        }
      }
      return next;
    });
    setTagInput('');
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addTagFromInput();
    }
  }

  function addVariant() {
    setVariants((prev) => [...prev, { key: nextKey('v'), name: '', price: price || '' }]);
  }

  function updateVariant(key: string, patch: Partial<Omit<VariantDraft, 'key'>>) {
    setVariants((prev) => prev.map((v) => (v.key === key ? { ...v, ...patch } : v)));
  }

  function addModifierGroup() {
    setModifierGroups((prev) => [
      ...prev,
      {
        key: nextKey('mg'),
        name: '',
        minSelect: '0',
        maxSelect: '1',
        modifiers: [{ key: nextKey('m'), name: '', priceDelta: '0' }],
      },
    ]);
  }

  function updateModifierGroup(
    groupKey: string,
    patch: Partial<Omit<ModifierGroupDraft, 'key' | 'modifiers'>>,
  ) {
    setModifierGroups((prev) => prev.map((g) => (g.key === groupKey ? { ...g, ...patch } : g)));
  }

  function addModifier(groupKey: string) {
    setModifierGroups((prev) =>
      prev.map((g) =>
        g.key === groupKey
          ? {
              ...g,
              modifiers: [...g.modifiers, { key: nextKey('m'), name: '', priceDelta: '0' }],
            }
          : g,
      ),
    );
  }

  function updateModifier(
    groupKey: string,
    modKey: string,
    patch: Partial<Omit<ModifierDraft, 'key'>>,
  ) {
    setModifierGroups((prev) =>
      prev.map((g) =>
        g.key === groupKey
          ? {
              ...g,
              modifiers: g.modifiers.map((m) => (m.key === modKey ? { ...m, ...patch } : m)),
            }
          : g,
      ),
    );
  }

  function removeModifier(groupKey: string, modKey: string) {
    setModifierGroups((prev) =>
      prev.map((g) =>
        g.key === groupKey ? { ...g, modifiers: g.modifiers.filter((m) => m.key !== modKey) } : g,
      ),
    );
  }

  function moveModifier(groupKey: string, from: number, to: number) {
    setModifierGroups((prev) =>
      prev.map((g) =>
        g.key === groupKey ? { ...g, modifiers: swapItems(g.modifiers, from, to) } : g,
      ),
    );
  }

  function validateAndBuildPayload(): {
    variantsPayload: ItemVariantInput[];
    modifierGroupsPayload: ModifierGroupInput[];
    error: string | null;
  } {
    if (!categoryId) {
      return { variantsPayload: [], modifierGroupsPayload: [], error: 'Please select a category.' };
    }
    const trimmedName = name.trim();
    if (!trimmedName) {
      return { variantsPayload: [], modifierGroupsPayload: [], error: 'Item name is required.' };
    }
    if (!isValidMoney(price)) {
      return {
        variantsPayload: [],
        modifierGroupsPayload: [],
        error: 'Enter a valid base price (0 or more, up to 2 decimal places).',
      };
    }
    const parsedTax = Number(taxRate);
    if (
      taxRate.trim() === '' ||
      !Number.isFinite(parsedTax) ||
      parsedTax < 0 ||
      parsedTax > 100 ||
      !/^\d+(\.\d{1,2})?$/.test(taxRate.trim())
    ) {
      return {
        variantsPayload: [],
        modifierGroupsPayload: [],
        error: 'Tax rate (GST) must be between 0% and 100% (up to 2 decimal places).',
      };
    }
    const parsedPrep = Number(prepTimeMin);
    if (!Number.isInteger(parsedPrep) || parsedPrep < 1 || parsedPrep > 240) {
      return {
        variantsPayload: [],
        modifierGroupsPayload: [],
        error: 'Prep time must be a whole number between 1 and 240 minutes.',
      };
    }

    const seenVariants = new Set<string>();
    const variantsPayload: ItemVariantInput[] = [];
    for (let i = 0; i < variants.length; i++) {
      const v = variants[i];
      const vName = v.name.trim();
      if (!vName) {
        return {
          variantsPayload: [],
          modifierGroupsPayload: [],
          error: `Variant #${i + 1} needs a name.`,
        };
      }
      const key = vName.toLowerCase();
      if (seenVariants.has(key)) {
        return {
          variantsPayload: [],
          modifierGroupsPayload: [],
          error: `Duplicate variant name "${vName}".`,
        };
      }
      if (!isValidMoney(v.price)) {
        return {
          variantsPayload: [],
          modifierGroupsPayload: [],
          error: `Variant "${vName}" needs a valid price (up to 2 decimal places).`,
        };
      }
      seenVariants.add(key);
      variantsPayload.push({ name: vName, price: Number(v.price), sortOrder: i + 1 });
    }

    const modifierGroupsPayload: ModifierGroupInput[] = [];
    for (let gi = 0; gi < modifierGroups.length; gi++) {
      const g = modifierGroups[gi];
      const gName = g.name.trim();
      if (!gName) {
        return {
          variantsPayload: [],
          modifierGroupsPayload: [],
          error: `Modifier group #${gi + 1} needs a name.`,
        };
      }
      const minSelect = Number(g.minSelect);
      const maxSelect = Number(g.maxSelect);
      if (!Number.isInteger(minSelect) || minSelect < 0) {
        return {
          variantsPayload: [],
          modifierGroupsPayload: [],
          error: `Modifier group "${gName}": minimum selection must be 0 or more.`,
        };
      }
      if (!Number.isInteger(maxSelect) || maxSelect < 1) {
        return {
          variantsPayload: [],
          modifierGroupsPayload: [],
          error: `Modifier group "${gName}": maximum selection must be at least 1.`,
        };
      }
      if (minSelect > maxSelect) {
        return {
          variantsPayload: [],
          modifierGroupsPayload: [],
          error: `Modifier group "${gName}": min select (${minSelect}) cannot exceed max select (${maxSelect}).`,
        };
      }
      if (minSelect > g.modifiers.length) {
        return {
          variantsPayload: [],
          modifierGroupsPayload: [],
          error: `Modifier group "${gName}": add at least ${minSelect} option(s) to satisfy min select.`,
        };
      }

      const seenMods = new Set<string>();
      const modifiersPayload = [];
      for (let mi = 0; mi < g.modifiers.length; mi++) {
        const m = g.modifiers[mi];
        const mName = m.name.trim();
        if (!mName) {
          return {
            variantsPayload: [],
            modifierGroupsPayload: [],
            error: `Modifier group "${gName}": option #${mi + 1} needs a name.`,
          };
        }
        const mKey = mName.toLowerCase();
        if (seenMods.has(mKey)) {
          return {
            variantsPayload: [],
            modifierGroupsPayload: [],
            error: `Modifier group "${gName}": duplicate option "${mName}".`,
          };
        }
        if (!isValidMoney(m.priceDelta)) {
          return {
            variantsPayload: [],
            modifierGroupsPayload: [],
            error: `Modifier "${mName}" in "${gName}": enter a valid extra price (0 or more).`,
          };
        }
        seenMods.add(mKey);
        modifiersPayload.push({
          name: mName,
          priceDelta: Number(m.priceDelta),
          sortOrder: mi + 1,
        });
      }

      modifierGroupsPayload.push({
        name: gName,
        minSelect,
        maxSelect,
        sortOrder: gi + 1,
        modifiers: modifiersPayload,
      });
    }

    return { variantsPayload, modifierGroupsPayload, error: null };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading) return;

    const { variantsPayload, modifierGroupsPayload, error } = validateAndBuildPayload();
    if (error) {
      setFormError(error);
      return;
    }

    // Flush any pending tag typed without pressing Enter
    const finalTags = [...tags];
    if (tagInput.trim()) {
      for (const raw of tagInput.split(',')) {
        const cleaned = raw.trim().toLowerCase();
        if (cleaned && !finalTags.includes(cleaned) && finalTags.length < 20) {
          finalTags.push(cleaned);
        }
      }
    }

    const trimmedDesc = description.trim();
    const trimmedImg = imageUrl.trim();

    setSaving(true);
    setFormError(null);
    try {
      if (item) {
        const updated = await updateMenuItem(item.id, {
          categoryId,
          name: name.trim(),
          description: trimmedDesc || null,
          price: Number(price),
          taxRate: Number(taxRate),
          imageUrl: trimmedImg || null,
          isVeg,
          isAvailable,
          prepTimeMin: Number(prepTimeMin),
          tags: finalTags,
          variants: variantsPayload,
          modifierGroups: modifierGroupsPayload,
        });
        onSaved(updated, `Updated "${updated.name}".`);
      } else {
        const created = await createMenuItem({
          categoryId,
          name: name.trim(),
          ...(trimmedDesc ? { description: trimmedDesc } : {}),
          price: Number(price),
          taxRate: Number(taxRate),
          ...(trimmedImg ? { imageUrl: trimmedImg } : {}),
          isVeg,
          isAvailable,
          prepTimeMin: Number(prepTimeMin),
          tags: finalTags,
          sortOrder: nextSortOrder,
          variants: variantsPayload,
          modifierGroups: modifierGroupsPayload,
        });
        onSaved(created, `Added "${created.name}" to the menu.`);
      }
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError('Unable to save menu item. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  const previewUrl = resolveAssetUrl(imageUrl);

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving && !uploading) onClose();
      }}
      title={item ? `Edit ${item.name}` : 'Add menu item'}
      description="Configure details, photo, pricing, variants, and modifier groups."
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving || uploading}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="srms-menu-item-form"
            variant="primary"
            size="sm"
            loading={saving}
            disabled={uploading || selectableCategories.length === 0}
          >
            {item ? 'Save changes' : 'Create item'}
          </Button>
        </>
      }
    >
      <form id="srms-menu-item-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        {formError ? (
          <div
            role="alert"
            className="rounded-xl border border-neutral-950 bg-neutral-100 px-3.5 py-2.5 text-xs font-medium text-neutral-950 dark:border-white dark:bg-neutral-800 dark:text-white"
          >
            {formError}
          </div>
        ) : null}

        {selectableCategories.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-300 px-4 py-4 text-center dark:border-neutral-700">
            <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
              Create a category first
            </p>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              Every menu item must belong to an active category.
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={onRequestAddCategory}>
              <PlusIcon className="h-3.5 w-3.5" />
              Add category
            </Button>
          </div>
        ) : null}

        {/* Image & Core details */}
        <div className="grid gap-5 md:grid-cols-[180px_1fr]">
          {/* Image upload */}
          <div className="space-y-2">
            <span className={labelClass}>Item photo</span>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`relative flex aspect-square w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed transition-colors ${
                dragActive
                  ? 'border-neutral-950 bg-neutral-100 dark:border-white dark:bg-neutral-800'
                  : 'border-neutral-300 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-950'
              }`}
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt={name || 'Menu item preview'}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="px-3 text-center">
                  <ImageIcon className="mx-auto h-6 w-6 text-neutral-400 dark:text-neutral-500" />
                  <p className="mt-2 text-[11px] font-medium text-neutral-700 dark:text-neutral-300">
                    Drop photo here
                  </p>
                  <p className="mt-0.5 text-[10px] text-neutral-400 dark:text-neutral-500">
                    JPEG, PNG, WebP · max 5 MB
                  </p>
                </div>
              )}

              {uploading ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-neutral-950/60 text-xs font-medium text-white">
                  <span className="mb-1.5 h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  Uploading...
                </div>
              ) : null}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImageFile(file);
                e.target.value = '';
              }}
            />

            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadIcon className="h-3.5 w-3.5" />
                {imageUrl ? 'Replace' : 'Upload'}
              </Button>
              {imageUrl ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Remove image"
                  disabled={uploading}
                  onClick={() => {
                    setImageUrl('');
                    setUploadError(null);
                  }}
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => setShowUrlInput((prev) => !prev)}
              className="text-[11px] text-neutral-500 underline-offset-2 hover:text-neutral-950 hover:underline dark:text-neutral-400 dark:hover:text-white"
            >
              {showUrlInput ? 'Hide image URL' : 'Or paste image URL'}
            </button>
            {showUrlInput ? (
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://... or /uploads/..."
                maxLength={500}
                className={`${inputClass} h-8 text-xs`}
              />
            ) : null}
            {uploadError ? (
              <p role="alert" className="text-[11px] font-medium text-neutral-900 dark:text-white">
                {uploadError}
              </p>
            ) : null}
          </div>

          {/* Fields */}
          <div className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="item-name" className={labelClass}>
                  Item name *
                </label>
                <input
                  id="item-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="e.g. Paneer Butter Masala"
                  maxLength={150}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="item-category" className={labelClass}>
                  Category *
                </label>
                <select
                  id="item-category"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className={inputClass}
                >
                  {selectableCategories.length === 0 ? (
                    <option value="">No categories available</option>
                  ) : null}
                  {selectableCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                      {cat.isActive ? '' : ' (Hidden)'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className={labelClass}>Dietary type *</span>
                <div className="grid h-9 grid-cols-2 gap-1 rounded-lg border border-neutral-300 bg-neutral-50 p-0.5 dark:border-neutral-700 dark:bg-neutral-950">
                  <button
                    type="button"
                    onClick={() => setIsVeg(true)}
                    className={`flex items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors ${
                      isVeg
                        ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                        : 'text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white'
                    }`}
                  >
                    <DietMark isVeg={true} className="h-3 w-3" />
                    Veg
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsVeg(false)}
                    className={`flex items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors ${
                      !isVeg
                        ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                        : 'text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white'
                    }`}
                  >
                    <DietMark isVeg={false} className="h-3 w-3" />
                    Non-veg
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="item-price" className={labelClass}>
                  Base price (₹) *
                </label>
                <input
                  id="item-price"
                  type="number"
                  step="0.01"
                  min="0"
                  value={price}
                  onChange={(e) => {
                    setPrice(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="260"
                  className={`${inputClass} tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="item-tax" className={labelClass}>
                  GST (%)
                </label>
                <input
                  id="item-tax"
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  className={`${inputClass} tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="item-prep" className={labelClass}>
                  Prep time (min)
                </label>
                <input
                  id="item-prep"
                  type="number"
                  step="1"
                  min="1"
                  max="240"
                  value={prepTimeMin}
                  onChange={(e) => setPrepTimeMin(e.target.value)}
                  className={`${inputClass} tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label htmlFor="item-description" className={labelClass}>
                Description
              </label>
              <textarea
                id="item-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short guest-facing description of ingredients and taste."
                maxLength={1000}
                className="w-full resize-none rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:border-neutral-950 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-50 dark:placeholder:text-neutral-500 dark:focus:border-white"
              />
            </div>

            {/* Tags */}
            <div>
              <label htmlFor="item-tags" className={labelClass}>
                Tags
              </label>
              <div className="flex gap-2">
                <input
                  id="item-tags"
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={handleTagKeyDown}
                  placeholder="bestseller, spicy, tandoor (press Enter)"
                  className={inputClass}
                />
                <Button variant="outline" size="sm" className="h-9" onClick={addTagFromInput}>
                  Add
                </Button>
              </div>
              {tags.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <Badge key={tag} variant="subtle" className="pr-1">
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                        aria-label={`Remove tag ${tag}`}
                        className="ml-0.5 rounded-full p-0.5 hover:bg-neutral-300 dark:hover:bg-neutral-700"
                      >
                        <CloseIcon className="h-2.5 w-2.5" />
                      </button>
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Availability */}
            <div className="flex items-center justify-between rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 dark:border-neutral-800 dark:bg-neutral-950">
              <div>
                <p className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">
                  {isAvailable ? 'Available on menu' : 'Marked sold out'}
                </p>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {item?.autoUnavailable && !isAvailable
                    ? 'Auto-hidden due to stock. Switching on clears the stock flag.'
                    : 'Sold-out items appear greyed out on the guest menu.'}
                </p>
              </div>
              <Toggle
                checked={isAvailable}
                onChange={setIsAvailable}
                label="Toggle item availability"
              />
            </div>
          </div>
        </div>

        {/* Variants section */}
        <section className="border-t border-neutral-200 pt-5 dark:border-neutral-800">
          <div className="mb-3 flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                Variants
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Optional portion sizes or styles with their own price (e.g. Half, Full).
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={addVariant}>
              <PlusIcon className="h-3.5 w-3.5" />
              Add variant
            </Button>
          </div>

          {variants.length === 0 ? (
            <p className="rounded-xl border border-dashed border-neutral-200 px-4 py-3 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              No variants added. Guests will order at the base price.
            </p>
          ) : (
            <div className="space-y-2">
              {variants.map((variant, index) => (
                <div
                  key={variant.key}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 p-2.5 sm:flex-nowrap dark:border-neutral-800 dark:bg-neutral-950"
                >
                  <span className="tabular-nums w-5 text-center text-xs text-neutral-400">
                    {index + 1}
                  </span>
                  <input
                    type="text"
                    value={variant.name}
                    onChange={(e) => updateVariant(variant.key, { name: e.target.value })}
                    placeholder="Variant name (e.g. Half)"
                    maxLength={60}
                    className={`${inputClass} flex-1`}
                  />
                  <div className="relative w-32 shrink-0">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-neutral-400">
                      ₹
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={variant.price}
                      onChange={(e) => updateVariant(variant.key, { price: e.target.value })}
                      placeholder="160"
                      aria-label={`Price for variant ${variant.name || index + 1}`}
                      className={`${inputClass} tabular-nums pl-6`}
                    />
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => setVariants((prev) => swapItems(prev, index, index - 1))}
                      aria-label="Move variant up"
                      className="flex h-8 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-200 disabled:opacity-30 dark:hover:bg-neutral-800"
                    >
                      <ChevronUpIcon />
                    </button>
                    <button
                      type="button"
                      disabled={index === variants.length - 1}
                      onClick={() => setVariants((prev) => swapItems(prev, index, index + 1))}
                      aria-label="Move variant down"
                      className="flex h-8 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-200 disabled:opacity-30 dark:hover:bg-neutral-800"
                    >
                      <ChevronDownIcon />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setVariants((prev) => prev.filter((v) => v.key !== variant.key))
                      }
                      aria-label="Remove variant"
                      className="flex h-8 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-200 hover:text-neutral-950 dark:hover:bg-neutral-800 dark:hover:text-white"
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Modifier Groups section */}
        <section className="border-t border-neutral-200 pt-5 dark:border-neutral-800">
          <div className="mb-3 flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                Modifier groups
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Customisation choices like Spice level (required, pick 1) or Add-ons (optional, pick
                up to 2).
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={addModifierGroup}>
              <PlusIcon className="h-3.5 w-3.5" />
              Add group
            </Button>
          </div>

          {modifierGroups.length === 0 ? (
            <p className="rounded-xl border border-dashed border-neutral-200 px-4 py-3 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              No modifier groups added.
            </p>
          ) : (
            <div className="space-y-3">
              {modifierGroups.map((group, gIndex) => {
                const isRequired = Number(group.minSelect) > 0;
                return (
                  <div
                    key={group.key}
                    className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 dark:border-neutral-800 dark:bg-neutral-950"
                  >
                    <div className="flex flex-wrap items-end gap-2.5">
                      <div className="min-w-[180px] flex-1">
                        <label className={labelClass}>
                          Group name{' '}
                          <Badge
                            variant={isRequired ? 'solid' : 'outline'}
                            className="ml-1 px-1.5 py-0 text-[10px]"
                          >
                            {isRequired ? 'Required' : 'Optional'}
                          </Badge>
                        </label>
                        <input
                          type="text"
                          value={group.name}
                          onChange={(e) => updateModifierGroup(group.key, { name: e.target.value })}
                          placeholder="e.g. Spice level"
                          maxLength={80}
                          className={inputClass}
                        />
                      </div>

                      <div className="w-20">
                        <label className={labelClass}>Min</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={group.minSelect}
                          onChange={(e) =>
                            updateModifierGroup(group.key, { minSelect: e.target.value })
                          }
                          className={`${inputClass} tabular-nums`}
                        />
                      </div>

                      <div className="w-20">
                        <label className={labelClass}>Max</label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={group.maxSelect}
                          onChange={(e) =>
                            updateModifierGroup(group.key, { maxSelect: e.target.value })
                          }
                          className={`${inputClass} tabular-nums`}
                        />
                      </div>

                      <div className="flex h-9 items-center gap-0.5">
                        <button
                          type="button"
                          disabled={gIndex === 0}
                          onClick={() =>
                            setModifierGroups((prev) => swapItems(prev, gIndex, gIndex - 1))
                          }
                          aria-label="Move modifier group up"
                          className="flex h-8 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-200 disabled:opacity-30 dark:hover:bg-neutral-800"
                        >
                          <ChevronUpIcon />
                        </button>
                        <button
                          type="button"
                          disabled={gIndex === modifierGroups.length - 1}
                          onClick={() =>
                            setModifierGroups((prev) => swapItems(prev, gIndex, gIndex + 1))
                          }
                          aria-label="Move modifier group down"
                          className="flex h-8 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-200 disabled:opacity-30 dark:hover:bg-neutral-800"
                        >
                          <ChevronDownIcon />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setModifierGroups((prev) => prev.filter((g) => g.key !== group.key))
                          }
                          aria-label="Remove modifier group"
                          className="flex h-8 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-200 hover:text-neutral-950 dark:hover:bg-neutral-800 dark:hover:text-white"
                        >
                          <TrashIcon />
                        </button>
                      </div>
                    </div>

                    {/* Options */}
                    <div className="mt-3 space-y-1.5 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                          Options ({group.modifiers.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => addModifier(group.key)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-neutral-950 hover:underline dark:text-white"
                        >
                          <PlusIcon className="h-3 w-3" />
                          Add option
                        </button>
                      </div>

                      {group.modifiers.length === 0 ? (
                        <p className="py-1 text-xs text-neutral-400 dark:text-neutral-500">
                          No options yet.
                        </p>
                      ) : (
                        group.modifiers.map((mod, mIndex) => (
                          <div key={mod.key} className="flex items-center gap-2">
                            <input
                              type="text"
                              value={mod.name}
                              onChange={(e) =>
                                updateModifier(group.key, mod.key, { name: e.target.value })
                              }
                              placeholder="Option (e.g. Extra butter)"
                              maxLength={80}
                              className={`${inputClass} h-8 flex-1 text-xs`}
                            />
                            <div className="relative w-28 shrink-0">
                              <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-[11px] text-neutral-400">
                                +₹
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={mod.priceDelta}
                                onChange={(e) =>
                                  updateModifier(group.key, mod.key, { priceDelta: e.target.value })
                                }
                                placeholder="0"
                                aria-label={`Extra price for option ${mod.name || mIndex + 1}`}
                                className={`${inputClass} tabular-nums h-8 pl-6 text-xs`}
                              />
                            </div>
                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                disabled={mIndex === 0}
                                onClick={() => moveModifier(group.key, mIndex, mIndex - 1)}
                                aria-label="Move option up"
                                className="flex h-7 w-6 items-center justify-center rounded text-neutral-500 hover:bg-neutral-200 disabled:opacity-30 dark:hover:bg-neutral-800"
                              >
                                <ChevronUpIcon className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={mIndex === group.modifiers.length - 1}
                                onClick={() => moveModifier(group.key, mIndex, mIndex + 1)}
                                aria-label="Move option down"
                                className="flex h-7 w-6 items-center justify-center rounded text-neutral-500 hover:bg-neutral-200 disabled:opacity-30 dark:hover:bg-neutral-800"
                              >
                                <ChevronDownIcon className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeModifier(group.key, mod.key)}
                                aria-label="Remove option"
                                className="flex h-7 w-6 items-center justify-center rounded text-neutral-500 hover:bg-neutral-200 hover:text-neutral-950 dark:hover:bg-neutral-800 dark:hover:text-white"
                              >
                                <CloseIcon className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </form>
    </Modal>
  );
}
