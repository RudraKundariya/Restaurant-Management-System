import { useEffect, useState } from 'react';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { NavIcon } from '../components/ui/Icons';
import { apiRequest } from '../lib/api';
import type { AppRoute } from '../types/auth';

interface ModulePlaceholderPageProps {
  route: AppRoute;
}

interface FloorSnapshot {
  floors: Array<{
    id: string;
    name: string;
    tables: Array<{ id: string; label: string; capacity: number; status: string }>;
  }>;
}

interface PublicMenuResponse {
  categories: Array<{
    id: string;
    name: string;
    items: Array<{ id: string; name: string; price: number; isVeg: boolean; isAvailable: boolean }>;
  }>;
}

export function ModulePlaceholderPage({ route }: ModulePlaceholderPageProps) {
  const [summary, setSummary] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setSummary(null);

    if (route.path === '/floor') {
      apiRequest<FloorSnapshot>('/floor')
        .then((data) => {
          if (!active) return;
          const totalTables = data.floors.reduce((acc, f) => acc + f.tables.length, 0);
          setSummary(
            `Connected to live API: ${data.floors.length} floor(s), ${totalTables} active table(s) loaded from GET /api/v1/floor.`,
          );
        })
        .catch(() => undefined);
    } else if (route.path === '/menu') {
      apiRequest<PublicMenuResponse>('/menu', { skipAuth: true })
        .then((data) => {
          if (!active) return;
          const totalItems = data.categories.reduce((acc, c) => acc + c.items.length, 0);
          setSummary(
            `Connected to live API: ${data.categories.length} category(ies), ${totalItems} item(s) loaded from GET /api/v1/menu.`,
          );
        })
        .catch(() => undefined);
    }

    return () => {
      active = false;
    };
  }, [route.path]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
            {route.label}
          </h1>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
            {route.description}
          </p>
        </div>
        <Badge variant="outline">Scheduled · {route.targetDay}</Badge>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100">
              <NavIcon name={route.icon} className="h-5 w-5" />
            </div>
            <div>
              <CardTitle>Role-protected module shell ready</CardTitle>
              <CardDescription>Allowed roles: {route.allowedRoles.join(', ')}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-neutral-600 dark:text-neutral-300">
          <p>
            Navigation, theme switching, and role-based route guards are active for this screen. Its
            full interactive interface is scheduled for <strong>{route.targetDay}</strong> in the
            50-Day Build Plan.
          </p>
          {summary ? (
            <p className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-medium text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100">
              {summary}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
