/*
 * Constants.
 */

const SETTLE_MS = 5000;
const READER_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/*
 * Helpers.
 */

/** @sideEffect Scrolls a fragment below sticky chrome without adding motion. */
export function scrollToFragment(target: HTMLElement): void {
  target.scrollIntoView({block: 'start', behavior: 'instant'});
}

/**
 * Holds a fragment's position while earlier cells settle, until the reader moves or layout stays still.
 * @sideEffect Observes layout and scrolls by shifts above the target.
 */
export function holdInPlace(article: HTMLElement, target: HTMLElement): () => void {
  const view = article.ownerDocument.defaultView;
  if (view === null) {
    return holdNothing;
  }
  const top = target.getBoundingClientRect().top;
  const moves = new AbortController();
  const settling = {timer: 0};
  const observer = new ResizeObserver(() => {
    const current = target.isConnected ? target : article.ownerDocument.getElementById(target.id);
    if (current === null) {
      release();
      return;
    }
    const shift = current.getBoundingClientRect().top - top;
    if (shift !== 0) {
      // WebKit sends an options object's scroll to the page's top, so this takes plain offsets.
      view.scrollTo(0, view.scrollY + shift);
    }
    view.clearTimeout(settling.timer);
    settling.timer = view.setTimeout(release, SETTLE_MS);
  });
  function release(): void {
    moves.abort();
    observer.disconnect();
    view?.clearTimeout(settling.timer);
  }
  observer.observe(article);
  for (const move of READER_MOVES) {
    view.addEventListener(move, release, {capture: true, passive: true, signal: moves.signal});
  }
  return release;
}

function holdNothing(): void {}
