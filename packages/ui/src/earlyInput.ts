/*
 * Hydration resets a native control to its rendered value, losing what a reader chose before the page's
 * code loaded, and a button pressed then has no handler to reach. A head script records each such
 * change and press, and the control adopts it on hydrating.
 */

import {useEffect, useEffectEvent} from 'react';

import type {ControlAvailability} from '#/types/controls.ts';

/*
 * Types.
 */

export type EarlyPressModality = 'pointer' | 'keyboard';

type EarlyPress = {pressedAt: string; modality: EarlyPressModality};

/*
 * Constants.
 */

const EARLY_INPUT_KEY = '__typerionEarlyInput';
const EARLY_PRESS_MODALITY_KEY = '__typerionEarlyPressModalities';
const EARLY_VALUE_COMMIT_KEY = '__typerionEarlyValueCommits';

/** The live DOM controls the head script leaves alone. Repainted controls can reuse their ids. */
const HYDRATED_KEY = '__typerionHydratedInputs';

/** On a button whose presses before hydration the head script records, by the button's id. */
export const EARLY_PRESS_ATTRIBUTE = 'data-early-press';

/** A native range touch stays identifiable across hydration until its real release. */
export const EARLY_RANGE_TOUCH_ATTRIBUTE = 'data-early-range-touch';

/** A numeric field whose Enter commits must survive hydration, including while it retains focus. */
export const EARLY_VALUE_COMMIT_ATTRIBUTE = 'data-early-value-commit';

/** The script for the page's `<head>`. It's inline so it runs before the first control can take input. */
export const EARLY_INPUT_SCRIPT = `(${installEarlyInputCapture.toString()})(${JSON.stringify(EARLY_INPUT_KEY)}, ${JSON.stringify(HYDRATED_KEY)}, ${JSON.stringify(EARLY_PRESS_ATTRIBUTE)}, ${JSON.stringify(EARLY_RANGE_TOUCH_ATTRIBUTE)}, ${JSON.stringify(EARLY_PRESS_MODALITY_KEY)}, ${JSON.stringify(EARLY_VALUE_COMMIT_KEY)}, ${JSON.stringify(EARLY_VALUE_COMMIT_ATTRIBUTE)});`;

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
    if (availability === 'disabled') {
      takeEarlyValueCommit(key);
      return;
    }
    adopt(value);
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
  const pageWindow = window as unknown as Record<string, unknown>;
  const hydrated = pageWindow[HYDRATED_KEY] as WeakSet<Element> | undefined;
  const control = document.getElementById(key);
  if (control !== null) {
    hydrated?.add(control);
  } else {
    for (const radio of document.getElementsByName(key)) {
      hydrated?.add(radio);
    }
  }
  const recorded = pageWindow[EARLY_INPUT_KEY] as Record<string, string> | undefined;
  const value = recorded?.[key];
  if (recorded !== undefined) {
    delete recorded[key];
  }
  return typeof value === 'string' ? value : undefined;
}

/**
 * A replayed `.click()` otherwise looks like assistive input to React Aria.
 * @sideEffect Consumes the original press's input mode.
 */
export function takeEarlyPressModality(key: string, pressedAt: string): EarlyPressModality | undefined {
  const pageWindow = window as unknown as Record<string, Record<string, EarlyPress> | undefined>;
  const presses = pageWindow[EARLY_PRESS_MODALITY_KEY];
  const press = presses?.[key];
  const modality = press?.pressedAt === pressedAt ? press.modality : undefined;
  if (presses !== undefined) {
    delete presses[key];
  }
  return modality;
}

/** The last numeric Enter before hydration, consumed separately from any subsequent unfinished text. */
export function takeEarlyValueCommit(key: string): string | undefined {
  const pageWindow = window as unknown as Record<string, Record<string, string> | undefined>;
  const commits = pageWindow[EARLY_VALUE_COMMIT_KEY];
  const value = commits?.[key];
  if (commits !== undefined) {
    delete commits[key];
  }
  return value;
}

