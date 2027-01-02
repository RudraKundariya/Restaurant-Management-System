'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CartDrawer, type RealtimeStatus } from '../../components/CartDrawer';
import { DietIcon } from '../../components/DietIcon';
import { HelpBar } from '../../components/HelpBar';
import { ItemDetailSheet } from '../../components/ItemDetailSheet';
import { OrdersDrawer } from '../../components/OrdersDrawer';
import {
  callWaiterAlert,
  fetchGuestAlerts,
  requestBillAlert,
  type GuestAlert,
} from '../../lib/alerts';
import {
  addSharedCartItem,
  CartApiError,
  clearSharedCart,
  fetchSharedCart,
  formatInr,
  getDisplayMinPrice,
  removeSharedCartItem,
  requiresCustomization,
  updateSharedCartItemQuantity,
} from '../../lib/cart';
import {
  cancelGuestOrderItem,
  fetchSessionOrders,
  generateIdempotencyKey,
  placeOrderFromCart,
  type GuestOrder,
} from '../../lib/orders';
import { createGuestSocket } from '../../lib/realtime';
import {
  clearGuestSession,
  getGuestDisplayLabel,
  getOrCreateDeviceId,
  getPublicApiBaseUrl,
  getStoredGuestSession,
  resolveGuestAssetUrl,
  type StoredGuestSession,
} from '../../lib/session';
import type {
  CartItem,
  PublicMenuCategory,
  PublicMenuItem,
  SharedCartSnapshot,
} from '../../types/menu';

