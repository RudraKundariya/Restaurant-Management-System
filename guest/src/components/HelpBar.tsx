'use client';

import type { GuestAlert } from '../lib/alerts';

interface HelpBarProps {
  activeAlerts: GuestAlert[];
  busyAction: 'waiter' | 'bill' | null;
  onCallWaiter: () => void;
  onRequestBill: () => void;
  variant?: 'pinned' | 'inline';
}

export function HelpBar({
  activeAlerts,
  busyAction,
  onCallWaiter,
  onRequestBill,
  variant = 'pinned',
}: HelpBarProps) {
  const waiterAlert = activeAlerts.find(
    (a) => a.type === 'CALL_WAITER' && (a.status === 'OPEN' || a.status === 'ACKNOWLEDGED'),
  );
  const billAlert = activeAlerts.find(
    (a) => a.type === 'REQUEST_BILL' && (a.status === 'OPEN' || a.status === 'ACKNOWLEDGED'),
  );

  const waiterLabel =
    busyAction === 'waiter'
      ? 'Calling…'
      : waiterAlert?.status === 'ACKNOWLEDGED'
        ? 'Waiter coming'
        : waiterAlert
          ? 'Waiter notified'
          : 'Call waiter';

  const billLabel =
    busyAction === 'bill'
      ? 'Requesting…'
      : billAlert?.status === 'ACKNOWLEDGED'
        ? 'Bill on the way'
        : billAlert
          ? 'Bill requested'
          : 'Request bill';

  const inner = (
    <div className="flex w-full max-w-[398px] gap-2.5">
      <button
        type="button"
        disabled={busyAction !== null}
        onClick={onCallWaiter}
        aria-pressed={Boolean(waiterAlert)}
        className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-[14px] border-[1.5px] px-3 text-[13px] font-bold transition-colors disabled:opacity-60 ${
          waiterAlert
            ? 'border-accent bg-accent-soft text-[#8A4B0F]'
            : 'border-line bg-surface text-ink hover:border-brand/40'
        }`}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
        </svg>
        <span className="truncate">{waiterLabel}</span>
      </button>

      <button
        type="button"
        disabled={busyAction !== null}
        onClick={onRequestBill}
        aria-pressed={Boolean(billAlert)}
        className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-[14px] px-3 text-[13px] font-bold transition-colors disabled:opacity-60 ${
          billAlert
            ? 'border-[1.5px] border-brand bg-brand-soft text-brand'
            : 'bg-brand text-white hover:bg-brand-dark'
        }`}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z" />
          <path d="M9 8h6M9 12h6" />
        </svg>
        <span className="truncate">{billLabel}</span>
      </button>
    </div>
  );

  if (variant === 'inline') {
    return <div className="flex justify-center">{inner}</div>;
  }

  return (
    <nav
      aria-label="Guest help bar"
      className="fixed inset-x-0 bottom-0 z-30 flex justify-center border-t border-line bg-cream/95 px-4 pt-2 pb-2.5 backdrop-blur"
    >
      {inner}
    </nav>
  );
}
