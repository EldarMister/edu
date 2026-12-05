type BrandLogoProps = {
  className?: string;
  size?: 'header' | 'login';
};

/**
 * The edupos wordmark (public/brand): dark letters on the light theme, light letters on the dark one.
 * Both are in the page; theme.css shows the one that fits.
 */
export function BrandLogo({ className = '', size = 'header' }: BrandLogoProps) {
  const sizeClass = size === 'login' ? 'h-11' : 'h-7';
  const image = `brand-logo ${sizeClass} w-auto select-none`;
  return (
    <span className={`inline-flex shrink-0 ${className}`} role="img" aria-label="edupos">
      <img src="/brand/edupos-wordmark-light.svg" alt="" draggable={false} className={`${image} brand-logo--light`} />
      <img src="/brand/edupos-wordmark-dark.svg" alt="" draggable={false} className={`${image} brand-logo--dark`} />
    </span>
  );
}
