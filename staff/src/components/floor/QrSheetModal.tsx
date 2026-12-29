import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/api';
import { fetchQrSheetPdf, getSavedGuestBaseUrl, saveGuestBaseUrl } from '../../lib/floorApi';
import type { Floor, QrSheetLayout } from '../../types/floor';
import { Button } from '../ui/Button';
import { DownloadIcon, PrinterIcon } from '../ui/Icons';
import { Modal } from '../ui/Modal';

interface QrSheetModalProps {
  open: boolean;
  floors: Floor[];
  activeFloorId: string | null;
  onClose: () => void;
  onGenerated: (message: string) => void;
}

export function QrSheetModal({
  open,
  floors,
  activeFloorId,
  onClose,
  onGenerated,
}: QrSheetModalProps) {
  const [scope, setScope] = useState<string>('all');
  const [layout, setLayout] = useState<QrSheetLayout>('grid');
  const [baseUrl, setBaseUrl] = useState(getSavedGuestBaseUrl);
  const [generating, setGenerating] = useState<'download' | 'print' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setBaseUrl(getSavedGuestBaseUrl());
    setScope('all');
    setLayout('grid');
    setError(null);
  }, [open]);

  const totalTables = floors.reduce((sum, f) => sum + f.tables.length, 0);
  const selectedFloor = scope === 'all' ? null : floors.find((f) => f.id === scope);
  const targetCount = scope === 'all' ? totalTables : (selectedFloor?.tables.length ?? 0);

  async function handleGenerate(mode: 'download' | 'print') {
    if (targetCount === 0) {
      setError('No active tables in the selected scope.');
      return;
    }

    setGenerating(mode);
    setError(null);
    try {
      saveGuestBaseUrl(baseUrl);
      const { blob, filename } = await fetchQrSheetPdf({
        floorId: scope === 'all' ? undefined : scope,
        layout,
        baseUrl,
        inline: mode === 'print',
      });

      const objectUrl = URL.createObjectURL(blob);
      if (mode === 'print') {
        window.open(objectUrl, '_blank', 'noopener,noreferrer');
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
        onGenerated(`Opened printable QR PDF for ${targetCount} table(s).`);
      } else {
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
        onGenerated(`Downloaded ${filename} (${targetCount} table card(s)).`);
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to generate QR PDF sheet.');
    } finally {
      setGenerating(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!generating) onClose();
      }}
      title="Printable QR sheet (PDF)"
      description="Server-generated A4 PDF using pdfmake — one scannable card per table."
      maxWidthClass="max-w-lg"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={Boolean(generating)}>
            Cancel
          </Button>
          <Button
            variant="outline"
            size="sm"
            loading={generating === 'print'}
            disabled={targetCount === 0 || generating === 'download'}
            onClick={() => void handleGenerate('print')}
          >
            <PrinterIcon className="h-3.5 w-3.5" />
            Open &amp; print
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={generating === 'download'}
            disabled={targetCount === 0 || generating === 'print'}
            onClick={() => void handleGenerate('download')}
          >
            <DownloadIcon className="h-3.5 w-3.5" />
            Download PDF
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-neutral-950 bg-neutral-100 px-3 py-2 text-xs font-medium text-neutral-950 dark:border-white dark:bg-neutral-800 dark:text-white"
          >
            {error}
          </div>
        ) : null}

        {/* Scope */}
        <div>
          <label
            htmlFor="qr-sheet-scope"
            className="mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            Tables to include
          </label>
          <select
            id="qr-sheet-scope"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-50 dark:focus:border-white"
          >
            <option value="all">All active tables ({totalTables})</option>
            {floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.tables.length}){f.id === activeFloorId ? ' — current tab' : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Layout */}
        <div>
          <span className="mb-1.5 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
            Card layout
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  id: 'grid',
                  title: '4 cards / page',
                  desc: '2×2 A4 grid with dashed cut guides',
                },
                {
                  id: 'single',
                  title: '1 card / page',
                  desc: 'Large full-page A4 standee per table',
                },
              ] as const
            ).map((opt) => {
              const active = layout === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLayout(opt.id)}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    active
                      ? 'border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950'
                      : 'border-neutral-200 bg-white text-neutral-900 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  <p className="text-xs font-semibold">{opt.title}</p>
                  <p
                    className={`mt-0.5 text-[11px] ${
                      active ? 'opacity-80' : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Base URL */}
        <div>
          <label
            htmlFor="qr-sheet-base-url"
            className="mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            Guest app base URL
          </label>
          <input
            id="qr-sheet-base-url"
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="http://localhost:3000"
            className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm text-neutral-950 focus:border-neutral-950 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-50 dark:focus:border-white"
          />
          <p className="mt-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            Each card encodes <code className="font-mono">/t/&#123;token&#125;</code>. To scan from
            a phone on your Wi-Fi, use your PC&apos;s LAN IP (e.g.{' '}
            <code className="font-mono">http://192.168.x.x:3000</code>).
          </p>
        </div>

        <div className="rounded-lg border border-neutral-100 bg-neutral-50 px-3 py-2 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-400">
          Ready to generate <strong className="tabular-nums">{targetCount}</strong> table{' '}
          {targetCount === 1 ? 'card' : 'cards'} across{' '}
          <strong className="tabular-nums">
            {layout === 'single' ? targetCount : Math.ceil(targetCount / 4)}
          </strong>{' '}
          A4{' '}
          {layout === 'single'
            ? targetCount === 1
              ? 'page'
              : 'pages'
            : Math.ceil(targetCount / 4) === 1
              ? 'page'
              : 'pages'}
          .
        </div>
      </div>
    </Modal>
  );
}
