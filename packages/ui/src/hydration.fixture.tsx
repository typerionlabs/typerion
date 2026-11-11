import {act} from 'react';
import type {ReactElement} from 'react';
import {hydrateRoot} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {onTestFinished} from 'vitest';

import {EARLY_INPUT_SCRIPT} from '#/earlyInput.ts';

/*
 * Types.
 */

/** A listener as `addEventListener` took it, so the same call can remove it. */
type Registered = Parameters<Document['addEventListener']>;

/*
 * Helpers.
 */

/**
 * Puts the server's markup for `page` on the page under `EARLY_INPUT_SCRIPT`, as a reader meets it
 * before the page's code loads. `hydrate` then lets React take it over and waits for its effects.
 * The test's end undoes it all, the script's listeners and records too, so the next test starts clean.
 * @sideEffect Adds the head script and the markup to the document until the test ends.
 */
export function renderOnServer(page: ReactElement): {
  container: HTMLElement;
  hydrate: () => Promise<void>;
} {
  const headScript = document.createElement('script');
  headScript.textContent = EARLY_INPUT_SCRIPT;
  const removeScriptEffects = runCapturingEffects(() => document.head.append(headScript));
  const container = document.createElement('div');
  container.innerHTML = renderToString(page);
  document.body.append(container);
  const roots: {unmount: () => void}[] = [];
  onTestFinished(async () => {
    await act(async () => {
      for (const root of roots) {
        root.unmount();
      }
    });
    container.remove();
    headScript.remove();
    removeScriptEffects();
  });
  return {
    container,
    hydrate: async () => {
      roots.push(await act(async () => hydrateRoot(container, page)));
    }
  };
}

/** The one element in `container` matching `selector`, or a failure saying the server drew none. */
export function queryServerElement<Found extends Element>(container: HTMLElement, selector: string): Found {
  const found = container.querySelector<Found>(selector);
  if (found === null) {
    throw new Error(`The server rendered no "${selector}".`);
  }
  return found;
}

/**
 * Runs `run`, which may register document listeners and add keys to `window`, and returns what removes
 * them. An inline script runs as it's appended, so capturing around the append catches all it does.
 * @sideEffect Runs `run`, and stands in for `document.addEventListener` while it does.
 */
function runCapturingEffects(run: () => void): () => void {
  const registered: Registered[] = [];
  const windowKeys = new Set(Object.keys(window));
  const addEventListener = document.addEventListener.bind(document);
  Object.defineProperty(document, 'addEventListener', {
    configurable: true,
    value: (...args: Registered) => {
      registered.push(args);
      addEventListener(...args);
    }
  });
  try {
    run();
  } finally {
    delete (document as Partial<Pick<Document, 'addEventListener'>>).addEventListener;
  }
  const addedKeys = Object.keys(window).filter(key => !windowKeys.has(key));
  return () => {
    for (const [type, listener, options] of registered) {
      document.removeEventListener(type, listener, options);
    }
    for (const key of addedKeys) {
      delete (window as unknown as Record<string, unknown>)[key];
    }
  };
}
