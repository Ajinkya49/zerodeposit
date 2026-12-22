"use client";

interface BrandLogoProps {
  variant?: 'lockup' | 'icon' | 'symbol';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function ZeroDepositSymbol({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M4.5 15.5L16 5.5L27.5 15.5"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <ellipse
        cx="16"
        cy="22"
        rx="5"
        ry="6.5"
        stroke="currentColor"
        strokeWidth="3.8"
      />
    </svg>
  );
}

export function BrandLogo({
  variant = 'lockup',
  size = 'md',
  className = '',
}: BrandLogoProps) {
  if (variant === 'icon') {
    const boxSize =
      size === 'sm' ? 'w-7 h-7 rounded-[6px]' : size === 'lg' ? 'w-10 h-10 rounded-[8px]' : 'w-8 h-8 rounded-[7px]';
    const iconSize = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';

    return (
      <span
        className={`inline-flex items-center justify-center bg-primary text-on-primary shrink-0 ${boxSize} ${className}`}
        aria-hidden="true"
      >
        <ZeroDepositSymbol className={iconSize} />
      </span>
    );
  }

  if (variant === 'symbol') {
    const iconSize = size === 'sm' ? 'w-5 h-5' : size === 'lg' ? 'w-8 h-8' : 'w-7 h-7';
    return <ZeroDepositSymbol className={`text-primary shrink-0 ${iconSize} ${className}`} />;
  }

  const symbolSize = size === 'sm' ? 'w-6 h-6' : size === 'lg' ? 'w-8 h-8' : 'w-7 h-7';
  const wordmarkSize = size === 'sm' ? 'text-[16px]' : size === 'lg' ? 'text-[20px]' : 'text-[18px]';

  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${className}`}>
      <ZeroDepositSymbol className={`text-primary shrink-0 ${symbolSize}`} />
      <span
        className={`font-headline font-semibold tracking-[-0.025em] text-on-surface leading-none lowercase ${wordmarkSize}`}
      >
        zerodeposit
      </span>
    </span>
  );
}
