import { io, type Socket } from 'socket.io-client';
import { getPublicWsBaseUrl } from './session';

export function createGuestSocket(sessionToken: string, deviceId: string): Socket {
  return io(getPublicWsBaseUrl(), {
    transports: ['websocket', 'polling'],
    auth: {
      kind: 'guest',
      token: sessionToken,
      deviceId,
    },
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    reconnectionDelayMax: 5000,
  });
}
