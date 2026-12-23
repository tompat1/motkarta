/** Display-only venue pricing. Never feeds quality or ranking scores. */
export function priceDisplay(value?: string): { symbol: string; amount?: string } | null {
  const raw = value?.trim() ?? '';
  if (/^\${1,4}$/.test(raw)) return { symbol: raw };
  const match = raw.match(/^(\d{2,4})(?:\s*[-–]\s*(\d{2,4}))?(?:\s*(?:SEK|kr))?$/i);
  if (!match) return null;
  const low = Number(match[1]), high = Number(match[2] ?? match[1]);
  if (low <= 0 || high < low) return null;
  const average = (low + high) / 2;
  const tier = average < 150 ? 1 : average <= 350 ? 2 : average <= 750 ? 3 : 4;
  return { symbol: '$'.repeat(tier), amount: `${raw.replace(/\s*(?:SEK|kr)$/i, '')} SEK` };
}

/** A stored 1–4 price level (admin-entered or sourced), or null when unknown. */
export function knownPriceLevel(level: unknown): 1 | 2 | 3 | 4 | null {
  return level === 1 || level === 2 || level === 3 || level === 4 ? level : null;
}

/**
 * The price a visitor sees: observed price text first, then a stored price level.
 * Unknown stays unknown; the scorer's compatibility default is never shown.
 */
export function placePriceDisplay(place: { priceSEK?: string; sourcePriceLevel?: number | null }): { symbol: string; amount?: string } | null {
  const fromText = priceDisplay(place.priceSEK);
  if (fromText) return fromText;
  const level = knownPriceLevel(place.sourcePriceLevel);
  return level ? { symbol: '$'.repeat(level) } : null;
}
