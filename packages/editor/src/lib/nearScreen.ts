/*
 * Constants.
 */

/** Starts work before the next cell enters its document's viewport. */
const NEAR_SCREEN_MARGIN = '400px';

/*
 * Helpers.
 */

/**
 * Reports each observed element once, including within an embedded document.
 * @sideEffect Creates an observer. Its owner observes elements and disconnects it on cleanup.
 */
export function createNearScreenObserver(
  root: Document,
  onReach: (element: Element) => void
): IntersectionObserver {
  const observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          observer.unobserve(entry.target);
          onReach(entry.target);
        }
      }
    },
    {root, rootMargin: NEAR_SCREEN_MARGIN}
  );
  return observer;
}
