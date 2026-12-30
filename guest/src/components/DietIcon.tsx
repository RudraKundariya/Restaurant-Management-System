interface DietIconProps {
  isVeg: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export function DietIcon({ isVeg, size = 'sm', className = '' }: DietIconProps) {
  const outer =
    size === 'md' ? 'h-[18px] w-[18px] rounded-[4px]' : 'h-[15px] w-[15px] rounded-[3px]';
  const dot = size === 'md' ? 'h-[8px] w-[8px]' : 'h-[6.5px] w-[6.5px]';

  if (isVeg) {
    return (
      <span
        aria-label="Vegetarian"
        className={`inline-flex shrink-0 items-center justify-center border-[1.5px] border-[#1E7B34] bg-white ${outer} ${className}`}
      >
        <span className={`rounded-full bg-[#1E7B34] ${dot}`} />
      </span>
    );
  }

  return (
    <span
      aria-label="Non-vegetarian"
      className={`inline-flex shrink-0 items-center justify-center border-[1.5px] border-[#B42318] bg-white ${outer} ${className}`}
    >
      <svg
        viewBox="0 0 12 12"
        className={size === 'md' ? 'h-[9px] w-[9px]' : 'h-[7.5px] w-[7.5px]'}
        aria-hidden="true"
      >
        <polygon points="6,1.5 10.8,10 1.2,10" fill="#B42318" />
      </svg>
    </span>
  );
}
