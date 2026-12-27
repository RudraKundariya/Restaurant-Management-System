import { getRoutesForRole, NAV_GROUPS } from '../../config/routes';
import type { UserRole } from '../../types/auth';
import { BrandMark, CloseIcon, NavIcon } from '../ui/Icons';

interface SidebarProps {
  role: UserRole;
  currentPath: string;
  onNavigate: (path: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  role,
  currentPath,
  onNavigate,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const allowedRoutes = getRoutesForRole(role);

  const navContent = (
    <div className="flex h-full flex-col bg-white dark:bg-neutral-950">
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between border-b border-neutral-100 px-5 dark:border-neutral-900">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-950 text-white dark:bg-white dark:text-neutral-950">
            <BrandMark className="h-4.5 w-4.5" />
          </div>
          <div className="leading-tight">
            <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">SRMS</p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Restaurant admin</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-900 lg:hidden"
        >
          <CloseIcon />
        </button>
      </div>

      {/* Role-filtered nav groups */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Primary navigation">
        {NAV_GROUPS.map((group) => {
          const items = allowedRoutes.filter((r) => r.group === group);
          if (items.length === 0) return null;

          return (
            <div key={group}>
              <p className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-neutral-400 dark:text-neutral-500">
                {group}
              </p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const isActive = currentPath === item.path;
                  return (
                    <li key={item.path}>
                      <button
                        type="button"
                        onClick={() => {
                          onNavigate(item.path);
                          onCloseMobile();
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                          isActive
                            ? 'bg-neutral-100 font-semibold text-neutral-950 dark:bg-neutral-900 dark:text-neutral-50'
                            : 'font-normal text-neutral-600 hover:bg-neutral-50 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-900/60 dark:hover:text-neutral-100'
                        }`}
                      >
                        <NavIcon name={item.icon} className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Outlet footer */}
      <div className="border-t border-neutral-100 p-3 dark:border-neutral-900">
        <div className="rounded-xl border border-neutral-200 px-3 py-2.5 dark:border-neutral-800">
          <p className="text-[10px] font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Outlet
          </p>
          <p className="mt-0.5 truncate text-xs font-semibold text-neutral-950 dark:text-neutral-50">
            Spice Garden Kitchen
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-neutral-200 dark:border-neutral-800 lg:block">
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-neutral-950/40 dark:bg-black/70"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-64 border-r border-neutral-200 shadow-xl dark:border-neutral-800">
            {navContent}
          </aside>
        </div>
      ) : null}
    </>
  );
}
