export function RoundBtn({
  variant,
  onClick,
  label,
  disabled,
  large = false,
}: {
  disabled?: boolean;
  /** A full 44px touch target, where the counter is the main thing on the screen. */
  large?: boolean;
  variant: 'inc' | 'dec';
  onClick: () => void;
  label: string;
}) {
  const isDec = variant === 'dec';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      disabled={disabled}
      className={`flex ${large ? 'h-11 w-11 disabled:opacity-35' : 'h-7 w-7'} items-center justify-center rounded-full border bg-white transition-colors ${
        isDec
          ? 'border-red-400 text-red-500 hover:bg-red-50'
          : 'border-primary text-primary hover:bg-primary/5'
      }`}
    >
      <svg width={large ? 20 : 14} height={large ? 20 : 14} viewBox="0 0 14 14" fill="none">
        <path d="M3 7h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        {!isDec && <path d="M7 3v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
      </svg>
    </button>
  );
}
