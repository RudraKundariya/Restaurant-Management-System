import { CartApiError } from './cart';
import { getPublicApiBaseUrl, parseApiError } from './session';

export type GuestAlertType = 'CALL_WAITER' | 'REQUEST_BILL';
export type GuestAlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export interface GuestAlert {
  id: string;
  tableId: string;
  tableLabel: string | null;
  type: GuestAlertType | string;
  status: GuestAlertStatus;
  message: string;
  assignedToName: string | null;
  acknowledgedByName: string | null;
  escalated: boolean;
  raisedAt: string;
}

async function alertRequest<T>(
  path: string,
  sessionToken: string,
  deviceId: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${sessionToken}`);
  headers.set('X-Device-Id', deviceId);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${getPublicApiBaseUrl()}${path}`, {
    ...init,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new CartApiError(response.status, await parseApiError(response));
  }

  return (await response.json()) as T;
}

export function fetchGuestAlerts(
  sessionToken: string,
  deviceId: string,
): Promise<{ alerts: GuestAlert[] }> {
  return alertRequest<{ alerts: GuestAlert[] }>('/alerts/current', sessionToken, deviceId);
}

export function callWaiterAlert(
  sessionToken: string,
  deviceId: string,
  message?: string,
): Promise<{ alert: GuestAlert; deduplicated: boolean }> {
  return alertRequest<{ alert: GuestAlert; deduplicated: boolean }>(
    '/alerts/call-waiter',
    sessionToken,
    deviceId,
    {
      method: 'POST',
      body: JSON.stringify(message?.trim() ? { message: message.trim() } : {}),
    },
  );
}

export function requestBillAlert(
  sessionToken: string,
  deviceId: string,
  message?: string,
): Promise<{ alert: GuestAlert; deduplicated: boolean }> {
  return alertRequest<{ alert: GuestAlert; deduplicated: boolean }>(
    '/alerts/request-bill',
    sessionToken,
    deviceId,
    {
      method: 'POST',
      body: JSON.stringify(message?.trim() ? { message: message.trim() } : {}),
    },
  );
}
