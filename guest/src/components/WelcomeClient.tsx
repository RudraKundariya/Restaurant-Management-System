'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  getOrCreateDeviceId,
  getPublicApiBaseUrl,
  parseApiError,
  resolveGuestAssetUrl,
  saveGuestSession,
  type GuestRestaurantInfo,
  type GuestTableInfo,
  type ScanSessionResponse,
} from '../lib/session';

export interface PreviewMenuItem {
  id: string;
  name: string;
  price: number;
  isVeg: boolean;
  imageUrl: string | null;
}

interface WelcomeClientProps {
  qrToken: string;
  table: GuestTableInfo;
  restaurant: GuestRestaurantInfo;
  favourites: PreviewMenuItem[];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function WelcomeClient({ qrToken, table, restaurant, favourites }: WelcomeClientProps) {
  const router = useRouter();
  const [selectedGuests, setSelectedGuests] = useState<number | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changeTableOpen, setChangeTableOpen] = useState(false);

  const initials = getInitials(restaurant.name);

  const isTableBlocked =
    !table.hasActiveSession &&
    (table.status === 'NEEDS_CLEANING' ||
      table.status === 'CLEANING_IN_PROGRESS' ||
      table.status === 'OUT_OF_SERVICE');

  async function handleContinue() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const deviceId = getOrCreateDeviceId();
      const response = await fetch(`${getPublicApiBaseUrl()}/sessions/scan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': deviceId,
        },
        credentials: 'include',
        body: JSON.stringify({
          qrToken,
          deviceId,
          ...(selectedGuests !== null ? { guestCount: selectedGuests } : {}),
        }),
      });

      if (!response.ok) {
        setError(await parseApiError(response));
        setSubmitting(false);
        return;
      }

      const data = (await response.json()) as ScanSessionResponse;
      saveGuestSession(data);
      router.push('/menu');
    } catch {
      setError('Unable to reach the restaurant server. Check your connection and try again.');
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-cream sm:flex sm:items-center sm:justify-center sm:py-8">
      <main className="relative mx-auto flex min-h-screen w-full max-w-[430px] flex-col bg-cream sm:min-h-[820px] sm:overflow-hidden sm:rounded-[32px] sm:border sm:border-line sm:shadow-xl">
        {/* Hero Header */}
        <div className="relative h-56 w-full overflow-hidden bg-brand">
          {/* Layered warm restaurant ambience gradient */}
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 80% 18%, rgba(242,163,58,0.45) 0%, rgba(15,95,88,0) 55%), radial-gradient(circle at 18% 85%, rgba(11,74,68,0.95) 0%, rgba(15,95,88,0.75) 65%), linear-gradient(155deg, #0b4a44 0%, #0f5f58 55%, #1c1917 100%)',
            }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 opacity-15"
            style={{
              backgroundImage:
                'radial-gradient(circle at 2px 2px, rgba(255,251,245,0.65) 1px, transparent 0)',
              backgroundSize: '20px 20px',
            }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-ink/50"
          />

          {/* Top language indicator (Hindi/Gujarati arrive after Day 50) */}
          <div className="absolute top-4 right-4 flex items-center gap-1 rounded-full bg-cream/95 p-1 text-xs font-bold shadow-sm">
            <span className="rounded-full bg-brand px-3 py-1 text-white">EN</span>
            <span title="Coming soon" className="cursor-default px-2.5 py-1 text-ink-muted/60">
              हिंदी
            </span>
            <span title="Coming soon" className="cursor-default px-2.5 py-1 text-ink-muted/60">
              ગુજ
            </span>
          </div>

          <div className="absolute bottom-9 left-5 right-5">
            <p className="text-[11px] font-bold tracking-[0.14em] text-cream/80 uppercase">
              Dine-in ordering
            </p>
          </div>
        </div>

        {/* Floating Restaurant Monogram */}
        <div className="relative z-10 -mt-9 ml-5 flex h-[72px] w-[72px] items-center justify-center rounded-[22px] border-4 border-cream bg-accent font-display text-2xl font-bold text-ink shadow-md">
          {initials}
        </div>

        {/* Content */}
        <div className="flex flex-1 flex-col gap-4 px-5 pt-4 pb-6">
          <div className="space-y-1">
            <h1 className="font-display text-[28px] leading-[1.15] font-bold tracking-tight text-ink">
              Welcome to {restaurant.name}
            </h1>
            <p className="text-[15px] text-ink-muted">
              Order from your phone. We bring it straight to your table.
            </p>
          </div>

          {/* Your Table Card */}
          <div className="flex items-center justify-between gap-3 rounded-[20px] bg-brand-soft px-4.5 py-3.5">
            <div className="flex flex-col">
              <span className="text-[11px] font-bold tracking-[0.08em] text-brand uppercase">
                Your table
              </span>
              <span className="text-[36px] leading-tight font-extrabold tracking-tight text-brand">
                {table.label}
              </span>
              <span className="text-[13px] font-medium text-brand-muted">
                {table.floorName} · {table.capacity} {table.capacity === 1 ? 'seat' : 'seats'}
                {table.hasActiveSession ? ' · Session active' : ''}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setChangeTableOpen(true)}
              className="px-2 py-3 text-sm font-bold text-brand underline underline-offset-4 hover:text-brand-dark"
            >
              Change table
            </button>
          </div>

          {/* Tonight's favourites strip */}
          {favourites.length > 0 ? (
            <div className="space-y-2">
              <span className="text-sm font-bold text-ink">Tonight&apos;s favourites</span>
              <div className="grid grid-cols-4 gap-2">
                {favourites.slice(0, 4).map((dish) => {
                  const imgUrl = resolveGuestAssetUrl(dish.imageUrl);
                  return (
                    <div key={dish.id} className="flex flex-col gap-1">
                      <div className="relative h-16 overflow-hidden rounded-[14px] border border-line bg-surface">
                        {imgUrl ? (
                          <img
                            src={imgUrl}
                            alt={dish.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center bg-accent-soft px-1 text-center">
                            <span
                              className={`mb-1 h-2 w-2 rounded-full ${
                                dish.isVeg ? 'bg-brand' : 'bg-ink'
                              }`}
                            />
                            <span className="line-clamp-2 text-[10px] leading-tight font-semibold text-ink">
                              {dish.name}
                            </span>
                          </div>
                        )}
                      </div>
                      <span className="truncate text-[10px] font-medium text-ink-muted">
                        {dish.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Guest count selector */}
          <div className="space-y-2">
            <span className="text-sm font-bold text-ink">
              How many guests? <span className="font-normal text-ink-muted">(optional)</span>
            </span>

            <div className="flex gap-2">
              {[1, 2, 3, 4].map((num) => {
                const active = selectedGuests === num && !customOpen;
                return (
                  <button
                    key={num}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setCustomOpen(false);
                      setSelectedGuests((prev) => (prev === num ? null : num));
                    }}
                    className={`tabular-nums h-12 flex-1 rounded-[14px] border text-base font-bold transition-colors ${
                      active
                        ? 'border-accent bg-accent text-ink shadow-xs'
                        : 'border-line bg-surface text-ink hover:border-brand/40'
                    }`}
                  >
                    {num}
                  </button>
                );
              })}

              <button
                type="button"
                aria-pressed={customOpen || (selectedGuests !== null && selectedGuests >= 5)}
                onClick={() => {
                  setCustomOpen(true);
                  setSelectedGuests((prev) => (prev && prev >= 5 ? prev : 5));
                }}
                className={`tabular-nums h-12 flex-1 rounded-[14px] border text-base font-bold transition-colors ${
                  customOpen || (selectedGuests !== null && selectedGuests >= 5)
                    ? 'border-accent bg-accent text-ink shadow-xs'
                    : 'border-line bg-surface text-ink hover:border-brand/40'
                }`}
              >
                {selectedGuests !== null && selectedGuests >= 5 ? selectedGuests : '5+'}
              </button>
            </div>

            {customOpen ? (
              <div className="flex items-center justify-between rounded-[14px] border border-line bg-surface px-4 py-2">
                <span className="text-sm font-medium text-ink-muted">Exact party size</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label="Decrease guests"
                    onClick={() => setSelectedGuests((prev) => Math.max(1, (prev ?? 5) - 1))}
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-cream text-lg font-bold text-ink"
                  >
                    −
                  </button>
                  <span className="tabular-nums w-6 text-center text-base font-extrabold text-ink">
                    {selectedGuests ?? 5}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase guests"
                    onClick={() => setSelectedGuests((prev) => Math.min(50, (prev ?? 5) + 1))}
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-cream text-lg font-bold text-ink"
                  >
                    +
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {isTableBlocked ? (
            <div
              role="alert"
              className="rounded-[16px] border border-accent bg-accent-soft px-4 py-3 text-sm font-medium text-ink"
            >
              This table is currently being prepared. Please ask a waiter before ordering.
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-[16px] border border-ink bg-surface px-4 py-3 text-sm font-medium text-ink"
            >
              {error}
            </div>
          ) : null}

          {/* Continue CTA */}
          <div className="mt-auto pt-2">
            <button
              type="button"
              disabled={submitting || isTableBlocked}
              onClick={() => void handleContinue()}
              className="flex h-14 w-full items-center justify-center gap-2.5 rounded-[18px] bg-brand text-[17px] font-bold text-white shadow-sm transition-colors hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-55"
            >
              {submitting ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  <span>Opening table...</span>
                </>
              ) : (
                <>
                  <span>{table.hasActiveSession ? 'Join table & continue' : 'Continue'}</span>
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </>
              )}
            </button>

            <p className="mt-2.5 text-center text-xs text-ink-muted">
              No app download or sign-up required
            </p>
          </div>
        </div>

        {/* Change table sheet */}
        {changeTableOpen ? (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-0 sm:items-center sm:p-4"
            onClick={() => setChangeTableOpen(false)}
          >
            <div
              className="w-full max-w-[430px] rounded-t-[28px] bg-surface p-6 shadow-2xl sm:rounded-[28px]"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="font-display text-xl font-bold text-ink">Wrong table?</h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                This code belongs to <strong>Table {table.label}</strong> ({table.floorName}). To
                switch tables, close this page and scan the QR code printed on the table where
                you&apos;re seated, or ask a waiter to move you.
              </p>
              <button
                type="button"
                onClick={() => setChangeTableOpen(false)}
                className="mt-5 h-12 w-full rounded-[16px] bg-brand text-sm font-bold text-white hover:bg-brand-dark"
              >
                Got it
              </button>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