export default function GuestMenuPage() {
  const [sessionData, setSessionData] = useState<StoredGuestSession | null>(null);
  const [deviceId, setDeviceId] = useState<string>('');
  const [categories, setCategories] = useState<PublicMenuCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Real-time connection
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting');
  const cartVersionRef = useRef<number>(0);

  // Filters & navigation
  const [searchQuery, setSearchQuery] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);

  // Shared Cart, Orders & Item detail
  const [cart, setCart] = useState<CartItem[]>([]);
  const cartRef = useRef<CartItem[]>(cart);
  const [cartBusy, setCartBusy] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [orders, setOrders] = useState<GuestOrder[]>([]);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [orderBusy, setOrderBusy] = useState(false);
  const [activeAlerts, setActiveAlerts] = useState<GuestAlert[]>([]);
  const [helpBusy, setHelpBusy] = useState<'waiter' | 'bill' | null>(null);
  const [detailItem, setDetailItem] = useState<PublicMenuItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pendingIdempotencyKeyRef = useRef<string | null>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const applyCartSnapshot = useCallback((snapshot: SharedCartSnapshot, force = false) => {
    if (!force && snapshot.version < cartVersionRef.current) {
      return;
    }
    cartVersionRef.current = snapshot.version;
    setCart(snapshot.items);
  }, []);

  const handleAuthExpired = useCallback(() => {
    clearGuestSession();
    setSessionData(null);
    setError('Your table session expired or the QR was rotated. Please scan again.');
  }, []);

  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Verify session + fetch menu + initial shared cart snapshot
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

      const currentDeviceId = getOrCreateDeviceId();
      if (active) setDeviceId(currentDeviceId);

      try {
        const res = await fetch(`${getPublicApiBaseUrl()}/sessions/me`, {
          headers: {
            Authorization: `Bearer ${stored.sessionToken}`,
            'X-Device-Id': currentDeviceId,
          },
          credentials: 'include',
          cache: 'no-store',
        });

        if (!res.ok) {
          if (active) {
            handleAuthExpired();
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
        const hydrated = { ...stored, ...verified };
        setSessionData(hydrated);

        const [menuRes, initialCart, ordersRes, alertsRes] = await Promise.all([
          fetch(
            `${getPublicApiBaseUrl()}/menu?restaurantSlug=${encodeURIComponent(verified.restaurant.slug)}`,
            { cache: 'no-store' },
          ),
          fetchSharedCart(stored.sessionToken, currentDeviceId),
          fetchSessionOrders(stored.sessionToken, currentDeviceId).catch(() => null),
          fetchGuestAlerts(stored.sessionToken, currentDeviceId).catch(() => null),
        ]);

        if (!active) return;
        applyCartSnapshot(initialCart, true);
        if (ordersRes) {
          setOrders(ordersRes.orders);
        }
        if (alertsRes) {
          setActiveAlerts(alertsRes.alerts);
        }

        if (menuRes.ok) {
          const menuJson = (await menuRes.json()) as { categories: PublicMenuCategory[] };
          if (active) {
            setCategories(menuJson.categories);
            setActiveCategoryId(menuJson.categories[0]?.id ?? null);
          }
        }
      } catch (err) {
        if (active) {
          if (err instanceof CartApiError && err.status === 401) {
            handleAuthExpired();
          } else {
            setError('Unable to verify your table session right now. Please refresh.');
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void verifyAndLoad();
    return () => {
      active = false;
    };
  }, [applyCartSnapshot, handleAuthExpired]);

  // Socket.IO live sync: on connect AND every reconnect, fetch fresh snapshot first!
  useEffect(() => {
    if (!sessionData || !deviceId) return;

    const socket = createGuestSocket(sessionData.sessionToken, deviceId);
    let active = true;

    async function resyncSnapshot() {
      if (!sessionData || !active) return;
      try {
        const [freshCart, freshOrders, freshAlerts, freshMenuRes] = await Promise.all([
          fetchSharedCart(sessionData.sessionToken, deviceId),
          fetchSessionOrders(sessionData.sessionToken, deviceId).catch(() => null),
          fetchGuestAlerts(sessionData.sessionToken, deviceId).catch(() => null),
          fetch(
            `${getPublicApiBaseUrl()}/menu?restaurantSlug=${encodeURIComponent(sessionData.restaurant.slug)}`,
            { cache: 'no-store' },
          ).catch(() => null),
        ]);
        if (!active) return;
        applyCartSnapshot(freshCart, true);
        if (freshOrders) {
          setOrders(freshOrders.orders);
        }
        if (freshAlerts) {
          setActiveAlerts(freshAlerts.alerts);
        }
        if (freshMenuRes?.ok) {
          const menuJson = (await freshMenuRes.json()) as { categories: PublicMenuCategory[] };
          if (active) setCategories(menuJson.categories);
        }
      } catch (err) {
        if (err instanceof CartApiError && err.status === 401 && active) {
          handleAuthExpired();
        }
      }
    }

    socket.on('connect', () => {
      if (!active) return;
      setRealtimeStatus('live');
      void resyncSnapshot();
    });

    socket.on('disconnect', () => {
      if (!active) return;
      setRealtimeStatus('reconnecting');
    });

    socket.on('connect_error', () => {
      if (!active) return;
      setRealtimeStatus('offline');
    });

    socket.on('cart.updated', (snapshot: SharedCartSnapshot) => {
      if (!active || !snapshot) return;
      pendingIdempotencyKeyRef.current = null;
      applyCartSnapshot(snapshot);
    });

    socket.on('order.placed', (order: GuestOrder) => {
      if (!active || !order) return;
      setOrders((prev) => (prev.some((o) => o.id === order.id) ? prev : [...prev, order]));
      showToast(`Order #${order.orderNo} sent to kitchen`);
    });

    socket.on(
      'item.status',
      (payload: { order?: GuestOrder; orderItemId?: string; status?: string }) => {
        if (!active || !payload?.order) return;
        const updatedOrder = payload.order;
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === updatedOrder.id);
          return exists
            ? prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
            : [...prev, updatedOrder];
        });
        if (payload.status === 'READY') {
          showToast(`Order #${updatedOrder.orderNo} is ready!`);
        } else if (payload.status === 'SERVED') {
          showToast(`Order #${updatedOrder.orderNo} served`);
        }
      },
    );

    socket.on(
      'menu.availability',
      (payload: { itemId?: string; isAvailable?: boolean; isActive?: boolean }) => {
        if (!active || !payload?.itemId) return;
        const { itemId, isAvailable, isActive } = payload;

        if (isActive === false) {
          setCategories((prev) =>
            prev.map((cat) => ({
              ...cat,
              items: cat.items.filter((it) => it.id !== itemId),
            })),
          );
          setDetailItem((prev) => (prev && prev.id === itemId ? null : prev));
          const removedMatch = cartRef.current.find((line) => line.itemId === itemId);
          if (removedMatch) {
            showToast(`${removedMatch.name} is no longer available`);
          }
          setCart((prev) =>
            prev.map((line) => (line.itemId === itemId ? { ...line, isAvailable: false } : line)),
          );
          return;
        }

        if (typeof isAvailable !== 'boolean') return;

        setCategories((prev) =>
          prev.map((cat) => ({
            ...cat,
            items: cat.items.map((it) => (it.id === itemId ? { ...it, isAvailable } : it)),
          })),
        );
        setDetailItem((prev) => (prev && prev.id === itemId ? { ...prev, isAvailable } : prev));
        const cartMatch = cartRef.current.find((line) => line.itemId === itemId);
        if (cartMatch && !isAvailable && cartMatch.isAvailable !== false) {
          showToast(`${cartMatch.name} was just marked sold out`);
        }
        setCart((prev) =>
          prev.map((line) => (line.itemId === itemId ? { ...line, isAvailable } : line)),
        );
      },
    );

    socket.on('alert.updated', (alert: GuestAlert) => {
      if (!active || !alert?.id) return;
      setActiveAlerts((prev) => {
        if (alert.status === 'RESOLVED') {
          return prev.filter((a) => a.id !== alert.id);
        }
        const exists = prev.some((a) => a.id === alert.id);
        return exists ? prev.map((a) => (a.id === alert.id ? alert : a)) : [alert, ...prev];
      });
    });

    socket.on('auth.error', () => {
      if (!active) return;
      handleAuthExpired();
    });

    return () => {
      active = false;
      socket.disconnect();
    };
  }, [sessionData, deviceId, applyCartSnapshot, handleAuthExpired, showToast]);

  // Filtered categories based on search & veg toggle
  const visibleCategories = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return categories
      .map((cat) => {
        const items = cat.items.filter((item) => {
          if (vegOnly && !item.isVeg) return false;
          if (!query) return true;
          const haystack = [item.name, item.description ?? '', cat.name, ...item.tags]
            .join(' ')
            .toLowerCase();
          return haystack.includes(query);
        });
        return { ...cat, items };
      })
      .filter((cat) => cat.items.length > 0);
  }, [categories, searchQuery, vegOnly]);

  // Scroll spy for sticky category tabs
  useEffect(() => {
    if (visibleCategories.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          const id = visible[0].target.getAttribute('data-cat-id');
          if (id) setActiveCategoryId(id);
        }
      },
      { rootMargin: '-185px 0px -60% 0px', threshold: 0 },
    );

    for (const cat of visibleCategories) {
      const el = sectionRefs.current[cat.id];
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [visibleCategories]);

  // Quantity & simple-line lookup map by menu item ID
  const quantityByItemId = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      map.set(line.itemId, (map.get(line.itemId) ?? 0) + line.quantity);
    }
    return map;
  }, [cart]);

  const simpleLineByItemId = useMemo(() => {
    const map = new Map<string, CartItem>();
    for (const line of cart) {
      if (!line.variantId && line.modifiers.length === 0 && !line.note) {
        map.set(line.itemId, line);
      }
    }
    return map;
  }, [cart]);

  const handleAddToCart = useCallback(
    async (incoming: CartItem) => {
      if (!sessionData || !deviceId) return;
      setCartBusy(true);
      try {
        const snapshot = await addSharedCartItem(sessionData.sessionToken, deviceId, {
          menuItemId: incoming.itemId,
          variantId: incoming.variantId,
          modifierIds: incoming.modifiers.map((m) => m.modifierId),
          note: incoming.note,
          quantity: incoming.quantity,
          addedByLabel: getGuestDisplayLabel(deviceId),
        });
        applyCartSnapshot(snapshot, true);
        showToast(`Added ${incoming.quantity} × ${incoming.name}`);
      } catch (err) {
        if (err instanceof CartApiError && err.status === 401) {
          handleAuthExpired();
        } else {
          showToast(err instanceof Error ? err.message : 'Unable to add item');
        }
      } finally {
        setCartBusy(false);
      }
    },
    [sessionData, deviceId, applyCartSnapshot, handleAuthExpired, showToast],
  );

  function handleQuickAdd(item: PublicMenuItem) {
    if (!item.isAvailable) return;
    if (requiresCustomization(item)) {
      setDetailItem(item);
      return;
    }

    void handleAddToCart({
      lineKey: '',
      itemId: item.id,
      name: item.name,
      isVeg: item.isVeg,
      imageUrl: item.imageUrl,
      variantId: null,
      variantName: null,
      baseUnitPrice: item.price,
      modifiers: [],
      note: '',
      quantity: 1,
    });
  }

  async function handleUpdateQuantity(line: CartItem, delta: number) {
    if (!sessionData || !deviceId || !line.id) return;
    const nextQty = Math.min(20, Math.max(0, line.quantity + delta));
    setCartBusy(true);
    try {
      const snapshot = await updateSharedCartItemQuantity(
        sessionData.sessionToken,
        deviceId,
        line.id,
        nextQty,
      );
      applyCartSnapshot(snapshot, true);
    } catch (err) {
      if (err instanceof CartApiError && err.status === 401) {
        handleAuthExpired();
      } else {
        showToast(err instanceof Error ? err.message : 'Unable to update quantity');
      }
    } finally {
      setCartBusy(false);
    }
  }

  async function handleRemoveLine(line: CartItem) {
    if (!sessionData || !deviceId || !line.id) return;
    setCartBusy(true);
    try {
      const snapshot = await removeSharedCartItem(sessionData.sessionToken, deviceId, line.id);
      applyCartSnapshot(snapshot, true);
    } catch (err) {
      if (err instanceof CartApiError && err.status === 401) {
        handleAuthExpired();
      } else {
        showToast(err instanceof Error ? err.message : 'Unable to remove item');
      }
    } finally {
      setCartBusy(false);
    }
  }

  async function handleClearCart() {
    if (!sessionData || !deviceId) return;
    setCartBusy(true);
    try {
      const snapshot = await clearSharedCart(sessionData.sessionToken, deviceId);
      applyCartSnapshot(snapshot, true);
      showToast('Shared cart cleared');
    } catch (err) {
      if (err instanceof CartApiError && err.status === 401) {
        handleAuthExpired();
      } else {
        showToast(err instanceof Error ? err.message : 'Unable to clear cart');
      }
    } finally {
      setCartBusy(false);
    }
  }

  async function handlePlaceOrder(orderNote: string): Promise<boolean> {
    if (!sessionData || !deviceId || placingOrder) return false;
    setPlacingOrder(true);
    try {
      if (!pendingIdempotencyKeyRef.current) {
        pendingIdempotencyKeyRef.current = generateIdempotencyKey();
      }
      const key = pendingIdempotencyKeyRef.current;
      const result = await placeOrderFromCart(sessionData.sessionToken, deviceId, key, orderNote);
      pendingIdempotencyKeyRef.current = null;

      setOrders((prev) =>
        prev.some((o) => o.id === result.order.id) ? prev : [...prev, result.order],
      );
      cartVersionRef.current = Date.now();
      setCart([]);
      setOrdersOpen(true);
      showToast(`Order #${result.order.orderNo} sent to kitchen!`);
      return true;
    } catch (err) {
      if (err instanceof CartApiError && err.status === 401) {
        handleAuthExpired();
      } else {
        showToast(err instanceof Error ? err.message : 'Unable to place order');
      }
      return false;
    } finally {
      setPlacingOrder(false);
    }
  }

  async function handleCancelOrderItem(orderItemId: string) {
    if (!sessionData || !deviceId) return;
    setOrderBusy(true);
    try {
      const { order } = await cancelGuestOrderItem(sessionData.sessionToken, deviceId, orderItemId);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? order : o)));
      showToast('Item cancelled');
    } catch (err) {
      if (err instanceof CartApiError && err.status === 401) {
        handleAuthExpired();
      } else {
        showToast(err instanceof Error ? err.message : 'Unable to cancel item');
      }
    } finally {
      setOrderBusy(false);
    }
  }

  async function handleCallWaiter() {
    if (!sessionData || !deviceId || helpBusy) return;
    setHelpBusy('waiter');
    try {
      const { alert, deduplicated } = await callWaiterAlert(sessionData.sessionToken, deviceId);
      setActiveAlerts((prev) =>
        prev.some((a) => a.id === alert.id)
          ? prev.map((a) => (a.id === alert.id ? alert : a))
          : [alert, ...prev],
      );
      showToast(
        deduplicated
          ? 'Waiter has already been notified'
          : alert.assignedToName
            ? `Waiter notified — ${alert.assignedToName} will be with you`
            : 'Waiter notified — help is on the way',
      );
    } catch (err) {
      if (err instanceof CartApiError && err.status === 401) {
        handleAuthExpired();
      } else {
        showToast(err instanceof Error ? err.message : 'Unable to call waiter');
      }
    } finally {
      setHelpBusy(null);
    }
  }

  async function handleRequestBill() {
    if (!sessionData || !deviceId || helpBusy) return;
    setHelpBusy('bill');
    try {
      const { alert, deduplicated } = await requestBillAlert(sessionData.sessionToken, deviceId);
      setActiveAlerts((prev) =>
        prev.some((a) => a.id === alert.id)
          ? prev.map((a) => (a.id === alert.id ? alert : a))
          : [alert, ...prev],
      );
      showToast(
        deduplicated
          ? `Bill already requested for ${sessionData.table.label}`
          : `Bill requested for ${sessionData.table.label}`,
      );
    } catch (err) {
      if (err instanceof CartApiError && err.status === 401) {
        handleAuthExpired();
      } else {
        showToast(err instanceof Error ? err.message : 'Unable to request bill');
      }
    } finally {
      setHelpBusy(null);
    }
  }

  function jumpToCategory(categoryId: string) {
    setActiveCategoryId(categoryId);
    const el = sectionRefs.current[categoryId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-[430px] flex-col items-center justify-center bg-cream p-6 text-center">
        <div className="mb-3 h-8 w-8 animate-spin rounded-full border-3 border-brand border-t-transparent" />
        <p className="text-sm font-medium text-ink-muted">Loading shared table menu...</p>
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

  const hasFilters = vegOnly || searchQuery.trim().length > 0;

  return (
    <div className="min-h-dvh bg-cream sm:py-6">
      <main
        className={`relative mx-auto min-h-dvh w-full max-w-[430px] bg-cream sm:min-h-[820px] sm:rounded-[32px] sm:border sm:border-line sm:shadow-xl ${
          cartCount > 0 ? 'pb-44' : 'pb-24'
        }`}
      >
        {/* Sticky Top Header + Search + Veg Toggle + Category Tabs */}
        <header className="sticky top-0 z-20 border-b border-line bg-cream/95 backdrop-blur sm:rounded-t-[32px]">
          <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2.5">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-bold tracking-[0.08em] text-brand uppercase">
                {sessionData.restaurant.name}
              </p>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-[22px] leading-tight font-bold text-ink">Menu</h1>
                <span
                  title={
                    realtimeStatus === 'live'
                      ? 'Connected to live shared cart'
                      : 'Reconnecting to live shared cart'
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] font-bold text-ink-muted"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      realtimeStatus === 'live'
                        ? 'bg-[#1E7B34]'
                        : realtimeStatus === 'offline'
                          ? 'bg-[#B42318]'
                          : 'bg-accent animate-pulse'
                    }`}
                  />
                  {realtimeStatus === 'live'
                    ? 'Live'
                    : realtimeStatus === 'offline'
                      ? 'Offline'
                      : 'Syncing'}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {orders.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setOrdersOpen(true)}
                  className="h-9 rounded-full border border-line bg-surface px-3 text-xs font-extrabold text-brand hover:bg-brand-soft"
                >
                  Orders ({orders.length})
                </button>
              ) : null}
              <div className="rounded-full bg-brand-soft px-3.5 py-1.5 text-right">
                <p className="tabular-nums text-xs font-extrabold text-brand">
                  {sessionData.table.label}
                  {sessionData.session.guestCount ? ` · ${sessionData.session.guestCount}G` : ''}
                </p>
                <p className="text-[10px] font-medium text-brand-muted">
                  {sessionData.table.floorName}
                </p>
              </div>
            </div>
          </div>

          {/* Search + Veg toggle */}
          <div className="flex items-center gap-2 px-4 pb-2.5">
            <div className="relative flex-1">
              <svg
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search dishes, tags..."
                aria-label="Search menu"
                className="h-10 w-full rounded-[14px] border border-line bg-surface pr-3 pl-9 text-sm text-ink placeholder:text-ink-muted/75 focus:border-brand focus:outline-none"
              />
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={vegOnly}
              onClick={() => setVegOnly((prev) => !prev)}
              className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[14px] border px-3 text-xs font-bold transition-colors ${
                vegOnly
                  ? 'border-[#1E7B34] bg-[#E8F5EB] text-[#1E7B34]'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              <DietIcon isVeg={true} size="sm" />
              <span>Veg</span>
            </button>
          </div>

          {/* Sticky Category Tabs */}
          {visibleCategories.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {visibleCategories.map((cat) => {
                const isActive = cat.id === activeCategoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => jumpToCategory(cat.id)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                      isActive
                        ? 'bg-brand text-white shadow-xs ring-2 ring-accent/70 ring-offset-1 ring-offset-cream'
                        : 'border border-line bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    {cat.name}
                    <span
                      className={`tabular-nums ml-1.5 text-[11px] ${
                        isActive ? 'text-white/80' : 'text-ink-muted/70'
                      }`}
                    >
                      {cat.items.length}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </header>

        {/* Menu Sections */}
        <div className="space-y-6 px-4 pt-4">
          {visibleCategories.length === 0 ? (
            <div className="rounded-[24px] border border-dashed border-line bg-surface px-6 py-12 text-center">
              <p className="font-display text-xl font-bold text-ink">
                {categories.length === 0 ? 'Menu coming soon' : 'No matching dishes'}
              </p>
              <p className="mt-1.5 text-sm text-ink-muted">
                {categories.length === 0
                  ? 'Ask a staff member for today’s specials.'
                  : 'Try clearing your search or turning off the Veg filter.'}
              </p>
              {hasFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setVegOnly(false);
                  }}
                  className="mt-4 inline-flex h-10 items-center justify-center rounded-[12px] bg-brand-soft px-4 text-xs font-extrabold text-brand"
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : (
            visibleCategories.map((cat) => (
              <section
                key={cat.id}
                data-cat-id={cat.id}
                ref={(el) => {
                  sectionRefs.current[cat.id] = el;
                }}
                className="scroll-mt-[185px] space-y-3"
              >
                <div className="flex items-baseline justify-between">
                  <h2 className="font-display text-[22px] font-bold text-ink">{cat.name}</h2>
                  <span className="tabular-nums text-xs font-semibold text-ink-muted">
                    {cat.items.length} {cat.items.length === 1 ? 'dish' : 'dishes'}
                  </span>
                </div>

                <div className="space-y-3">
                  {cat.items.map((item) => {
                    const imgSrc = resolveGuestAssetUrl(item.imageUrl);
                    const { price, hasMultiple } = getDisplayMinPrice(item);
                    const customisable = requiresCustomization(item);
                    const qtyInCart = quantityByItemId.get(item.id) ?? 0;
                    const simpleLine = simpleLineByItemId.get(item.id);

                    return (
                      <article
                        key={item.id}
                        onClick={() => {
                          if (item.isAvailable) setDetailItem(item);
                        }}
                        className={`flex gap-3.5 rounded-[20px] border border-line bg-surface p-2.5 transition-shadow ${
                          item.isAvailable
                            ? 'cursor-pointer hover:shadow-md'
                            : 'cursor-default opacity-60'
                        }`}
                      >
                        {/* Large food image */}
                        <div className="relative h-[108px] w-[108px] shrink-0 overflow-hidden rounded-[14px] bg-accent-soft">
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt={item.name}
                              loading="lazy"
                              className={`h-full w-full object-cover ${
                                item.isAvailable ? '' : 'grayscale'
                              }`}
                            />
                          ) : (
                            <div
                              className="flex h-full w-full flex-col items-center justify-center p-2 text-center"
                              style={{
                                background:
                                  'radial-gradient(circle at 25% 25%, rgba(242,163,58,0.35) 0%, rgba(254,243,226,1) 65%)',
                              }}
                            >
                              <span className="font-display text-3xl font-bold text-brand/45">
                                {item.name.slice(0, 1)}
                              </span>
                            </div>
                          )}

                          <span className="absolute top-1.5 right-1.5 rounded-[4px] bg-white/95 p-[1px] shadow-xs">
                            <DietIcon isVeg={item.isVeg} size="sm" />
                          </span>
                        </div>

                        {/* Info + CTA */}
                        <div className="flex min-w-0 flex-1 flex-col gap-1 py-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!item.isAvailable ? (
                              <span className="rounded-full bg-[#F1ECE6] px-2 py-0.5 text-[10px] font-extrabold tracking-wide text-ink-muted uppercase">
                                Sold out
                              </span>
                            ) : (
                              item.tags.slice(0, 1).map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-full bg-[#FDF0DC] px-2 py-0.5 text-[10px] font-extrabold tracking-wide text-[#9A5B05] uppercase"
                                >
                                  {tag}
                                </span>
                              ))
                            )}
                            <span className="text-[11px] font-medium text-ink-muted">
                              {item.prepTimeMin} min
                            </span>
                          </div>

                          <h3 className="line-clamp-1 text-[15px] leading-snug font-bold text-ink">
                            {item.name}
                          </h3>

                          {item.description ? (
                            <p className="line-clamp-2 text-xs leading-relaxed text-ink-muted">
                              {item.description}
                            </p>
                          ) : null}

                          <div className="mt-auto flex items-end justify-between gap-2 pt-1.5">
                            <div>
                              <span className="tabular-nums text-[15px] font-extrabold text-ink">
                                {formatInr(price)}
                                {hasMultiple ? '+' : ''}
                              </span>
                              {customisable ? (
                                <span className="ml-1.5 text-[10px] font-semibold text-ink-muted">
                                  Customisable
                                </span>
                              ) : null}
                            </div>

                            {!item.isAvailable ? (
                              <button
                                type="button"
                                disabled
                                onClick={(e) => e.stopPropagation()}
                                className="h-9 rounded-[12px] bg-[#F1ECE6] px-3 text-xs font-extrabold text-ink-muted"
                              >
                                Sold out
                              </button>
                            ) : !customisable && simpleLine ? (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="flex h-9 items-center rounded-[12px] bg-brand text-white"
                              >
                                <button
                                  type="button"
                                  disabled={cartBusy}
                                  aria-label={`Remove one ${item.name}`}
                                  onClick={() => void handleUpdateQuantity(simpleLine, -1)}
                                  className="flex h-full w-8 items-center justify-center text-base font-bold disabled:opacity-40"
                                >
                                  −
                                </button>
                                <span className="tabular-nums w-5 text-center text-xs font-extrabold">
                                  {simpleLine.quantity}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Add one more ${item.name}`}
                                  disabled={cartBusy || simpleLine.quantity >= 20}
                                  onClick={() => void handleUpdateQuantity(simpleLine, 1)}
                                  className="flex h-full w-8 items-center justify-center text-base font-bold disabled:opacity-40"
                                >
                                  +
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={cartBusy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleQuickAdd(item);
                                }}
                                className="h-9 rounded-[12px] bg-brand-soft px-4 text-xs font-extrabold text-brand transition-colors hover:bg-brand hover:text-white disabled:opacity-50"
                              >
                                {qtyInCart > 0 ? `ADD · ${qtyInCart}` : 'ADD'}
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>

        {/* Transient Toast */}
        {toast ? (
          <div
            role="status"
            className={`pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4 ${
              cartCount > 0 ? 'bottom-36' : 'bottom-18'
            }`}
          >
            <span className="rounded-full bg-ink px-4 py-2 text-xs font-bold text-cream shadow-lg">
              {toast}
            </span>
          </div>
        ) : null}

        {/* Item Detail Bottom Sheet */}
        <ItemDetailSheet
          item={detailItem}
          onClose={() => setDetailItem(null)}
          onAddToCart={(cartItem) => void handleAddToCart(cartItem)}
        />

        {/* Floating Shared Cart Bar + Drawer */}
        <CartDrawer
          items={cart}
          tableLabel={sessionData.table.label}
          realtimeStatus={realtimeStatus}
          busy={cartBusy}
          placingOrder={placingOrder}
          onUpdateQuantity={(line, delta) => void handleUpdateQuantity(line, delta)}
          onRemoveLine={(line) => void handleRemoveLine(line)}
          onClearCart={() => void handleClearCart()}
          onPlaceOrder={handlePlaceOrder}
        />

        {/* Always-Visible Guest Help Bar */}
        <HelpBar
          activeAlerts={activeAlerts}
          busyAction={helpBusy}
          onCallWaiter={() => void handleCallWaiter()}
          onRequestBill={() => void handleRequestBill()}
        />

        {/* Session Order Rounds Drawer */}
        <OrdersDrawer
          open={ordersOpen}
          orders={orders}
          activeAlerts={activeAlerts}
          helpBusy={helpBusy}
          tableLabel={sessionData.table.label}
          realtimeStatus={realtimeStatus}
          busy={orderBusy}
          onClose={() => setOrdersOpen(false)}
          onCancelItem={(id) => void handleCancelOrderItem(id)}
          onCallWaiter={() => void handleCallWaiter()}
          onRequestBill={() => void handleRequestBill()}
        />
      </main>
    </div>
  );
}
