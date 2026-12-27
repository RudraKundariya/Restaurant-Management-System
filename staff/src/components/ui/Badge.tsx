import type { ReactNode } from 'react';

export type BadgeVariant = 'solid' | 'outline' | 'subtle' | 'dashed';

interface BadgeProps {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}

const variantClasses: Record<BadgeVariant, string> = {
  solid:
    'bg-neutral-950 text-white border border-neutral-950 dark:bg-white dark:text-neutral-950 dark:border-white',
  outline:
    'bg-white text-neutral-900 border border-neutral-300 dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700',
  subtle:
    'bg-neutral-100 text-neutral-700 border border-transparent dark:bg-neutral-800 dark:text-neutral-300',
  dashed:
    'bg-transparent text-neutral-700 border border-dashed border-neutral-400 dark:text-neutral-300 dark:border-neutral-600',
};

export function Badge({ variant = 'subtle', className = '', children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${variantClasses[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
