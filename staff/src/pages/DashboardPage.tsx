import { useEffect, useState } from 'react';
import { Badge, type BadgeVariant } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { DataTable, type Column } from '../components/ui/DataTable';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  DownloadIcon,
  NavIcon,
  PlusIcon,
} from '../components/ui/Icons';
import { KpiCard } from '../components/ui/KpiCard';
import { Modal } from '../components/ui/Modal';
import { apiRequest } from '../lib/api';
import type { StaffUser } from '../types/auth';

interface DashboardPageProps {
  user: StaffUser;
  searchQuery: string;
  onNavigate: (path: string) => void;
}

interface FloorSnapshot {
  floors: Array<{
    id: string;
    name: string;
    tables: Array<{ id: string; status: string }>;
  }>;
}

interface ActiveSession {
  id: string;
  userId: string;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  user: { name: string; email: string | null; role: string };
}

interface SampleOrder {
  id: string;
  orderNo: string;
  time: string;
  channel: string;
  items: number;
  amount: string;
  status: 'Open' | 'On hold' | 'Settled' | 'Delayed';
}

const SAMPLE_ORDERS: SampleOrder[] = [
  {
    id: 'o1',
    orderNo: '#2453',
    time: '6:55 pm',
    channel: 'Table T05 · 4 guests',
    items: 6,
    amount: '₹1,622',
    status: 'Open',
  },
  {
    id: 'o2',
    orderNo: '#2452',
    time: '6:53 pm',
    channel: 'Table T02 · 2 guests',
    items: 3,
    amount: '₹860',
    status: 'Open',
  },
  {
    id: 'o3',
    orderNo: '#2451',
    time: '6:50 pm',
    channel: 'Table T12 · 2 guests',
    items: 5,
    amount: '₹807',
    status: 'Settled',
  },
  {
    id: 'o4',
    orderNo: '#2450',
    time: '6:46 pm',
    channel: 'Table T08 · 3 guests',
    items: 3,
    amount: '₹648',
    status: 'Delayed',
  },
  {
    id: 'o5',
    orderNo: '#2449',
    time: '6:41 pm',
    channel: 'Takeaway · Counter',
    items: 2,
    amount: '₹354',
    status: 'On hold',
  },
];

const INITIAL_ALERTS = [
  { id: 'al1', title: 'T08 · Order delayed', detail: 'Open 6 min · escalated' },
  { id: 'al2', title: 'T03 · Call waiter', detail: 'Open 1 min 20 s' },
  { id: 'al3', title: 'T12 · Request bill', detail: 'Open 40 s' },
  { id: 'al4', title: 'Low stock · Tomato, Paneer', detail: '2 items below par level' },
];

const TOP_DISHES = [
  { rank: 1, name: 'Paneer Tikka', sold: '38 sold', revenue: '₹9,880' },
  { rank: 2, name: 'Chicken Biryani', sold: '31 sold', revenue: '₹9,610' },
  { rank: 3, name: 'Butter Naan', sold: '84 sold', revenue: '₹4,200' },
  { rank: 4, name: 'Dal Makhani', sold: '22 sold', revenue: '₹4,840' },
  { rank: 5, name: 'Masala Chaas', sold: '40 sold', revenue: '₹2,400' },
];

const KITCHEN_LOAD = [
  { station: 'Tandoor', tickets: '4 tickets · avg 12 min', pct: 68 },
  { station: 'Main kitchen', tickets: '6 tickets · avg 15 min', pct: 86 },
  { station: 'Chinese', tickets: '2 tickets · avg 9 min', pct: 38 },
  { station: 'Beverages', tickets: '1 ticket · avg 4 min', pct: 22 },
];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getStatusBadgeVariant(status: SampleOrder['status']): BadgeVariant {
  switch (status) {
    case 'Delayed':
      return 'solid';
    case 'Open':
      return 'outline';
    case 'On hold':
      return 'dashed';
    case 'Settled':
      return 'subtle';
  }
}

