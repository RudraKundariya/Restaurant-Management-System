'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getStoredGuestSession, type StoredGuestSession } from '../lib/session';

export default function HomePage() {
  const [savedSession, setSavedSession] = useState<StoredGuestSession | null>(null);

  useEffect(() => {
    setSavedSession(getStoredGuestSession());
  }, []);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center bg-cream p-6 text-center">
      <div className="w-full rounded-[28px] border border-line bg-surface p-8 shadow-sm">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-[20px] bg-accent font-display text-2xl font-bold text-ink shadow-xs">
          S
        </div>
        <p className="text-xs font-bold tracking-[0.14em] text-brand uppercase">
          Smart Restaurant Management System
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold text-ink">Guest Ordering PWA</h1>
        <p className="mt-3 text-base text-ink-muted">
          Scan the QR code on your table (
          <code className="rounded-md bg-brand-soft px-1.5 py-0.5 text-sm font-semibold text-brand">
            /t/&#123;token&#125;
          </code>
          ) to browse the menu and order from your phone.
        </p>

        {savedSession ? (
          <div className="mt-6 rounded-[20px] bg-brand-soft p-4">
            <p className="text-xs font-semibold text-brand-muted">Active session found</p>
            <p className="mt-0.5 font-display text-lg font-bold text-brand">
              {savedSession.restaurant.name} · {savedSession.table.label}
            </p>
            <Link
              href="/menu"
              className="mt-3 flex h-11 w-full items-center justify-center rounded-[14px] bg-brand text-sm font-bold text-white hover:bg-brand-dark"
            >
              Resume Table {savedSession.table.label}
            </Link>
          </div>
        ) : null}
      </div>
    </main>
  );
}
