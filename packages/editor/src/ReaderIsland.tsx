import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import type {ComponentProps} from 'react';
import type {Root} from 'react-dom/client';

import type {NotebookReader} from '#/NotebookReader.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** What a reader island shows: the props of the reader that paints and later runs it. */
export type ReaderIslandReader = ComponentProps<typeof NotebookReader>;

/** Where an island is on its way to live: waiting for a reason, loading its code, live, or gone. */
type IslandState =
  | {readonly phase: 'waiting' | 'loading' | 'stopped'}
  | {readonly phase: 'live'; readonly root: Root};

/*
 * Constants.
 */

/** What a person does to a control or the island before reaching for it, each a reason to start now. */
const INTENT_EVENTS = ['pointerdown', 'touchstart', 'focusin', 'keydown'] as const;

/** A mouse over the island is a person about to use it. Fetching then hides most of the wait. */
const HOVER_EVENT = 'pointerover';

/** How long an idle page may defer the island past its first paint before it starts anyway. */
const IDLE_TIMEOUT_MS = 2000;

/** Where a browser has no idle callback, the wait after the page's load before the island starts. */
const IDLE_FALLBACK_MS = 300;

/** Marks each island's ids, so two islands and their host page never share one. */
const ISLAND_ID_PREFIX = 'reader-island-';

/*
 * Components.
 */

/**
 * A notebook a host page shows in read mode, painted from its server's markup and live once the page is
 * idle after its first paint or a person reaches for it. Its own React root takes over the painted
 * markup, so the host's renders never touch it. A control moved before then keeps its value, through the
 * page's `EARLY_INPUT_SCRIPT`. The island keeps the markup and `reader` it mounted with: give it a new
 * `key` to show another notebook. `id` names the island on its page.
 *
 * `html` is what `paintReaderIsland` painted for that `id` and `reader`. The server's render needs it.
 * A page hydrating that render leaves it out, and the island adopts the markup already in place, so the
 * page carries it once. A render with no server paint beneath it, such as after a client-side
 * navigation, needs it again, and throws without it.
 */
export function ReaderIsland({
  id,
  html,
  reader
}: {
  readonly id: string;
  readonly html?: string;
  readonly reader: ReaderIslandReader;
}) {
  const isPainted = useSyncExternalStore(subscribeToNothing, readIsPaintedOnClient, readIsPaintedOnServer);
  const [mounted] = useState(() => ({id, html: html ?? readPaintedMarkup(id, isPainted), reader}));
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      throw new Error('A reader island rendered without its container.');
    }
    return startIslandWhenWanted(container, mounted.id, mounted.reader);
  }, [mounted]);
  return (
    <div
      ref={containerRef}
      className={island}
      data-reader-island={mounted.id}
      // The island's own root owns everything inside, which this page's tree never renders.
      dangerouslySetInnerHTML={{__html: mounted.html}}
      suppressHydrationWarning
    />
  );
}

/*
 * Styles.
 */

/** The island adds no box of its own, so the notebook lays out as the host page's own child. */
const island = css({display: 'contents'});

/*
 * Helpers.
 */

/**
 * The markup the server painted for the island `id`, which a hydrating page adopts in place of `html`.
 * @throws When no server painted it, or its page holds no single island of that `id`.
 */
function readPaintedMarkup(id: string, isPainted: boolean): string {
  const islands =
    isPainted && typeof document !== 'undefined'
      ? document.querySelectorAll(`[data-reader-island="${CSS.escape(id)}"]`)
      : [];
  const [painted, ...others] = islands;
  if (painted === undefined || others.length > 0) {
    throw new Error(
      `Reader island "${id}" has no server paint to adopt here. Pass the \`html\` paintReaderIsland painted for it.`
    );
  }
  return painted.innerHTML;
}

/** Whether the island is painted never changes, so there is nothing to subscribe to. */
function subscribeToNothing(): () => void {
  return () => undefined;
}

/** A client render, outside hydration, has no server markup beneath it. */
function readIsPaintedOnClient(): boolean {
  return false;
}

/** The server's render and the client's hydration of it share this answer. */
function readIsPaintedOnServer(): boolean {
  return true;
}

/** The prefix of every id inside the island `id` names, the same on the server and the client. */
export function computeIslandIdPrefix(id: string): string {
  return `${ISLAND_ID_PREFIX}${id}-`;
}

/**
 * Starts the island on the first intent inside it, or once the page is idle after loading, whichever
 * comes first. A focus already inside it, from a person who tabbed in before the page's code loaded,
 * starts it at once.
 * @returns What stops the island, or the wait for it.
 * @sideEffect Listens on the container and the window, and later loads and hydrates the island.
 */
function startIslandWhenWanted(container: HTMLElement, id: string, reader: ReaderIslandReader): () => void {
  const waiting = new AbortController();
  // `let` because the island moves through its phases as its triggers, its code and its host arrive.
  let state: IslandState = {phase: 'waiting'};
  const start = (): void => {
    if (state.phase !== 'waiting') {
      return;
    }
    state = {phase: 'loading'};
    waiting.abort();
    void import('#/readerIslandRoot.tsx').then(({hydrateReaderIsland}) => {
      if (state.phase === 'loading') {
        state = {phase: 'live', root: hydrateReaderIsland(container, computeIslandIdPrefix(id), reader)};
      }
    });
  };
  const stop = (): void => {
    waiting.abort();
    if (state.phase === 'live') {
      // React refuses to unmount one root while another is committing, as the host is now.
      const {root} = state;
      queueMicrotask(() => root.unmount());
    }
    state = {phase: 'stopped'};
  };
  if (container.contains(container.ownerDocument.activeElement)) {
    start();
    return stop;
  }
  for (const type of INTENT_EVENTS) {
    container.addEventListener(type, start, {capture: true, passive: true, signal: waiting.signal});
  }
  container.addEventListener(HOVER_EVENT, start, {passive: true, signal: waiting.signal});
  startWhenIdle(container.ownerDocument, start, waiting.signal);
  return stop;
}

/** @sideEffect Calls `start` once the page has loaded and its main thread is idle. */
function startWhenIdle(document: Document, start: () => void, signal: AbortSignal): void {
  const view = document.defaultView;
  if (view === null) {
    return;
  }
  const whenIdle = (): void => {
    if (typeof view.requestIdleCallback === 'function') {
      const idle = view.requestIdleCallback(start, {timeout: IDLE_TIMEOUT_MS});
      signal.addEventListener('abort', () => view.cancelIdleCallback(idle), {once: true});
      return;
    }
    const timer = view.setTimeout(start, IDLE_FALLBACK_MS);
    signal.addEventListener('abort', () => view.clearTimeout(timer), {once: true});
  };
  if (document.readyState === 'complete') {
    whenIdle();
    return;
  }
  view.addEventListener('load', whenIdle, {once: true, signal});
}