export function DashboardPage({ user, searchQuery, onNavigate }: DashboardPageProps) {
  const [totalTables, setTotalTables] = useState<number>(15);
  const [occupiedTables, setOccupiedTables] = useState<number>(0);
  const [acknowledgedIds, setAcknowledgedIds] = useState<string[]>([]);
  const [newOrderModalOpen, setNewOrderModalOpen] = useState(false);
  const [sessionsModalOpen, setSessionsModalOpen] = useState(false);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<FloorSnapshot>('/floor')
      .then((data) => {
        if (!active) return;
        const allTables = data.floors.flatMap((f) => f.tables);
        setTotalTables(allTables.length);
        setOccupiedTables(
          allTables.filter((t) => t.status === 'OCCUPIED' || t.status === 'PAYMENT_PENDING').length,
        );
      })
      .catch(() => {
        // Keep defaults if offline
      });
    return () => {
      active = false;
    };
  }, []);

  async function openSessionsModal() {
    setSessionsModalOpen(true);
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const data = await apiRequest<{ sessions: ActiveSession[] }>('/auth/sessions');
      setSessions(data.sessions);
    } catch {
      setSessionsError('Unable to load active sessions.');
    } finally {
      setSessionsLoading(false);
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredOrders = normalizedQuery
    ? SAMPLE_ORDERS.filter(
        (o) =>
          o.orderNo.toLowerCase().includes(normalizedQuery) ||
          o.channel.toLowerCase().includes(normalizedQuery) ||
          o.status.toLowerCase().includes(normalizedQuery),
      )
    : SAMPLE_ORDERS;

  const openAlerts = INITIAL_ALERTS.filter((a) => !acknowledgedIds.includes(a.id));

  const orderColumns: Column<SampleOrder>[] = [
    {
      key: 'orderNo',
      header: 'Order',
      render: (row) => <span className="font-semibold">{row.orderNo}</span>,
    },
    {
      key: 'time',
      header: 'Time',
      render: (row) => <span className="text-neutral-500 dark:text-neutral-400">{row.time}</span>,
    },
    {
      key: 'channel',
      header: 'Table / channel',
      render: (row) => row.channel,
    },
    {
      key: 'items',
      header: 'Items',
      align: 'right',
      render: (row) => row.items,
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => <span className="font-medium">{row.amount}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      align: 'right',
      render: (row) => (
        <Badge variant={getStatusBadgeVariant(row.status)}>
          {row.status === 'Delayed' ? <AlertTriangleIcon className="h-3 w-3" /> : null}
          {row.status === 'Settled' ? <CheckCircleIcon className="h-3 w-3" /> : null}
          {row.status}
        </Badge>
      ),
    },
  ];

  const todayFormatted = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
            {getGreeting()}, {user.name.split(' ')[0]}
          </h1>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
            {todayFormatted} · Monochrome dashboard shell (placeholder KPIs until Week 5 reports)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void openSessionsModal()}>
            Active sessions
          </Button>
          <Button variant="outline" size="sm" onClick={() => onNavigate('/orders')}>
            <DownloadIcon className="h-3.5 w-3.5" />
            All orders
          </Button>
          <Button variant="primary" size="sm" onClick={() => setNewOrderModalOpen(true)}>
            <PlusIcon className="h-3.5 w-3.5" />
            New order
          </Button>
        </div>
      </div>

      {/* 8 KPI Cards (matching Monochrome UI PDF) */}
      <section
        aria-label="Key performance indicators"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <KpiCard
          label="Net sales"
          value="₹48,200"
          trend="up"
          subtitle="12.4% vs ₹42,880 last week (sample)"
          icon={<NavIcon name="revenue" className="h-3.5 w-3.5" />}
        />
        <KpiCard
          label="Orders"
          value="64"
          trend="up"
          subtitle="14.3% vs 56 (sample)"
          icon={<NavIcon name="orders" className="h-3.5 w-3.5" />}
        />
        <KpiCard
          label="Average bill"
          value="₹640"
          trend="down"
          subtitle="1.8% vs ₹652 (sample)"
          icon={<NavIcon name="revenue" className="h-3.5 w-3.5" />}
        />
        <KpiCard
          label="Covers"
          value="96"
          subtitle="21 guests seated now (sample)"
          icon={<NavIcon name="staff" className="h-3.5 w-3.5" />}
        />
        <KpiCard
          label="Open orders"
          value="11"
          subtitle="₹7,420 not yet settled (sample)"
          icon={<NavIcon name="orders" className="h-3.5 w-3.5" />}
        />
        <KpiCard
          label="Tables occupied"
          value={`${occupiedTables} / ${totalTables}`}
          subtitle={`${totalTables > 0 ? Math.round((occupiedTables / totalTables) * 100) : 0}% live capacity · from /api/v1/floor`}
          icon={<NavIcon name="floor" className="h-3.5 w-3.5" />}
        />
        <KpiCard
          label="Gross profit"
          value="₹33,018"
          subtitle="68.5% margin before overheads (sample)"
          icon={<NavIcon name="dashboard" className="h-3.5 w-3.5" />}
        />
        <KpiCard
          label="Food cost"
          value="31.5%"
          subtitle="Target ≤ 33% (sample)"
          icon={<NavIcon name="inventory" className="h-3.5 w-3.5" />}
        />
      </section>

      {/* Main grid: Recent orders table + Needs attention */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Recent orders</CardTitle>
              <CardDescription>Sample rows using the shared monochrome DataTable</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/orders')}>
              View all
            </Button>
          </CardHeader>
          <DataTable
            columns={orderColumns}
            rows={filteredOrders}
            rowKey={(row) => row.id}
            emptyMessage="No orders match your search."
          />
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Needs attention</CardTitle>
              <CardDescription>Sample operational alerts</CardDescription>
            </div>
            <Badge variant="solid">{openAlerts.length} open</Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            {openAlerts.length === 0 ? (
              <p className="py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
                All sample alerts acknowledged.
              </p>
            ) : (
              openAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-neutral-100 p-3 dark:border-neutral-800"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-neutral-950 dark:text-neutral-50">
                      {alert.title}
                    </p>
                    <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                      {alert.detail}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setAcknowledgedIds((prev) => [...prev, alert.id])}
                  >
                    Ack
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom grid: Top dishes + Kitchen load */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Top dishes</CardTitle>
              <CardDescription>Sample ranking (live reports arrive on Day 33)</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/menu')}>
              Menu
            </Button>
          </CardHeader>
          <CardContent className="divide-y divide-neutral-100 py-2 dark:divide-neutral-800">
            {TOP_DISHES.map((dish) => (
              <div key={dish.rank} className="flex items-center justify-between gap-4 py-2.5">
                <div className="flex items-center gap-3">
                  <span className="tabular-nums w-4 text-xs font-medium text-neutral-400">
                    {dish.rank}
                  </span>
                  <span className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
                    {dish.name}
                  </span>
                </div>
                <div className="tabular-nums flex items-center gap-6 text-xs">
                  <span className="text-neutral-500 dark:text-neutral-400">{dish.sold}</span>
                  <span className="w-16 text-right font-semibold text-neutral-950 dark:text-neutral-50">
                    {dish.revenue}
                  </span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Kitchen load</CardTitle>
              <CardDescription>Sample station queue (live KDS arrives on Day 16)</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/kitchen')}>
              Open KDS
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {KITCHEN_LOAD.map((row) => (
              <div key={row.station}>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-neutral-950 dark:text-neutral-50">
                    {row.station}
                  </span>
                  <span className="tabular-nums text-neutral-500 dark:text-neutral-400">
                    {row.tickets}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                  <div
                    className="h-full rounded-full bg-neutral-950 dark:bg-white"
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Shared Modal demo: New order placeholder */}
      <Modal
        open={newOrderModalOpen}
        onClose={() => setNewOrderModalOpen(false)}
        title="New order"
        description="Shared Modal component preview — fast waiter order entry is built on Day 18."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setNewOrderModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={() => setNewOrderModalOpen(false)}>
              Got it
            </Button>
          </>
        }
      >
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          This dialog verifies the monochrome modal surface, keyboard Escape handling, backdrop
          close, and button styles in both light and dark themes.
        </p>
      </Modal>

      {/* Live backend Modal: Active sessions from /api/v1/auth/sessions */}
      <Modal
        open={sessionsModalOpen}
        onClose={() => setSessionsModalOpen(false)}
        title="Active staff sessions"
        description="Live data from GET /api/v1/auth/sessions for your restaurant."
        maxWidthClass="max-w-2xl"
        footer={
          <Button variant="primary" size="sm" onClick={() => setSessionsModalOpen(false)}>
            Close
          </Button>
        }
      >
        {sessionsLoading ? (
          <p className="py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
            Loading sessions...
          </p>
        ) : sessionsError ? (
          <p className="py-6 text-center text-sm text-neutral-700 dark:text-neutral-300">
            {sessionsError}
          </p>
        ) : (
          <DataTable
            columns={[
              {
                key: 'name',
                header: 'Staff',
                render: (s) => <span className="font-medium">{s.user.name}</span>,
              },
              {
                key: 'role',
                header: 'Role',
                render: (s) => <Badge variant="outline">{s.user.role}</Badge>,
              },
              {
                key: 'createdAt',
                header: 'Started',
                render: (s) => new Date(s.createdAt).toLocaleString('en-IN'),
              },
              {
                key: 'expiresAt',
                header: 'Expires',
                align: 'right',
                render: (s) => new Date(s.expiresAt).toLocaleDateString('en-IN'),
              },
            ]}
            rows={sessions}
            rowKey={(s) => s.id}
            emptyMessage="No active sessions found."
          />
        )}
      </Modal>
    </div>
  );
}
