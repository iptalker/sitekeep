/**
 * Нормовед.Среда brand: the Normoved H-mark (docs/brand of the product) and the wordmark
 * «Нормовед.Среда». The blue rounded tile has transparent corners on every surface; the white H
 * stays visible on the dark top bar and on the light sign-in card alike.
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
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
