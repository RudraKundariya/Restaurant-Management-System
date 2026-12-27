import { Button } from '../components/ui/Button';
import { Card, CardContent } from '../components/ui/Card';
import { LockIcon } from '../components/ui/Icons';
import type { UserRole } from '../types/auth';

interface AccessDeniedPageProps {
  role: UserRole;
  attemptedPath: string;
  onGoHome: () => void;
}

export function AccessDeniedPage({ role, attemptedPath, onGoHome }: AccessDeniedPageProps) {
  return (
    <Card className="mx-auto mt-12 max-w-md text-center">
      <CardContent className="flex flex-col items-center py-10">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-neutral-200 bg-neutral-100 text-neutral-950 dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-50">
          <LockIcon className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-neutral-950 dark:text-neutral-50">
          Access restricted
        </h2>
        <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
          Your role (<strong>{role}</strong>) does not have permission to view{' '}
          <code className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs dark:bg-neutral-800">
            {attemptedPath}
          </code>
          .
        </p>
        <Button variant="primary" size="sm" className="mt-6" onClick={onGoHome}>
          Back to your workspace
        </Button>
      </CardContent>
    </Card>
  );
}
