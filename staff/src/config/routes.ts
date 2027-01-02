import type { AppRoute, NavGroup, UserRole } from '../types/auth';

export const NAV_GROUPS: NavGroup[] = [
  'OVERVIEW',
  'SERVICE',
  'CATALOGUE & STOCK',
  'BUSINESS',
  'ADMIN',
];

export const APP_ROUTES: AppRoute[] = [
  {
    path: '/dashboard',
    label: 'Dashboard',
    group: 'OVERVIEW',
    icon: 'dashboard',
    allowedRoles: ['OWNER', 'MANAGER'],
    description: 'Overview KPIs, revenue trend, sales mix, recent orders, and live alerts.',
    targetDay: 'Day 6 (Live shell)',
  },
  {
    path: '/floor',
    label: 'Live floor',
    group: 'OVERVIEW',
    icon: 'floor',
    allowedRoles: ['OWNER', 'MANAGER', 'WAITER'],
    description:
      'Waiter My Tables mini-map & ordering for Waiters; floor designer & QR codes for Owner/Manager.',
    targetDay: 'Day 9 / Day 18 (Live)',
  },
  {
    path: '/orders',
    label: 'Orders',
    group: 'SERVICE',
    icon: 'orders',
    allowedRoles: ['OWNER', 'MANAGER', 'WAITER'],
    description: 'Live guest and waiter orders with fast entry and one-tap Served updates.',
    targetDay: 'Day 18 (Live)',
  },
  {
    path: '/kitchen',
    label: 'Kitchen display',
    group: 'SERVICE',
    icon: 'kitchen',
    allowedRoles: ['OWNER', 'MANAGER', 'KITCHEN'],
    description: 'High-contrast KDS ticket board with New, Preparing, and Ready columns.',
    targetDay: 'Day 16 (Live)',
  },
  {
    path: '/cleaning',
    label: 'Cleaning queue',
    group: 'SERVICE',
    icon: 'cleaning',
    allowedRoles: ['OWNER', 'MANAGER', 'CLEANER'],
    description: 'Prioritised table cleaning tasks with Start and Done actions.',
    targetDay: 'Day 31',
  },
  {
    path: '/menu',
    label: 'Menu & pricing',
    group: 'CATALOGUE & STOCK',
    icon: 'menu',
    allowedRoles: ['OWNER', 'MANAGER'],
    description: 'Categories, items, variants, modifier groups, and availability toggles.',
    targetDay: 'Day 8 (Live)',
  },
  {
    path: '/inventory',
    label: 'Inventory',
    group: 'CATALOGUE & STOCK',
    icon: 'inventory',
    allowedRoles: ['OWNER', 'MANAGER', 'KITCHEN'],
    description: 'Stock items, par levels, recipes, wastage logging, and low-stock alerts.',
    targetDay: 'Day 38–40',
  },
  {
    path: '/revenue',
    label: 'Revenue',
    group: 'BUSINESS',
    icon: 'revenue',
    allowedRoles: ['OWNER', 'MANAGER'],
    description: 'Daily sales, day-end closing cash check, expenses, and reports.',
    targetDay: 'Day 33 / Day 41',
  },
  {
    path: '/reviews',
    label: 'Reviews',
    group: 'BUSINESS',
    icon: 'reviews',
    allowedRoles: ['OWNER', 'MANAGER'],
    description: 'Guest ratings inbox, low-rating alerts, and follow-up workflow.',
    targetDay: 'Day 37',
  },
  {
    path: '/maintenance',
    label: 'Maintenance',
    group: 'BUSINESS',
    icon: 'maintenance',
    allowedRoles: ['OWNER', 'MANAGER', 'KITCHEN', 'CLEANER'],
    description: 'Recurring deep cleaning, servicing schedules, and licence renewals.',
    targetDay: 'After Day 50',
  },
  {
    path: '/settings',
    label: 'Staff & roles',
    group: 'ADMIN',
    icon: 'staff',
    allowedRoles: ['OWNER'],
    description: 'Outlet settings, GST, approval limits, staff accounts, and RBAC matrix.',
    targetDay: 'Day 34',
  },
];

export function getRoutesForRole(role: UserRole): AppRoute[] {
  return APP_ROUTES.filter((route) => route.allowedRoles.includes(role));
}

export function getRouteByPath(path: string): AppRoute | undefined {
  return APP_ROUTES.find((route) => route.path === path);
}

export function canAccessRoute(role: UserRole, path: string): boolean {
  const route = getRouteByPath(path);
  return route ? route.allowedRoles.includes(role) : false;
}

export function getDefaultRouteForRole(role: UserRole): string {
  switch (role) {
    case 'OWNER':
    case 'MANAGER':
      return '/dashboard';
    case 'WAITER':
      return '/floor';
    case 'KITCHEN':
      return '/kitchen';
    case 'CLEANER':
      return '/cleaning';
  }
}
