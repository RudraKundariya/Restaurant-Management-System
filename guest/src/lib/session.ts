export interface GuestTableInfo {
  id: string;
  label: string;
  capacity: number;
  status: string;
  floorName: string;
  hasActiveSession?: boolean;
}

export interface GuestRestaurantInfo {
  id: string;
  name: string;
  slug: string;
  currency: string;
}

export interface GuestSessionInfo {
  id: string;
  status: string;
  guestCount: number | null;
  startedAt: string;
  lastActivityAt: string;
}

export interface StoredGuestSession {
  sessionToken: string;
  expiresAt: number;
  session: GuestSessionInfo;
  table: GuestTableInfo;
  restaurant: GuestRestaurantInfo;
}

export interface ScanSessionResponse {
  sessionToken: string;
  expiresIn: number;
  joinedExisting: boolean;
  session: GuestSessionInfo;
  table: GuestTableInfo;
  restaurant: GuestRestaurantInfo;
}

const SESSION_STORAGE_KEY = 'srms_guest_session';
const DEVICE_STORAGE_KEY = 'srms_guest_device_id';

export function getPublicApiBaseUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').replace(
    /\/+$/,
    '',
  );

  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(configured);
      const isLocalConfig = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      const currentHost = window.location.hostname;
      if (
        isLocalConfig &&
        currentHost &&
        currentHost !== 'localhost' &&
        currentHost !== '127.0.0.1'
      ) {
        parsed.hostname = currentHost;
        return parsed.toString().replace(/\/+$/, '');
      }
    } catch {
      // fall back to configured value
    }
  }

  return configured;
}

export function resolveGuestAssetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^(https?:\/\/|data:|blob:)/i.test(trimmed)) return trimmed;
  const apiBase = getPublicApiBaseUrl();
  const origin = apiBase.replace(/\/api\/v1\/?$/, '');
  return `${origin}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

export function getPublicWsBaseUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_WS_URL ?? 'http://localhost:4000').replace(
    /\/+$/,
    '',
  );

  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(configured);
      const isLocalConfig = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      const currentHost = window.location.hostname;
      if (
        isLocalConfig &&
        currentHost &&
        currentHost !== 'localhost' &&
        currentHost !== '127.0.0.1'
      ) {
        parsed.hostname = currentHost;
        return parsed.toString().replace(/\/+$/, '');
      }
    } catch {
      // fall back to configured value
    }
  }

  return configured;
}

export function getGuestDisplayLabel(deviceId: string): string {
  const clean = deviceId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const tag = clean.slice(-3) || '001';
  return `Guest ${tag}`;
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;

    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(DEVICE_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function saveGuestSession(response: ScanSessionResponse): StoredGuestSession {
  const record: StoredGuestSession = {
    sessionToken: response.sessionToken,
    expiresAt: Date.now() + response.expiresIn * 1000,
    session: response.session,
    table: response.table,
    restaurant: response.restaurant,
  };
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
  return record;
}

export function getStoredGuestSession(): StoredGuestSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredGuestSession;
    if (!parsed?.sessionToken || parsed.expiresAt <= Date.now()) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearGuestSession(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function parseApiError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      error?: { message?: string };
      message?: string;
    };
    return body.error?.message ?? body.message ?? response.statusText;
  } catch {
    return response.statusText || 'Something went wrong';
  }
}
