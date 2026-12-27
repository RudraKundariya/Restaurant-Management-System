import { useTheme } from '../../context/ThemeContext';
import type { StaffUser } from '../../types/auth';
import { Button } from '../ui/Button';
import { BellIcon, LogoutIcon, MenuBarsIcon, MoonIcon, SearchIcon, SunIcon } from '../ui/Icons';

interface TopBarProps {
  pageTitle: string;
  user: StaffUser;
  alertCount: number;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onOpenMobileMenu: () => void;
  onOpenAlerts: () => void;
  onLogout: () => void;
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function formatRoleLabel(role: StaffUser['role']): string {
  return role.charAt(0) + role.slice(1).toLowerCase();
}

export function TopBar({
  pageTitle,
  user,
  alertCount,
  searchQuery,
  onSearchChange,
  onOpenMobileMenu,
  onOpenAlerts,
  onLogout,
}: TopBarProps) {
  const { resolvedTheme, toggleTheme } = useTheme();

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-neutral-200 bg-white/95 px-4 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/95 lg:px-6">
      {/* Left: mobile menu + breadcrumb */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation"
          className="rounded-lg p-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-900 lg:hidden"
        >
          <MenuBarsIcon />
        </button>
        <div className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className="hidden truncate text-neutral-500 dark:text-neutral-400 sm:inline">
            Main outlet
          </span>
          <span className="hidden text-neutral-300 dark:text-neutral-700 sm:inline">/</span>
          <span className="truncate font-semibold text-neutral-950 dark:text-neutral-50">
            {pageTitle}
          </span>
        </div>
      </div>

      {/* Right: search, shift status, theme, bell, profile, logout */}
      <div className="flex items-center gap-2 sm:gap-3">
        <div className="relative hidden md:block">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400 dark:text-neutral-500" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search orders, tables, items"
            className="h-9 w-56 rounded-lg border border-neutral-200 bg-neutral-50 pr-3 pl-8 text-xs text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:focus:border-neutral-600 xl:w-64"
          />
        </div>

        <div className="hidden items-center gap-1.5 rounded-full border border-neutral-200 px-2.5 py-1 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-400 xl:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-neutral-950 dark:bg-white" />
          <span>Shift open</span>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={toggleTheme}
          aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
        >
          {resolvedTheme === 'dark' ? (
            <SunIcon className="h-3.5 w-3.5" />
          ) : (
            <MoonIcon className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">{resolvedTheme === 'dark' ? 'Light' : 'Dark'}</span>
        </Button>

        <button
          type="button"
          onClick={onOpenAlerts}
          aria-label="Open alerts"
          className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          <BellIcon className="h-4 w-4" />
          {alertCount > 0 ? (
            <span className="tabular-nums absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-neutral-950 px-1 text-[10px] font-semibold text-white dark:bg-white dark:text-neutral-950">
              {alertCount}
            </span>
          ) : null}
        </button>

        <div className="hidden h-6 w-px bg-neutral-200 dark:bg-neutral-800 sm:block" />

        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-neutral-950 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950">
            {getInitials(user.name)}
          </div>
          <div className="hidden leading-tight sm:block">
            <p className="max-w-28 truncate text-xs font-semibold text-neutral-950 dark:text-neutral-50">
              {user.name}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {formatRoleLabel(user.role)}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          title="Sign out"
          aria-label="Sign out"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-50"
        >
          <LogoutIcon className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
