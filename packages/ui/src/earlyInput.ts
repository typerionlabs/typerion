/*
 * Hydration resets a native control to its rendered value, losing what a reader chose before the page's
 * code loaded, and a button pressed then has no handler to reach. A head script records each such
 * change and press, and the control adopts it on hydrating.
 */

import {useEffect, useEffectEvent} from 'react';

/*
 * Constants.
 */

const EARLY_INPUT_KEY = '__typerionEarlyInput';

/** Where the page keeps what its code has taken over, on `window`, which the head script then leaves be. */
const HYDRATED_KEY = '__typerionHydratedInputs';

/** On a button whose presses before hydration the head script records, by the button's id. */
export const EARLY_PRESS_ATTRIBUTE = 'data-early-press';

/** The script for the page's `<head>`. It's inline so it runs before the first control can take input. */
export const EARLY_INPUT_SCRIPT = `(${installEarlyInputCapture.toString()})(${JSON.stringify(EARLY_INPUT_KEY)}, ${JSON.stringify(HYDRATED_KEY)}, ${JSON.stringify(EARLY_PRESS_ATTRIBUTE)});`;

/*
 * Helpers.
 */

/**
 * Hands `adopt` what the reader gave the control `key` names before the page's code loaded: a field's
 * or a menu's value by its id, a radio group's value by its `name`, a checkbox's `'true'` or `'false'`
 * by its id, and the time of a button's first press by its id.
 * @sideEffect Forgets the recorded value once adopted, and marks the control taken over.
 */
export function useEarlyInput(key: string, adopt: (value: string) => void): void {
  const onEarlyInput = useEffectEvent(adopt);
  useEffect(() => {
    const value = takeEarlyInput(key);
    if (value !== undefined) {
      onEarlyInput(value);
    }
  }, [key]);
}

/**
 * The value recorded for `key`, once. From here the control is the page code's, so the head script
 * records it no more.
 * @sideEffect Forgets the value it returns, and marks the control taken over.
 */
export function takeEarlyInput(key: string): string | undefined {
  const pageWindow = window as unknown as Record<string, Record<string, string | true> | undefined>;
  const hydrated = pageWindow[HYDRATED_KEY];
  if (hydrated !== undefined) {
    hydrated[key] = true;
  }
  const recorded = pageWindow[EARLY_INPUT_KEY];
  const value = recorded?.[key];
  if (recorded !== undefined) {
    delete recorded[key];
  }
  return typeof value === 'string' ? value : undefined;
}

/**
 * Listens to `input` and not `change`: a `change` that fires during hydration comes after React has reset
 * the control, and would record the rendered value over the reader's. A slider moved before its code
 * takes it drops its value text, which still names where it was, until the code writes the new one. A
 * button keeps its first press's time, so a press its code hears before adopting that one never hides it.
 * Self-contained, since the head script embeds its source.
 * @sideEffect Writes two records on `window` and registers document listeners.
 */
function installEarlyInputCapture(key: string, hydratedKey: string, pressAttribute: string): void {
  const recorded: Record<string, string> = {};
  const hydrated: Record<string, true> = {};
  (window as unknown as Record<string, unknown>)[key] = recorded;
  (window as unknown as Record<string, unknown>)[hydratedKey] = hydrated;
  const record = (recordKey: string, value: string): void => {
    if (recordKey !== '' && hydrated[recordKey] !== true) {
      recorded[recordKey] = value;
    }
  };
  document.addEventListener(
    'input',
    event => {
      const target = event.target;
      if (target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) {
        record(target.id, target.value);
      }
      if (!(target instanceof HTMLInputElement)) {
        return;
      }
      if (target.type === 'radio') {
        record(target.name, target.value);
        return;
      }
      record(target.id, target.type === 'checkbox' ? String(target.checked) : target.value);
      if (target.type === 'range' && hydrated[target.id] !== true) {
        target.removeAttribute('aria-valuetext');
      }
    },
    true
  );
  document.addEventListener(
    'click',
    event => {
      const button =
        event.target instanceof Element ? event.target.closest(`button[${pressAttribute}]`) : null;
      if (button !== null && recorded[button.id] === undefined) {
        record(button.id, String(event.timeStamp));
      }
    },
    true
  );
}
