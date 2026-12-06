export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center p-6 text-center">
      <div className="rounded-2xl border border-neutral-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-teal-700">
          Smart Restaurant Management System
        </p>
        <h1 className="mt-2 text-2xl font-bold text-neutral-900">Guest Ordering PWA</h1>
        <p className="mt-3 text-base text-neutral-600">
          Scan a table QR code (
          <code className="rounded bg-neutral-100 px-1.5 py-0.5 text-sm">/t/&#123;token&#125;</code>
          ) to start ordering.
        </p>
      </div>
    </main>
  );
}
