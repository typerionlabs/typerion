import {act} from 'react';
import type {ReactElement} from 'react';
import {hydrateRoot} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {onTestFinished} from 'vitest';

import {EARLY_INPUT_SCRIPT} from '#/earlyInput.ts';

/*
 * Helpers.
 */

/**
 * Puts the server's markup for `page` on the page under `EARLY_INPUT_SCRIPT`, as a reader meets it
 * before the page's code loads. `hydrate` then lets React take it over and waits for its effects.
 * @sideEffect Adds the head script and the markup to the document, and removes the markup after the test.
 */
export function renderOnServer(page: ReactElement): {
  container: HTMLElement;
  hydrate: () => Promise<void>;
} {
  const headScript = document.createElement('script');
  headScript.textContent = EARLY_INPUT_SCRIPT;
  document.head.append(headScript);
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
