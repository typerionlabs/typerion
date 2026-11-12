/*
 * Constants.
 */

/** Marks a part of the notebook a person can type or edit in. */
const TYPING_REGION_ATTRIBUTE = 'data-typing-region';

/** Spread on an element to mark it as a typing region. */
export const TYPING_REGION = {[TYPING_REGION_ATTRIBUTE]: ''} as const;

/*
 * Helpers.
 */

/**
 * Makes every typing region in `root` inert at once, so nothing more is typed into a notebook that can't
 * be kept. It answers whether focus was in one, which the caller then moves, so it never falls to `body`.
 * @sideEffect Sets `inert` on `root`'s typing regions.
 * @throws When `root` holds no typing region, since a hold over nothing would hide the failure.
 */
export function holdTyping(root: HTMLElement): 'focus-held' | 'focus-elsewhere' {
  const regions = [...root.querySelectorAll<HTMLElement>(`[${TYPING_REGION_ATTRIBUTE}]`)];
  if (regions.length === 0) {
    throw new Error('The notebook has no typing region to hold.');
  }
  const active = root.ownerDocument.activeElement;
  const isFocusHeld = regions.some(region => region.contains(active));
  for (const region of regions) {
    region.inert = true;
  }
  return isFocusHeld ? 'focus-held' : 'focus-elsewhere';
}
