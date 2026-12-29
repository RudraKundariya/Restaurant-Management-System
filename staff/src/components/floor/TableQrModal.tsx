import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../../lib/api';
import {
  fetchQrSheetPdf,
  getSavedGuestBaseUrl,
  getTableQr,
  maskQrToken,
  rotateTableQr,
  saveGuestBaseUrl,
} from '../../lib/floorApi';
import type { FloorTable, TableQrDetails } from '../../types/floor';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import {
  CheckCircleIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  RefreshIcon,
} from '../ui/Icons';
import { Modal } from '../ui/Modal';

interface TableQrModalProps {
  open: boolean;
  table: FloorTable | null;
  isOwner: boolean;
  onClose: () => void;
  onRotated: (message: string) => void;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function TableQrModal({ open, table, isOwner, onClose, onRotated }: TableQrModalProps) {
  const [baseUrl, setBaseUrl] = useState(getSavedGuestBaseUrl);
  const [details, setDetails] = useState<TableQrDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [revealToken, setRevealToken] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadQr = useCallback(async (targetTableId: string, urlValue: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await getTableQr(targetTableId, urlValue);
      setDetails(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load QR code.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !table) return;
    const savedUrl = getSavedGuestBaseUrl();
    setBaseUrl(savedUrl);
    setConfirmRotate(false);
    setRevealToken(false);
    setCopied(false);
    void loadQr(table.id, savedUrl);
  }, [open, table, loadQr]);

  async function handleRotate() {
    if (!table || !isOwner) return;
    setRotating(true);
    setError(null);
    try {
      saveGuestBaseUrl(baseUrl);
      const res = await rotateTableQr(table.id, baseUrl);
      setDetails({
        tableId: res.table.id,
        label: res.table.label,
        floorName: res.floorName,
        capacity: res.table.capacity,
        status: res.table.status,
        isActive: res.table.isActive,
        qrToken: res.table.qrToken ?? '',
        deepLink: res.deepLink,
        qrSvg: res.qrSvg,
      });
      setConfirmRotate(false);
      setRevealToken(false);
      onRotated(`Rotated QR code for ${res.table.label}. Old printed QR cards are now invalid.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to rotate QR token.');
    } finally {
      setRotating(false);
    }
  }

  async function handleCopyLink() {
    if (!details) return;
    try {
      await navigator.clipboard.writeText(details.deepLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy automatically. Copy the URL from the link box.');
    }
  }

  async function handleDownloadSinglePdf() {
    if (!table) return;
    setDownloading(true);
    setError(null);
    try {
      saveGuestBaseUrl(baseUrl);
      const { blob, filename } = await fetchQrSheetPdf({
        tableIds: [table.id],
        layout: 'single',
        baseUrl,
      });
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to generate PDF card.');
    } finally {
      setDownloading(false);
    }
  }

  const qrImgSrc = details
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(details.qrSvg)}`
    : null;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!rotating && !downloading) onClose();
      }}
      title={table ? `QR Code · ${table.label}` : 'Table QR Code'}
      description="Each table has a 256-bit random token. Scanning opens /t/{token} in the guest app."
      maxWidthClass="max-w-lg"
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            loading={downloading}
            disabled={!details || rotating}
            onClick={() => void handleDownloadSinglePdf()}
          >
            <DownloadIcon className="h-3.5 w-3.5" />
            Download PDF card
          </Button>
          <Button variant="primary" size="sm" onClick={onClose} disabled={rotating}>
            Close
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

        {/* Guest app base URL */}
        <div>
          <label
            htmlFor="table-qr-base-url"
            className="mb-1 block text-[11px] font-medium text-neutral-500 dark:text-neutral-400"
          >
            Guest app URL
          </label>
          <div className="flex gap-2">
            <input
              id="table-qr-base-url"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://localhost:3000"
              className="h-9 flex-1 rounded-lg border border-neutral-300 bg-white px-2.5 text-xs text-neutral-950 focus:border-neutral-950 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-50 dark:focus:border-white"
            />
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              disabled={loading || !table}
              onClick={() => {
                if (!table) return;
                saveGuestBaseUrl(baseUrl);
                void loadQr(table.id, baseUrl);
              }}
            >
              Update QR
            </Button>
          </div>
        </div>

        {/* Preview */}
        {loading ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-neutral-200 bg-neutral-50 py-14 dark:border-neutral-800 dark:bg-neutral-950">
            <div className="mb-2.5 h-6 w-6 animate-spin rounded-full border-2 border-neutral-950 border-t-transparent dark:border-white dark:border-t-transparent" />
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Generating QR preview...
            </p>
          </div>
        ) : details && qrImgSrc ? (
          <div className="flex flex-col items-center rounded-xl border border-neutral-200 bg-neutral-50 p-5 text-center dark:border-neutral-800 dark:bg-neutral-950">
            <div className="rounded-xl border border-neutral-200 bg-white p-3 shadow-xs">
              <img
                src={qrImgSrc}
                alt={`QR code for table ${details.label}`}
                className="h-48 w-48"
              />
            </div>

            <div className="mt-3 flex items-center gap-2">
              <span className="text-base font-semibold text-neutral-950 dark:text-neutral-50">
                {details.label}
              </span>
              <Badge variant="outline">
                {details.floorName} · {details.capacity} seats
              </Badge>
            </div>

            {/* Deep link box */}
            <div className="mt-3 flex w-full items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-2.5 py-2 dark:border-neutral-800 dark:bg-neutral-900">
              <code className="min-w-0 flex-1 truncate text-left text-[11px] text-neutral-700 dark:text-neutral-300">
                {details.deepLink}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                title="Copy deep link"
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                {copied ? (
                  <>
                    <CheckCircleIcon className="h-3 w-3" />
                    Copied
                  </>
                ) : (
                  <>
                    <CopyIcon className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
              <a
                href={details.deepLink}
                target="_blank"
                rel="noreferrer"
                title="Open guest deep link"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <ExternalLinkIcon className="h-3.5 w-3.5" />
              </a>
            </div>

            {/* Token row */}
            <div className="mt-2.5 flex w-full items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
              <span className="truncate font-mono">
                Token: {revealToken ? details.qrToken : maskQrToken(details.qrToken)}
              </span>
              <button
                type="button"
                onClick={() => setRevealToken((prev) => !prev)}
                className="shrink-0 font-medium text-neutral-900 hover:underline dark:text-neutral-100"
              >
                {revealToken ? 'Hide' : 'Reveal'}
              </button>
            </div>
          </div>
        ) : null}

        {/* Rotate QR (Owner only) */}
        {isOwner && details ? (
          <div className="rounded-xl border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-neutral-900">
            {!confirmRotate ? (
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">
                    Rotate QR token
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Immediately invalidates the current QR code and issues a new 256-bit token.
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setConfirmRotate(true)}>
                  <RefreshIcon className="h-3.5 w-3.5" />
                  Rotate
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-medium text-neutral-950 dark:text-neutral-50">
                  Any printed QR card currently on <strong>{details.label}</strong> will stop
                  working immediately. You will need to print the new card.
                </p>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={rotating}
                    onClick={() => setConfirmRotate(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={rotating}
                    onClick={() => void handleRotate()}
                  >
                    Confirm rotate
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
