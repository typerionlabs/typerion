/*
 * Hydration resets a native control to its rendered value, losing what a reader chose before the page's
 * code loaded, and a button pressed then has no handler to reach. A head script records each such
 * change and press, and the control adopts it on hydrating.
 */

import {useEffect, useEffectEvent} from 'react';

import type {ControlAvailability} from '#/types/controls.ts';

/*
 * Constants.
 */

const EARLY_INPUT_KEY = '__typerionEarlyInput';

/** Where the page keeps what its code has taken over, on `window`, which the head script then leaves be. */
const HYDRATED_KEY = '__typerionHydratedInputs';

/** On a button whose presses before hydration the head script records, by the button's id. */
export const EARLY_PRESS_ATTRIBUTE = 'data-early-press';

/** A native range touch stays identifiable across hydration until its real release. */
export const EARLY_RANGE_TOUCH_ATTRIBUTE = 'data-early-range-touch';

/** The script for the page's `<head>`. It's inline so it runs before the first control can take input. */
export const EARLY_INPUT_SCRIPT = `(${installEarlyInputCapture.toString()})(${JSON.stringify(EARLY_INPUT_KEY)}, ${JSON.stringify(HYDRATED_KEY)}, ${JSON.stringify(EARLY_PRESS_ATTRIBUTE)}, ${JSON.stringify(EARLY_RANGE_TOUCH_ATTRIBUTE)});`;

/*
 * Hooks.
 */

/**
 * Hands `adopt` what the reader gave the control `key` names before the page's code loaded: a field's
 * or a menu's value by its id, a radio group's value by its `name`, a checkbox's `'true'` or `'false'`
 * by its id, and the time of a button's first press by its id.
 * Disabled controls consume the move without adopting it, so enabling one cannot replay an old move.
 * @sideEffect Consumes recorded input and marks the control hydrated.
 */
export function useEarlyInput(
  key: string,
  adopt: (value: string) => void,
  availability: ControlAvailability = 'enabled'
): void {
  const onEarlyInput = useEffectEvent((value: string) => {
    if (availability === 'enabled') {
      adopt(value);
    }
  });
  useEffect(() => {
    const value = takeEarlyInput(key);
    if (value !== undefined) {
      onEarlyInput(value);
    }
  }, [key]);
}

/*
 * Helpers.
 */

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
function installEarlyInputCapture(
  key: string,
  hydratedKey: string,
  pressAttribute: string,
  rangeTouchAttribute: string
): void {
  // Hydration can execute the head script again. Keep the original record and listeners.
  if (Object.hasOwn(window, key)) {
    return;
  }
  const recorded: Record<string, string> = {};
  const hydrated: Record<string, true> = {};
  const heldTouches = new WeakMap<HTMLInputElement, Set<number>>();
  (window as unknown as Record<string, unknown>)[key] = recorded;
  (window as unknown as Record<string, unknown>)[hydratedKey] = hydrated;
  const record = (recordKey: string, value: string): void => {
    if (recordKey !== '' && hydrated[recordKey] !== true) {
      recorded[recordKey] = value;
    }
  };
  const checkIsValueField = (
    target: EventTarget | null
  ): target is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement;
  const recordInput = (input: HTMLInputElement): void => {
    const recordKey = input.type === 'radio' ? input.name : input.id;
    record(recordKey, input.type === 'checkbox' ? String(input.checked) : input.value);
    if (input.type === 'range' && hydrated[input.id] !== true) {
      input.removeAttribute('aria-valuetext');
    }
  };
  const trackRangeTouch = (touch: Touch): void => {
    const input = touch.target;
    if (
      !(input instanceof HTMLInputElement) ||
      input.type !== 'range' ||
      input.id === '' ||
      input.matches(':disabled') ||
      hydrated[input.id] === true
    ) {
      return;
    }
    let held = heldTouches.get(input);
    if (held === undefined) {
      held = new Set();
      heldTouches.set(input, held);
    }
    held.add(touch.identifier);
    input.setAttribute(rangeTouchAttribute, '');
  };
  const releaseRangeTouches = (event: TouchEvent): void => {
    for (const touch of event.changedTouches) {
      const input = touch.target;
      if (!(input instanceof HTMLInputElement)) {
        continue;
      }
      const held = heldTouches.get(input);
      held?.delete(touch.identifier);
      if (held?.size === 0) {
        heldTouches.delete(input);
        input.removeAttribute(rangeTouchAttribute);
      }
    }
  };
  document.addEventListener(
    'input',
    event => {
      const target = event.target;
      if (!checkIsValueField(target) || target.matches(':disabled')) {
        return;
      }
      if (target instanceof HTMLInputElement) {
        recordInput(target);
      } else {
        record(target.id, target.value);
      }
    },
    true
  );
  document.addEventListener(
    'click',
    event => {
      const button =
        event.target instanceof Element ? event.target.closest(`button[${pressAttribute}]`) : null;
      if (button !== null && !button.matches(':disabled')) {
        if (hydrated[button.id] !== true && button instanceof HTMLButtonElement && button.type === 'submit') {
          event.preventDefault();
        }
        if (recorded[button.id] === undefined) {
          record(button.id, String(event.timeStamp));
        }
      }
    },
    true
  );
  document.addEventListener(
    'touchstart',
    event => {
      for (const touch of event.changedTouches) {
        trackRangeTouch(touch);
      }
    },
    {capture: true, passive: true}
  );
  document.addEventListener('touchend', releaseRangeTouches, {capture: true, passive: true});
  document.addEventListener('touchcancel', releaseRangeTouches, {capture: true, passive: true});
}