/**
 * Listens to `input` and not `change`: a `change` that fires during hydration comes after React has reset
 * the control, and would record the rendered value over the reader's. A slider moved before its code
 * takes it drops its value text, which still names where it was, until the code writes the new one. A
 * button keeps its first press's time, so a press its code hears before adopting that one never hides it.
 * Self-contained, since the head script embeds its source.
 * @sideEffect Writes input records on `window` and registers document listeners.
 */
function installEarlyInputCapture(
  key: string,
  hydratedKey: string,
  pressAttribute: string,
  rangeTouchAttribute: string,
  modalityKey: string,
  valueCommitKey: string,
  valueCommitAttribute: string
): void {
  // Hydration can execute the head script again. Keep the original record and listeners.
  if (Object.hasOwn(window, key)) {
    return;
  }
  const recorded: Record<string, string> = {};
  const hydrated = new WeakSet<Element>();
  const presses: Record<string, EarlyPress> = {};
  const valueCommits: Record<string, string> = {};
  const keyboardPresses = new WeakSet<Element>();
  const heldTouches = new WeakMap<HTMLInputElement, Set<number>>();
  (window as unknown as Record<string, unknown>)[key] = recorded;
  (window as unknown as Record<string, unknown>)[hydratedKey] = hydrated;
  (window as unknown as Record<string, unknown>)[modalityKey] = presses;
  (window as unknown as Record<string, unknown>)[valueCommitKey] = valueCommits;
  const record = (control: Element, recordKey: string, value: string): void => {
    if (recordKey !== '' && !hydrated.has(control)) {
      recorded[recordKey] = value;
    }
  };
  const findButton = (target: EventTarget | null): HTMLButtonElement | undefined => {
    if (!(target instanceof Element)) {
      return undefined;
    }
    return target.closest<HTMLButtonElement>(`button[${pressAttribute}]`) ?? undefined;
  };
  const findValueCommitInput = (target: EventTarget | null): HTMLInputElement | undefined => {
    if (
      !(target instanceof HTMLInputElement) ||
      target.id === '' ||
      !target.hasAttribute(valueCommitAttribute) ||
      target.matches(':disabled') ||
      hydrated.has(target)
    ) {
      return undefined;
    }
    return target;
  };
  const checkIsValueField = (
    target: EventTarget | null
  ): target is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement;
  const recordInput = (input: HTMLInputElement): void => {
    const recordKey = input.type === 'radio' ? input.name : input.id;
    record(input, recordKey, input.type === 'checkbox' ? String(input.checked) : input.value);
    if (input.type === 'range' && !hydrated.has(input)) {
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
      hydrated.has(input)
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
        record(target, target.id, target.value);
      }
    },
    true
  );
  document.addEventListener(
    'keydown',
    event => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      const input = findValueCommitInput(event.target);
      if (event.key === 'Enter' && input !== undefined) {
        recordInput(input);
        valueCommits[input.id] = input.value;
        event.preventDefault();
        return;
      }
      const button = findButton(event.target);
      if (button !== undefined && !button.matches(':disabled')) {
        keyboardPresses.add(button);
      }
    },
    true
  );
  document.addEventListener(
    'focusout',
    event => {
      if (event.target instanceof Element) {
        keyboardPresses.delete(event.target);
      }
    },
    true
  );
  document.addEventListener(
    'click',
    event => {
      const button = findButton(event.target);
      if (button === undefined) {
        return;
      }
      const hasKeyboardPress = keyboardPresses.delete(button);
      if (button.matches(':disabled') || hydrated.has(button)) {
        return;
      }
      if (button.type === 'submit') {
        event.preventDefault();
      }
      if (recorded[button.id] !== undefined) {
        return;
      }
      const pressedAt = String(event.timeStamp);
      record(button, button.id, pressedAt);
      if (event.detail > 0 || hasKeyboardPress) {
        presses[button.id] = {pressedAt, modality: event.detail > 0 ? 'pointer' : 'keyboard'};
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
