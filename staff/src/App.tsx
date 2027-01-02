import { useCallback, useEffect, useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import { canAccessRoute, getDefaultRouteForRole, getRouteByPath } from './config/routes';
import { useAuth } from './context/AuthContext';
import { AccessDeniedPage } from './pages/AccessDeniedPage';
import { DashboardPage } from './pages/DashboardPage';
import { FloorPage } from './pages/FloorPage';
import { KitchenPage } from './pages/KitchenPage';
import { LoginPage } from './pages/LoginPage';
import { MenuPage } from './pages/MenuPage';
import { ModulePlaceholderPage } from './pages/ModulePlaceholderPage';
import { OrdersPage } from './pages/OrdersPage';
import { WaiterPage } from './pages/WaiterPage';

function readPathname(): string {
  const path = window.location.pathname;
  if (!path || path === '/' || path === '/login') {
    return '/';
  }
  return path.replace(/\/+$/, '');
}

export function App() {
  const { user, isLoading } = useAuth();
  const [pathname, setPathname] = useState<string>(readPathname);
  const [searchQuery, setSearchQuery] = useState('');

  const navigate = useCallback((nextPath: string, replace = false) => {
    if (replace) {
      window.history.replaceState({}, '', nextPath);
    } else if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
  }, []);

  useEffect(() => {
    const onPopState = () => setPathname(readPathname());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Redirect authenticated users off "/" or "/login" to their role's home route
  useEffect(() => {
    if (!user) return;
    if (pathname === '/' || pathname === '/login') {
      navigate(getDefaultRouteForRole(user.role), true);
    }
  }, [user, pathname, navigate]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-50 text-sm text-neutral-500 dark:bg-neutral-950 dark:text-neutral-400">
        Loading workspace...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const effectivePath =
    pathname === '/' || pathname === '/login' ? getDefaultRouteForRole(user.role) : pathname;
  const route = getRouteByPath(effectivePath);
  const allowed = route ? canAccessRoute(user.role, effectivePath) : false;

  const pageTitle = route ? route.label : 'Restricted';

  return (
    <AppShell
      user={user}
      pageTitle={pageTitle}
      currentPath={effectivePath}
      onNavigate={(p) => navigate(p)}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
    >
      {!route || !allowed ? (
        <AccessDeniedPage
          role={user.role}
          attemptedPath={effectivePath}
          onGoHome={() => navigate(getDefaultRouteForRole(user.role), true)}
        />
      ) : route.path === '/dashboard' ? (
        <DashboardPage user={user} searchQuery={searchQuery} onNavigate={(p) => navigate(p)} />
      ) : route.path === '/floor' ? (
        user.role === 'WAITER' ? (
          <WaiterPage user={user} searchQuery={searchQuery} />
        ) : (
          <FloorPage user={user} searchQuery={searchQuery} />
        )
      ) : route.path === '/orders' ? (
        <OrdersPage user={user} searchQuery={searchQuery} />
      ) : route.path === '/kitchen' ? (
        <KitchenPage user={user} searchQuery={searchQuery} />
      ) : route.path === '/menu' ? (
        <MenuPage searchQuery={searchQuery} onSearchChange={setSearchQuery} />
      ) : (
        <ModulePlaceholderPage route={route} />
      )}
    </AppShell>
  );
}

export default App;
