import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  RefreshIcon,
  VolumeIcon,
  VolumeOffIcon,
} from '../components/ui/Icons';
import { Toggle } from '../components/ui/Toggle';
import { ApiError, getStoredAccessToken } from '../lib/api';
import { playKitchenChime, unlockKitchenChime } from '../lib/chime';
import {
  advanceKitchenOrder,
  getKitchenMenuItems,
  getKitchenTickets,
  setKitchenItemAvailability,
} from '../lib/kitchenApi';
import { createStaffSocket } from '../lib/realtime';
import type { StaffUser } from '../types/auth';
import type { KitchenQuickMenuItem, KitchenStats, KitchenTicket } from '../types/kitchen';

interface KitchenPageProps {
  user: StaffUser;
  searchQuery: string;
}

type RealtimeState = 'connecting' | 'live' | 'reconnecting';

const SOUND_PREF_KEY = 'srms_kds_sound';

function readSoundPref(): boolean {
  try {
    const val = localStorage.getItem(SOUND_PREF_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

function formatElapsed(placedAtIso: string, nowMs: number): { label: string; elapsedMin: number } {
  const placedMs = new Date(placedAtIso).getTime();
  const totalSec = Math.max(0, Math.floor((nowMs - placedMs) / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    label: hours > 0 ? `${hours}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`,
    elapsedMin: totalSec / 60,
  };
}

function columnForTicket(ticket: KitchenTicket): 'new' | 'preparing' | 'ready' | null {
  if (ticket.status === 'PLACED' || ticket.status === 'CONFIRMED') return 'new';
  if (ticket.status === 'IN_PROGRESS') return 'preparing';
  if (ticket.status === 'READY') return 'ready';
  return null;
}

export function KitchenPage({ user, searchQuery }: KitchenPageProps) {
  const canPrep = user.role === 'KITCHEN' || user.role === 'MANAGER' || user.role === 'OWNER';
  const canServe = user.role === 'WAITER' || user.role === 'MANAGER' || user.role === 'OWNER';

  const [tickets, setTickets] = useState<KitchenTicket[]>([]);
  const [stats, setStats] = useState<KitchenStats>({
    activeCount: 0,
    lateCount: 0,
    avgPrepMinutes: null,
    completedTodayCount: 0,
    lateThresholdMin: 15,
  });
  const [menuItems, setMenuItems] = useState<KitchenQuickMenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [realtimeState, setRealtimeState] = useState<RealtimeState>('connecting');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busyOrderIds, setBusyOrderIds] = useState<string[]>([]);
  const [togglingMenuIds, setTogglingMenuIds] = useState<string[]>([]);
  const [freshTicketIds, setFreshTicketIds] = useState<Set<string>>(new Set());
  const [soundEnabled, setSoundEnabled] = useState<boolean>(readSoundPref);
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    try {
      localStorage.setItem(SOUND_PREF_KEY, String(soundEnabled));
    } catch {
      // ignore storage errors
    }
  }, [soundEnabled]);

  // 1-second live elapsed timer
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadSnapshot = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    setError(null);
    try {
      const data = await getKitchenTickets();
      setTickets(data.tickets);
      setStats(data.stats);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to load kitchen tickets. Check backend connection.',
      );
    } finally {
      if (isInitial) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot(true);
    getKitchenMenuItems(user.restaurantId)
      .then((items) => setMenuItems(items))
      .catch(() => undefined);
  }, [loadSnapshot, user.restaurantId]);

  // Live Socket.IO subscription to restaurant room (with snapshot resync on reconnect)
  useEffect(() => {
    const token = getStoredAccessToken();
    if (!token) return;

    const socket = createStaffSocket(token);
    let active = true;

    socket.on('connect', () => {
      if (!active) return;
      setRealtimeState('live');
      void loadSnapshot(false);
    });

    socket.on('disconnect', () => {
      if (!active) return;
      setRealtimeState('reconnecting');
    });

    socket.on('connect_error', () => {
      if (!active) return;
      setRealtimeState('reconnecting');
    });

    socket.on('order.placed', (order: KitchenTicket) => {
      if (!active || !order) return;
      setTickets((prev) => {
        if (prev.some((t) => t.id === order.id)) return prev;
        return [...prev, order];
      });
      setFreshTicketIds((prev) => new Set(prev).add(order.id));
      window.setTimeout(() => {
        setFreshTicketIds((prev) => {
          const next = new Set(prev);
          next.delete(order.id);
          return next;
        });
      }, 3500);
      if (soundEnabledRef.current) {
        playKitchenChime();
      }
      void loadSnapshot(false);
    });

    socket.on('order.updated', (order: KitchenTicket) => {
      if (!active || !order) return;
      setTickets((prev) => {
        if (order.status === 'SERVED' || order.status === 'CANCELLED') {
          return prev.filter((t) => t.id !== order.id);
        }
        const exists = prev.some((t) => t.id === order.id);
        return exists ? prev.map((t) => (t.id === order.id ? order : t)) : [...prev, order];
      });
      void loadSnapshot(false);
    });

    socket.on('item.status', (payload: { order?: KitchenTicket }) => {
      if (!active || !payload?.order) return;
      const updated = payload.order;
      setTickets((prev) => {
        if (updated.status === 'SERVED' || updated.status === 'CANCELLED') {
          return prev.filter((t) => t.id !== updated.id);
        }
        return prev.map((t) => (t.id === updated.id ? updated : t));
      });
    });

    socket.on(
      'menu.availability',
      (payload: { itemId?: string; isAvailable?: boolean; isActive?: boolean }) => {
        if (!active || !payload?.itemId) return;
        if (payload.isActive === false) {
          setMenuItems((prev) => prev.filter((m) => m.id !== payload.itemId));
          return;
        }
        if (typeof payload.isAvailable === 'boolean') {
          setMenuItems((prev) =>
            prev.map((m) =>
              m.id === payload.itemId ? { ...m, isAvailable: payload.isAvailable! } : m,
            ),
          );
        }
      },
    );

    return () => {
      active = false;
      socket.disconnect();
    };
  }, [loadSnapshot]);

  async function handleAdvance(ticket: KitchenTicket, target: 'PREPARING' | 'READY' | 'SERVED') {
    if (busyOrderIds.includes(ticket.id)) return;
    setBusyOrderIds((prev) => [...prev, ticket.id]);
    setError(null);
    try {
      const { order } = await advanceKitchenOrder(ticket.id, target);
      setTickets((prev) => {
        if (order.status === 'SERVED' || order.status === 'CANCELLED') {
          return prev.filter((t) => t.id !== order.id);
        }
        return prev.map((t) => (t.id === order.id ? order : t));
      });
      void loadSnapshot(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update ticket status.');
    } finally {
      setBusyOrderIds((prev) => prev.filter((id) => id !== ticket.id));
    }
  }

  async function handleToggleAvailability(item: KitchenQuickMenuItem, next: boolean) {
    if (togglingMenuIds.includes(item.id)) return;
    setTogglingMenuIds((prev) => [...prev, item.id]);
    setMenuItems((prev) => prev.map((m) => (m.id === item.id ? { ...m, isAvailable: next } : m)));
    try {
      await setKitchenItemAvailability(item.id, next);
    } catch (err) {
      setMenuItems((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, isAvailable: !next } : m)),
      );
      setError(err instanceof ApiError ? err.message : 'Unable to update item availability.');
    } finally {
      setTogglingMenuIds((prev) => prev.filter((id) => id !== item.id));
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredTickets = useMemo(() => {
    if (!normalizedQuery) return tickets;
    return tickets.filter((t) => {
      const hay = [
        t.tableLabel ?? '',
        `#${t.orderNo}`,
        t.notes ?? '',
        ...t.items.map((i) => i.name),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [tickets, normalizedQuery]);

  const columns = useMemo(() => {
    const newCol: KitchenTicket[] = [];
    const prepCol: KitchenTicket[] = [];
    const readyCol: KitchenTicket[] = [];

    for (const t of filteredTickets) {
      const col = columnForTicket(t);
      if (col === 'new') newCol.push(t);
      else if (col === 'preparing') prepCol.push(t);
      else if (col === 'ready') readyCol.push(t);
    }

    return { newCol, prepCol, readyCol };
  }, [filteredTickets]);

  const liveLateCount = useMemo(
    () =>
      tickets.filter(
        (t) => (nowMs - new Date(t.placedAt).getTime()) / 60_000 >= stats.lateThresholdMin,
      ).length,
    [tickets, nowMs, stats.lateThresholdMin],
  );

  // Show sold-out items first in the quick availability bar (plus a compact cap)
  const quickMenuItems = useMemo(() => {
    return [...menuItems].sort((a, b) => Number(a.isAvailable) - Number(b.isAvailable));
  }, [menuItems]);

  function renderTicketCard(ticket: KitchenTicket, column: 'new' | 'preparing' | 'ready') {
    const { label: elapsedLabel, elapsedMin } = formatElapsed(ticket.placedAt, nowMs);
    const isLate = elapsedMin >= stats.lateThresholdMin;
    const isBusy = busyOrderIds.includes(ticket.id);
    const isFresh = freshTicketIds.has(ticket.id);
    const activeItems = ticket.items.filter((i) => i.status !== 'CANCELLED');

    return (
      <article
        key={ticket.id}
        className={`overflow-hidden rounded-2xl border bg-neutral-900 transition-all ${
          isFresh
            ? 'border-white ring-2 ring-white/80'
            : isLate
              ? 'border-white'
              : 'border-neutral-800'
        }`}
      >
        {/* Ticket header (inverted white when LATE — exact match to Monochrome UI PDF page 4) */}
        <div
          className={`flex items-start justify-between gap-3 border-b px-4 py-3 ${
            isLate
              ? 'border-white bg-white text-neutral-950'
              : 'border-neutral-800 bg-neutral-900 text-white'
          }`}
        >
          <div>
            <p className="text-xl leading-none font-bold tracking-tight">
              {ticket.tableLabel ?? 'Table'}
            </p>
            <p className={`mt-1 text-xs ${isLate ? 'text-neutral-600' : 'text-neutral-400'}`}>
              #{ticket.orderNo} · Dine-in
            </p>
          </div>
          <div className="text-right">
            <p className="tabular-nums text-xl leading-none font-bold">{elapsedLabel}</p>
            <p
              className={`mt-1 text-[10px] font-bold tracking-wider uppercase ${
                isLate ? 'text-neutral-950' : 'text-neutral-400'
              }`}
            >
              {isLate ? 'LATE' : 'elapsed'}
            </p>
          </div>
        </div>

        {/* Items */}
        <div className="space-y-3 p-4">
          <ul className="space-y-2.5">
            {activeItems.map((item) => (
              <li key={item.id} className="flex items-start gap-2.5">
                <span className="tabular-nums mt-0.5 text-sm font-bold text-white">
                  {item.quantity}×
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-snug font-semibold text-white">
                    {item.name}
                    {item.variantName ? (
                      <span className="font-normal text-neutral-300"> ({item.variantName})</span>
                    ) : null}
                  </p>
                  {item.modifiers.length > 0 ? (
                    <p className="text-xs text-neutral-400">
                      {item.modifiers.map((m) => m.name).join(' · ')}
                    </p>
                  ) : null}
                  {item.instructions ? (
                    <p className="mt-0.5 text-xs font-medium text-neutral-200 underline decoration-neutral-600 underline-offset-2">
                      {item.instructions}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          {ticket.notes ? (
            <div className="rounded-xl border border-dashed border-neutral-700 bg-neutral-950 px-3 py-2 text-xs text-neutral-200">
              Order note: {ticket.notes}
            </div>
          ) : null}

          {/* One-tap action button */}
          <div className="pt-1">
            {column === 'new' ? (
              canPrep ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleAdvance(ticket, 'PREPARING')}
                  className="h-11 w-full rounded-xl bg-white text-sm font-bold text-neutral-950 transition-colors hover:bg-neutral-200 disabled:opacity-50"
                >
                  {isBusy ? 'Starting…' : 'Start'}
                </button>
              ) : (
                <div className="flex h-10 items-center justify-center rounded-xl border border-neutral-800 text-xs font-semibold text-neutral-400">
                  Queued for kitchen
                </div>
              )
            ) : column === 'preparing' ? (
              canPrep ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleAdvance(ticket, 'READY')}
                  className="h-11 w-full rounded-xl bg-white text-sm font-bold text-neutral-950 transition-colors hover:bg-neutral-200 disabled:opacity-50"
                >
                  {isBusy ? 'Updating…' : 'Mark ready'}
                </button>
              ) : (
                <div className="flex h-10 items-center justify-center rounded-xl border border-neutral-800 text-xs font-semibold text-neutral-400">
                  Preparing
                </div>
              )
            ) : canServe ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleAdvance(ticket, 'SERVED')}
                className="h-11 w-full rounded-xl border border-neutral-600 bg-neutral-950 text-sm font-bold text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
              >
                {isBusy ? 'Completing…' : 'Served'}
              </button>
            ) : (
              <div className="flex h-10 items-center justify-center rounded-xl border border-neutral-800 text-xs font-semibold text-neutral-300">
                Ready for pickup
              </div>
            )}
          </div>
        </div>
      </article>
    );
  }

  return (
    /* Always high-contrast dark surface per SRMS-09 s1/s8 & Monochrome UI spec */
    <div className="dark space-y-5 rounded-2xl border border-neutral-800 bg-neutral-950 p-4 text-white lg:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-white">Kitchen display</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-700 bg-neutral-900 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-200">
              <span
                className={`h-2 w-2 rounded-full ${
                  realtimeState === 'live' ? 'bg-white' : 'animate-pulse bg-neutral-500'
                }`}
              />
              {realtimeState === 'live' ? 'Live' : 'Reconnecting'}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-neutral-400">
            Tickets update live in real time · High-contrast dark mode
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) {
                void unlockKitchenChime().then(() => playKitchenChime());
              }
            }}
            className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors ${
              soundEnabled
                ? 'border-white bg-white text-neutral-950 hover:bg-neutral-200'
                : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
            }`}
          >
            {soundEnabled ? <VolumeIcon /> : <VolumeOffIcon />}
            <span>{soundEnabled ? 'Sound on' : 'Sound off'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadSnapshot(false)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-900 px-3 text-xs font-semibold text-neutral-200 hover:bg-neutral-800"
          >
            <RefreshIcon />
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-white bg-neutral-900 px-4 py-2.5 text-sm text-white"
        >
          {error}
        </div>
      ) : null}

      {/* KPI Strip */}
      <section aria-label="Kitchen metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-3.5">
          <p className="text-xs font-medium text-neutral-400">Active tickets</p>
          <p className="tabular-nums mt-1 text-3xl font-bold text-white">{tickets.length}</p>
        </div>
        <div className="rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-3.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-neutral-400">
            <ClockIcon className="h-3.5 w-3.5" />
            Avg prep time
          </p>
          <p className="tabular-nums mt-1 text-3xl font-bold text-white">
            {stats.avgPrepMinutes !== null ? `${stats.avgPrepMinutes} min` : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-500">Target {stats.lateThresholdMin} min</p>
        </div>
        <div className="rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-3.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-neutral-400">
            <AlertTriangleIcon className="h-3.5 w-3.5" />
            Late
          </p>
          <p className="tabular-nums mt-1 text-3xl font-bold text-white">{liveLateCount}</p>
          <p className="mt-0.5 text-[11px] text-neutral-500">Over {stats.lateThresholdMin} min</p>
        </div>
        <div className="rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-3.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-neutral-400">
            <CheckCircleIcon className="h-3.5 w-3.5" />
            Completed today
          </p>
          <p className="tabular-nums mt-1 text-3xl font-bold text-white">
            {stats.completedTodayCount}
          </p>
        </div>
      </section>

      {/* 3-Column Ticket Board */}
      {loading ? (
        <div className="rounded-xl border border-neutral-800 bg-neutral-900 py-14 text-center text-sm text-neutral-400">
          Loading kitchen tickets…
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {/* NEW */}
          <section className="space-y-3 rounded-2xl border border-neutral-800/90 bg-neutral-900/40 p-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold tracking-wider text-neutral-300 uppercase">New</h2>
              <span className="tabular-nums rounded-md bg-neutral-800 px-2 py-0.5 text-xs font-bold text-white">
                {columns.newCol.length}
              </span>
            </div>
            {columns.newCol.length === 0 ? (
              <p className="rounded-xl border border-dashed border-neutral-800 py-10 text-center text-xs text-neutral-500">
                No new tickets
              </p>
            ) : (
              columns.newCol.map((t) => renderTicketCard(t, 'new'))
            )}
          </section>

          {/* PREPARING */}
          <section className="space-y-3 rounded-2xl border border-neutral-800/90 bg-neutral-900/40 p-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold tracking-wider text-neutral-300 uppercase">
                Preparing
              </h2>
              <span className="tabular-nums rounded-md bg-neutral-800 px-2 py-0.5 text-xs font-bold text-white">
                {columns.prepCol.length}
              </span>
            </div>
            {columns.prepCol.length === 0 ? (
              <p className="rounded-xl border border-dashed border-neutral-800 py-10 text-center text-xs text-neutral-500">
                Nothing cooking right now
              </p>
            ) : (
              columns.prepCol.map((t) => renderTicketCard(t, 'preparing'))
            )}
          </section>

          {/* READY */}
          <section className="space-y-3 rounded-2xl border border-neutral-800/90 bg-neutral-900/40 p-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold tracking-wider text-neutral-300 uppercase">Ready</h2>
              <span className="tabular-nums rounded-md bg-neutral-800 px-2 py-0.5 text-xs font-bold text-white">
                {columns.readyCol.length}
              </span>
            </div>
            {columns.readyCol.length === 0 ? (
              <p className="rounded-xl border border-dashed border-neutral-800 py-10 text-center text-xs text-neutral-500">
                No orders waiting for pickup
              </p>
            ) : (
              columns.readyCol.map((t) => renderTicketCard(t, 'ready'))
            )}
          </section>
        </div>
      )}

      {/* Quick Item Availability Toggle Bar (matches Monochrome UI PDF page 4) */}
      {canPrep && quickMenuItems.length > 0 ? (
        <section className="rounded-2xl border border-neutral-800 bg-neutral-900 p-4">
          <div className="mb-3">
            <h2 className="text-sm font-bold text-white">Item availability</h2>
            <p className="text-xs text-neutral-400">
              Switch off to mark sold out on the guest menu
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {quickMenuItems.map((item) => (
              <div
                key={item.id}
                className={`inline-flex items-center gap-2.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
                  item.isAvailable
                    ? 'border-neutral-700 bg-neutral-950 text-white'
                    : 'border-neutral-800 bg-neutral-950/60 text-neutral-400'
                }`}
              >
                <span className={item.isAvailable ? '' : 'line-through'}>{item.name}</span>
                <Toggle
                  checked={item.isAvailable}
                  loading={togglingMenuIds.includes(item.id)}
                  label={`Toggle ${item.name} availability`}
                  onChange={(next) => void handleToggleAvailability(item, next)}
                />
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
