'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  clearGuestSession,
  getOrCreateDeviceId,
  getPublicApiBaseUrl,
  getStoredGuestSession,
  resolveGuestAssetUrl,
  type StoredGuestSession,
} from '../../lib/session';

interface PublicMenuCategory {
  id: string;
  name: string;
  items: Array<{
    id: string;
    name: string;
    description: string | null;
    price: number;
    isVeg: boolean;
    isAvailable: boolean;
    imageUrl: string | null;
  }>;
}

export default function GuestMenuPage() {
  const [sessionData, setSessionData] = useState<StoredGuestSession | null>(null);
  const [categories, setCategories] = useState<PublicMenuCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function verifyAndLoad() {
      const stored = getStoredGuestSession();
      if (!stored) {
        if (active) {
          setError('No active table session found. Please scan the QR code on your table.');
          setLoading(false);
        }
        return;
      }

      try {
        const deviceId = getOrCreateDeviceId();
        const res = await fetch(`${getPublicApiBaseUrl()}/sessions/me`, {
          headers: {
            Authorization: `Bearer ${stored.sessionToken}`,
            'X-Device-Id': deviceId,
          },
          credentials: 'include',
          cache: 'no-store',
        });

        if (!res.ok) {
          clearGuestSession();
          if (active) {
            setError('Your table session expired or the QR was rotated. Please scan again.');
            setLoading(false);
          }
          return;
        }

        const verified = (await res.json()) as {
          session: StoredGuestSession['session'];
          table: StoredGuestSession['table'];
          restaurant: StoredGuestSession['restaurant'];
        };

        if (!active) return;
        setSessionData({ ...stored, ...verified });

        const menuRes = await fetch(
          `${getPublicApiBaseUrl()}/menu?restaurantSlug=${encodeURIComponent(verified.restaurant.slug)}`,
          { cache: 'no-store' },
        );
        if (menuRes.ok) {
          const menuJson = (await menuRes.json()) as { categories: PublicMenuCategory[] };
          if (active) setCategories(menuJson.categories);
        }
      } catch {
        if (active) {
          setError('Unable to verify your table session right now. Please refresh.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void verifyAndLoad();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-[430px] flex-col items-center justify-center bg-cream p-6 text-center">
        <div className="mb-3 h-8 w-8 animate-spin rounded-full border-3 border-brand border-t-transparent" />
        <p className="text-sm font-medium text-ink-muted">Opening your table menu...</p>
      </main>
    );
  }

  if (error || !sessionData) {
    return (
      <main className="mx-auto flex min-h-screen max-w-[430px] flex-col items-center justify-center bg-cream p-6 text-center">
        <div className="w-full rounded-[28px] border border-line bg-surface p-8 shadow-sm">
          <h1 className="font-display text-2xl font-bold text-ink">Scan your table QR</h1>
          <p className="mt-2 text-base text-ink-muted">{error}</p>
          <Link
            href="/"
            className="mt-6 inline-flex h-12 items-center justify-center rounded-[16px] bg-brand px-6 text-sm font-bold text-white hover:bg-brand-dark"
          >
            Back to home
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-cream sm:py-6">
      <main className="mx-auto min-h-screen max-w-[430px] bg-cream sm:min-h-[820px] sm:overflow-hidden sm:rounded-[32px] sm:border sm:border-line sm:shadow-xl">
        {/* Sticky table header */}
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-cream/95 px-5 py-3.5 backdrop-blur">
          <div>
            <p className="text-[11px] font-bold tracking-[0.08em] text-brand uppercase">
              {sessionData.restaurant.name}
            </p>
            <h1 className="font-display text-xl font-bold text-ink">Menu</h1>
          </div>

          <div className="rounded-full bg-brand-soft px-3.5 py-1.5 text-right">
            <p className="tabular-nums text-xs font-extrabold text-brand">
              {sessionData.table.label}
              {sessionData.session.guestCount ? ` · ${sessionData.session.guestCount} guests` : ''}
            </p>
            <p className="text-[10px] font-medium text-brand-muted">
              {sessionData.table.floorName} · Active
            </p>
          </div>
        </header>

        <div className="space-y-5 p-5">
          <div className="rounded-[18px] border border-brand/20 bg-brand-soft px-4 py-3 text-sm text-brand-muted">
            <strong className="text-brand">Session connected for {sessionData.table.label}.</strong>{' '}
            Full menu browsing, item customisation, and floating cart arrive on Day 12.
          </div>

          {categories.map((cat) => (
            <section key={cat.id} className="space-y-2.5">
              <h2 className="font-display text-lg font-bold text-ink">{cat.name}</h2>
              <div className="space-y-2">
                {cat.items.map((item) => {
                  const imgUrl = resolveGuestAssetUrl(item.imageUrl);
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center gap-3 rounded-[18px] border border-line bg-surface p-3 ${
                        item.isAvailable ? '' : 'opacity-55'
                      }`}
                    >
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-[12px] bg-accent-soft">
                        {imgUrl ? (
                          <img
                            src={imgUrl}
                            alt={item.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center font-display text-lg font-bold text-brand">
                            {item.name.slice(0, 1)}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              item.isVeg ? 'bg-brand' : 'bg-ink'
                            }`}
                          />
                          <p className="truncate text-sm font-bold text-ink">{item.name}</p>
                        </div>
                        {item.description ? (
                          <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">
                            {item.description}
                          </p>
                        ) : null}
                        <p className="tabular-nums mt-1 text-sm font-extrabold text-ink">
                          ₹{item.price}
                          {!item.isAvailable ? (
                            <span className="ml-2 text-xs font-medium text-ink-muted">
                              Sold out
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
