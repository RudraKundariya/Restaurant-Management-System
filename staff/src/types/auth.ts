export type UserRole = 'OWNER' | 'MANAGER' | 'WAITER' | 'KITCHEN' | 'CLEANER';

export interface StaffUser {
  id: string;
  restaurantId: string;
  name: string;
  email: string | null;
  role: UserRole;
  lastLoginAt?: string | null;
}

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: StaffUser;
}

export type ThemeMode = 'light' | 'dark' | 'system';

export type NavGroup = 'OVERVIEW' | 'SERVICE' | 'CATALOGUE & STOCK' | 'BUSINESS' | 'ADMIN';

export type IconName =
  | 'dashboard'
  | 'floor'
  | 'orders'
  | 'kitchen'
  | 'cleaning'
  | 'menu'
  | 'inventory'
  | 'revenue'
  | 'reviews'
  | 'maintenance'
  | 'staff';

export interface AppRoute {
  path: string;
  label: string;
  group: NavGroup;
  icon: IconName;
  allowedRoles: UserRole[];
  description: string;
  targetDay: string;
}
