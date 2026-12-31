import { io, type Socket } from 'socket.io-client';

const WS_BASE_URL =
  (import.meta.env.VITE_WS_URL as string | undefined)?.replace(/\/+$/, '') ??
  'http://localhost:4000';

export function createStaffSocket(accessToken: string): Socket {
  return io(WS_BASE_URL, {
    transports: ['websocket', 'polling'],
    auth: {
      kind: 'staff',
      token: accessToken,
    },
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    reconnectionDelayMax: 5000,
  });
}
