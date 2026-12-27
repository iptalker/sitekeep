/**
 * Нормовед.Среда brand: the Normoved H-mark (docs/brand of the product) and the wordmark
 * «Нормовед.Среда». On dark surfaces (the top bar and the sign-in showcase) the mark uses the
 * light/white tile variant; on light surfaces it uses the blue tile with the white H.
 */
export function BrandMark({ size = 28, onDark = false }: { size?: number; onDark?: boolean }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      {onDark && <rect width="64" height="64" fill="#ffffff" />}
      <rect width="64" height="64" rx="12" fill="#1d4ed8" />
      <rect x="16" y="9" width="8" height="46" fill="#ffffff" />
      <rect x="40" y="9" width="8" height="46" fill="#ffffff" />
      <rect x="24" y="28" width="16" height="8" fill="#ffffff" />
      <rect x="30" y="9" width="4" height="46" fill="#1d4ed8" />
    </svg>
  );
}

// The product name is not translated.
const WORD_FIRST = "Нормовед.";
const WORD_LAST = "Среда";

/** «Нормовед.Среда» wordmark: the first part in the text colour (white on dark), «Среда» in gold. */
export function BrandName({ edition }: { edition?: string }) {
  return (
    <span className="brand-name">
      <span className="brand-name-main">{WORD_FIRST}</span>
      <span className="brand-name-tail">{WORD_LAST}</span>
      {edition && <span className="brand-edition">{edition}</span>}
    </span>
  );
}
