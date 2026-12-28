interface ToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  loading?: boolean;
  label: string;
}

export function Toggle({
  checked,
  onChange,
  disabled = false,
  loading = false,
  label,
}: ToggleProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={isDisabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-45 dark:focus-visible:ring-white dark:focus-visible:ring-offset-neutral-950 ${
        checked
          ? 'border-neutral-950 bg-neutral-950 dark:border-white dark:bg-white'
          : 'border-neutral-300 bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-800'
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform dark:bg-neutral-950 ${
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        } ${loading ? 'animate-pulse' : ''}`}
      />
    </button>
  );
}
