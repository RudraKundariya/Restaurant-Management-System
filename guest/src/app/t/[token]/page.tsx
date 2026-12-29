import Link from 'next/link';

interface ResolvedTableResponse {
  table: {
    id: string;
    label: string;
    capacity: number;
    status: string;
    floorName: string;
  };
  restaurant: {
    id: string;
    name: string;
    slug: string;
    currency: string;
  };
}

function getApiBaseUrl(): string {
  const raw =
    process.env.INTERNAL_API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    'http://localhost:4000/api/v1';
  return raw.replace(/\/+$/, '');
}

async function fetchTableByToken(
  token: string,
): Promise<{ data: ResolvedTableResponse | null; error: 'invalid' | 'unavailable' | null }> {
  try {
    const response = await fetch(
      `${getApiBaseUrl()}/public/tables/by-token/${encodeURIComponent(token)}`,
      { cache: 'no-store' },
    );

    if (response.status === 404 || response.status === 400) {
      return { data: null, error: 'invalid' };
    }

    if (!response.ok) {
      return { data: null, error: 'unavailable' };
    }

    const data = (await response.json()) as ResolvedTableResponse;
    return { data, error: null };
  } catch {
    return { data: null, error: 'unavailable' };
  }
}

export const dynamic = 'force-dynamic';

export default async function TableQrPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = await fetchTableByToken(token);

  if (result.error === 'invalid' || !result.data) {
    const isUnavailable = result.error === 'unavailable';
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center bg-neutral-50 p-6 text-center">
        <div className="w-full rounded-3xl border border-neutral-200 bg-white p-8 shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100 text-lg font-bold text-neutral-700">
            !
          </div>
          <p className="text-xs font-semibold tracking-widest text-neutral-500 uppercase">
            {isUnavailable ? 'Connection Issue' : 'QR Code Expired'}
          </p>
          <h1 className="mt-2 text-2xl font-bold text-neutral-900">
            {isUnavailable
              ? 'Unable to reach restaurant server'
              : 'This QR code is no longer valid'}
          </h1>
          <p className="mt-3 text-base text-neutral-600">
            {isUnavailable
              ? 'Please check that the SRMS backend server is running and refresh this page.'
              : 'It may have been replaced or rotated. Please scan the latest QR card on your table or ask a staff member for help.'}
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-teal-800"
          >
            Back to home
          </Link>
        </div>
      </main>
    );
  }

  const { table, restaurant } = result.data;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center bg-neutral-50 p-6 text-center">
      <div className="w-full rounded-3xl border border-neutral-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold tracking-widest text-teal-700 uppercase">
          {restaurant.name}
        </p>

        <div className="mx-auto mt-6 flex h-28 w-28 flex-col items-center justify-center rounded-3xl bg-teal-700 text-white shadow-sm">
          <span className="text-[11px] font-medium tracking-wider text-teal-100 uppercase">
            Table
          </span>
          <span className="mt-0.5 text-4xl font-bold tracking-tight">{table.label}</span>
        </div>

        <h1 className="mt-6 text-2xl font-bold text-neutral-900">Welcome to Table {table.label}</h1>

        <p className="mt-2 text-sm text-neutral-500">
          {table.floorName} · {table.capacity} {table.capacity === 1 ? 'seat' : 'seats'}
        </p>

        <div className="mt-6 rounded-2xl border border-dashed border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-600">
          QR deep link verified for <strong>{restaurant.name}</strong> ({table.label}). Interactive
          session check-in &amp; menu ordering launch in Days 11–12.
        </div>
      </div>
    </main>
  );
}
