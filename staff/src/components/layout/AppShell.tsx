import { useState, type ReactNode } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { StaffUser } from '../../types/auth';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

interface AppShellProps {
  user: StaffUser;
  pageTitle: string;
  currentPath: string;
  onNavigate: (path: string) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  children: ReactNode;
}

const SAMPLE_ALERTS = [
  { id: 'a1', title: 'T08 · Order delayed', meta: 'Open 6 min · escalated (sample)' },
  { id: 'a2', title: 'T03 · Call waiter', meta: 'Open 1 min 20 s (sample)' },
  { id: 'a3', title: 'Low stock · Tomato, Paneer', meta: '2 items below par level (sample)' },
];

export function AppShell({
  user,
  pageTitle,
  currentPath,
  onNavigate,
  searchQuery,
  onSearchChange,
  children,
}: AppShellProps) {
  const { logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-neutral-50 text-neutral-950 dark:bg-neutral-950 dark:text-neutral-50">
      <Sidebar
        role={user.role}
        currentPath={currentPath}
        onNavigate={onNavigate}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          pageTitle={pageTitle}
          user={user}
          alertCount={SAMPLE_ALERTS.length}
          searchQuery={searchQuery}
          onSearchChange={onSearchChange}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenAlerts={() => setAlertsOpen(true)}
          onLogout={() => {
            void logout();
          }}
        />

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 lg:p-6">{children}</main>
      </div>

      <Modal
        open={alertsOpen}
        onClose={() => setAlertsOpen(false)}
        title="Notifications"
        description="Placeholder alerts preview — live WebSocket alerts arrive in Week 3."
        footer={
          <Button variant="primary" size="sm" onClick={() => setAlertsOpen(false)}>
            Close
          </Button>
        }
      >
        <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
          {SAMPLE_ALERTS.map((alert) => (
            <li key={alert.id} className="py-3 first:pt-0 last:pb-0">
              <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
                {alert.title}
              </p>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">{alert.meta}</p>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}
