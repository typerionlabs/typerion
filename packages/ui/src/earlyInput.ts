/*
 * Hydration resets a native control to its rendered value, losing what a reader chose before the page's
 * code loaded. A head script records each such change by id, and the control adopts it on hydrating.
 */

import {useEffect, useEffectEvent} from 'react';

/*
 * Constants.
 */

const EARLY_INPUT_KEY = '__typerionEarlyInput';

/** The script for the page's `<head>`. It's inline so it runs before the first control can take input. */
export const EARLY_INPUT_SCRIPT = `(${installEarlyInputCapture.toString()})(${JSON.stringify(EARLY_INPUT_KEY)});`;

/*
 * Helpers.
 */

/**
 * Hands `adopt` the value the reader gave the control with `id` before the page's code loaded.
 * @sideEffect Forgets the recorded value once adopted.
 */
export function useEarlyInput(id: string, adopt: (value: string) => void): void {
  const onEarlyInput = useEffectEvent(adopt);
  useEffect(() => {
    const value = takeEarlyInput(id);
    if (value !== undefined) {
      onEarlyInput(value);
    }
  }, [id]);
}

/**
 * Listens to `input` and not `change`: a `change` that fires during hydration comes after React has reset
 * the control, and would record the rendered value over the reader's. Self-contained, since the head
 * script embeds its source.
 * @sideEffect Writes a record on `window` and registers a document listener.
 */
function installEarlyInputCapture(key: string): void {
  const recorded: Record<string, string> = {};
  (window as unknown as Record<string, unknown>)[key] = recorded;
  document.addEventListener(
    'input',
    event => {
      const target = event.target;
      if ((target instanceof HTMLInputElement || target instanceof HTMLSelectElement) && target.id !== '') {
        recorded[target.id] = target.value;
      }
    },
    true
  );
}

/** @sideEffect Forgets the value it returns. */
function takeEarlyInput(id: string): string | undefined {
  const recorded = (window as unknown as Record<string, Record<string, string> | undefined>)[EARLY_INPUT_KEY];
  const value = recorded?.[id];
  if (recorded !== undefined) {
    delete recorded[id];
  }
  return value;
}
