/*
 * A picker heavy enough to load apart from the page, such as a color's or a date's. Its field shows the
 * value at once, as the server rendered it, and becomes the picker in the same box once it nears the
 * screen after hydration, so nothing moves. A press on its button before then opens the picker once it
 * has loaded. A disabled field still wakes, disabled, and a press made before it was disabled never
 * opens it.
 */

import {startTransition, useRef, useState} from 'react';
import type {PointerEvent} from 'react';

import {EARLY_PRESS_ATTRIBUTE, useEarlyInput} from '#/earlyInput.ts';
import {useLazyPart} from '#/lazyPart.ts';
import type {LazyPart} from '#/lazyPart.ts';
import {useWhenNearScreen} from '#/nearScreen.ts';
import type {ControlAvailability} from '#/types/controls.ts';
import {useAvailabilityFence} from '#/useAvailabilityFence.ts';
import {useIsHydrated} from '#/useIsHydrated.ts';

/*
 * Helpers.
 */

/**
 * When a field the server rendered at rest becomes its picker: once it nears the screen after the page
 * hydrates, or at once when the reader presses its button, even before the page's code loaded, given
 * `EARLY_INPUT_SCRIPT`. The resting button is named as the picker's own is, by `name` and the field's
 * label, so a screen reader hears the same name before and after it wakes.
 * @sideEffect Observes the host element's distance from the screen.
 */
export function useLazyPicker<Part>(
  buttonId: string,
  {
    name,
    labelId,
    part,
    availability
  }: {name: string; labelId: string; part: LazyPart<Part>; availability: ControlAvailability}
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const isHydrated = useIsHydrated();
  const isDisabled = availability === 'disabled';
  const [want, setWant] = useState<'none' | 'wanted' | 'failed'>('none');
  const isWanted = want === 'wanted';
  const [isOpenRequested, setIsOpenRequested] = useState(false);
  const [isFocusedAtStart, setIsFocusedAtStart] = useState(false);
  // A failed load drops the ask that started it, so a retry once the field comes back to the screen
  // never opens the picker unasked. A press asks again.
  const {loaded: Picker} = useLazyPart(part, isWanted, () => {
    setWant('failed');
    setIsOpenRequested(false);
    setIsFocusedAtStart(false);
  });
  // An ask made before the field was disabled is dropped, so the picker never opens or takes focus from
  // it once the field is enabled again.
  if (isDisabled && (isOpenRequested || isFocusedAtStart)) {
    setIsOpenRequested(false);
    setIsFocusedAtStart(false);
  }
  // A press begun under one availability never opens the picker under another.
  const fenceRef = useAvailabilityFence(availability);
  // In a transition, so the resting field stays as it is while the picker loads, and the picker takes
  // its place once, when ready, rather than a second resting field in between.
  const wake = (): void => startTransition(() => setWant('wanted'));
  const requestOpen = (): void => {
    if (isDisabled) {
      return;
    }
    setIsOpenRequested(true);
    wake();
  };
  useEarlyInput(buttonId, requestOpen, availability);

  /**
   * A pointer pressing the resting button starts the picker loading at once, and opens it as the press
   * ends on the field, even when the picker has taken the button's place in between, which would lose
   * the button's own click. The field stays as it is until then, since swapping the pressed button would
   * lose the press's end too. A press that leaves the field, or that the browser takes for a scroll,
   * opens nothing, and so does one whose field was disabled before it ended.
   * @sideEffect Starts loading the picker, and listens for the press's end until it comes.
   */
  const startPress = (event: PointerEvent<HTMLButtonElement>): void => {
    if (isDisabled || event.button !== 0) {
      return;
    }
    // A failed load here is the field's own load's to report, which leaves the field at rest.
    part.load().catch(() => undefined);
    const {generation} = fenceRef.current;
    const pressed = event.currentTarget;
    const pressEnd = new AbortController();
    const endPress = (upEvent: Event): void => {
      pressEnd.abort();
      const isOnField =
        upEvent.target === pressed ||
        (upEvent.target instanceof Node && hostRef.current?.contains(upEvent.target) === true);
      if (isOnField && generation === fenceRef.current.generation) {
        requestOpen();
      }
    };
    // On the window for a release on whatever took the button's place, and on the button itself, which
    // a release still reaches once it has left the page.
    window.addEventListener('pointerup', endPress, {signal: pressEnd.signal});
    pressed.addEventListener('pointerup', endPress, {signal: pressEnd.signal});
    window.addEventListener('pointercancel', () => pressEnd.abort(), {signal: pressEnd.signal});
  };

  // After a failed load, only once the field comes back to the screen, so it isn't tried over and over.
  useWhenNearScreen(hostRef, isHydrated && !isWanted, wake, {start: want === 'failed' ? 'onReturn' : 'now'});

  return {
    hostRef,
    /** The picker once it has loaded, which takes the resting field's place. */
    Picker,
    /** Props for the resting field's button, which the picker's own button takes over from. */
    restingButton: {
      id: buttonId,
      type: 'button' as const,
      disabled: isDisabled,
      'aria-label': name,
      'aria-labelledby': `${buttonId} ${labelId}`,
      'aria-haspopup': 'dialog' as const,
      'aria-expanded': 'false' as const,
      [EARLY_PRESS_ATTRIBUTE]: isHydrated ? undefined : '',
      onFocus: () => setIsFocusedAtStart(true),
      onBlur: () => setIsFocusedAtStart(false),
      onPointerDown: startPress,
      // A keyboard's press, and a pointer's when nothing took the button's place.
      onClick: requestOpen
    },
    /** Props for the picker: whether it opens at once, takes focus, and how it ends the ask. */
    pickerStart: {
      isOpenAtStart: isOpenRequested,
      isFocusedAtStart,
      onClose: () => setIsOpenRequested(false)
    }
  };
}

/**
 * A picker's popover, open when the reader asked for it before the picker loaded. The ask can land after
 * the picker has mounted, as it does in Firefox and WebKit, where a `defaultOpen` read at mount would
 * miss it, so the popover opens whenever the ask arrives, until the reader closes it. A disabled picker
 * is shut, and stays shut when enabled again.
 * @sideEffect Calls `onClose` when the reader closes the popover.
 */
export function useRequestedOpen(
  isRequested: boolean,
  onClose: () => void,
  availability: ControlAvailability
) {
  const [isOpenedHere, setIsOpenedHere] = useState(false);
  const isDisabled = availability === 'disabled';
  if (isDisabled && isOpenedHere) {
    setIsOpenedHere(false);
  }
  return {
    isOpen: !isDisabled && (isRequested || isOpenedHere),
    onOpenChange: (isOpening: boolean): void => {
      if (isDisabled && isOpening) {
        return;
      }
      setIsOpenedHere(isOpening);
      if (!isOpening) {
        onClose();
      }
    }
  };
}
