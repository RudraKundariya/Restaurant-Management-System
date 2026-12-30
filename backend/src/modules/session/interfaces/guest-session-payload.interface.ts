export interface GuestSessionJwtPayload {
  sub: string;
  sessionId: string;
  tableId: string;
  restaurantId: string;
  qrTokenHash: string;
  deviceHash?: string;
  typ: 'guest_session';
}

export interface AuthenticatedGuestSession {
  sessionId: string;
  tableId: string;
  restaurantId: string;
  qrTokenHash: string;
  deviceHash?: string;
}
