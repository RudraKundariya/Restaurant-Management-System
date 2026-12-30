import Link from 'next/link';
import { WelcomeClient, type PreviewMenuItem } from '../../../components/WelcomeClient';

interface ResolvedTableResponse {
  table: {
    id: string;
    label: string;
    capacity: number;
    status: string;
    floorName: string;
    hasActiveSession?: boolean;
  };
  restaurant: {
    id: string;
    name: string;
    slug: string;
    currency: string;
  };
}

interface PublicMenuResponse {
  categories: Array<{
    items: PreviewMenuItem[];
  }>;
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

async function fetchPreviewFavourites(restaurantSlug: string): Promise<PreviewMenuItem[]> {
  try {
    const response = await fetch(
      `${getApiBaseUrl()}/menu?restaurantSlug=${encodeURIComponent(restaurantSlug)}&availableOnly=true`,
      { cache: 'no-store' },
    );
    if (!response.ok) return [];
    const data = (await response.json()) as PublicMenuResponse;
    const flat = data.categories.flatMap((c) => c.items);
    return flat.slice(0, 4);
  } catch {
    return [];
  }
}

export const dynamic = 'force-dynamic';

export default async function TableQrPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = await fetchTableByToken(token);

  if (result.error === 'invalid' || !result.data) {
    const isUnavailable = result.error === 'unavailable';
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center bg-cream p-6 text-center">
        <div className="w-full rounded-[28px] border border-line bg-surface p-8 shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft font-display text-xl font-bold text-ink">
            !
          </div>
          <p className="text-xs font-bold tracking-[0.12em] text-ink-muted uppercase">
            {isUnavailable ? 'Connection Issue' : 'QR Code Expired'}
          </p>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink">
            {isUnavailable
              ? 'Unable to reach restaurant server'
              : 'This QR code is no longer valid'}
          </h1>
          <p className="mt-3 text-base text-ink-muted">
            {isUnavailable
              ? 'Please check that the SRMS backend server is running and refresh this page.'
              : 'It may have been replaced or rotated. Please scan the latest QR card on your table or ask a staff member for help.'}
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex h-12 items-center justify-center rounded-[16px] bg-brand px-6 text-sm font-bold text-white transition-colors hover:bg-brand-dark"
          >
            Back to home
          </Link>
        </div>
      </main>
    );
  }

  const favourites = await fetchPreviewFavourites(result.data.restaurant.slug);

  return (
    <WelcomeClient
      qrToken={token}
      table={result.data.table}
      restaurant={result.data.restaurant}
      favourites={favourites}
    />
  );
}
