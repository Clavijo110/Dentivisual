/** Iconos propios (lucide no incluye un diente). Misma convención: trazo, 24×24, `currentColor`. */
export function ToothIcon({ size = 18, strokeWidth = 1.6 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7.2 3.5c-2.4 0-4 1.8-4 4.4 0 2.2.9 3.6 1.4 5.7.4 1.8.7 6.9 2.3 6.9 1.4 0 1.3-3.4 2.4-3.4h.1c1.1 0 1 3.4 2.4 3.4 1.6 0 1.9-5.1 2.3-6.9.5-2.1 1.4-3.5 1.4-5.7 0-2.6-1.6-4.4-4-4.4-1.2 0-1.9.7-2.9.7s-1.7-.7-2.9-.7z" transform="translate(1.2 0)" />
    </svg>
  );
}
