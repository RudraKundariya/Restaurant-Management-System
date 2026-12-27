import type { ReactNode } from 'react';
import { Card } from './Card';

export interface KpiCardProps {
  label: string;
  value: string | number;
  subtitle?: string;
  trend?: 'up' | 'down' | 'neutral';
  icon?: ReactNode;
}

export function KpiCard({ label, value, subtitle, trend, icon }: KpiCardProps) {
  const trendSymbol = trend === 'up' ? '↗' : trend === 'down' ? '↘' : null;

  return (
    <Card className="p-4 transition-colors hover:border-neutral-300 dark:hover:border-neutral-700">
      <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
        {icon ? <span className="shrink-0 opacity-80">{icon}</span> : null}
        <span className="truncate">{label}</span>
      </div>
      <p className="tabular-nums mt-2 text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
        {value}
      </p>
      {subtitle ? (
        <p className="tabular-nums mt-1 flex items-center gap-1 text-xs text-neutral-500 dark:text-neutral-400">
          {trendSymbol ? (
            <span className="font-semibold text-neutral-900 dark:text-neutral-100">
              {trendSymbol}
            </span>
          ) : null}
          <span className="truncate">{subtitle}</span>
        </p>
      ) : null}
    </Card>
  );
}
