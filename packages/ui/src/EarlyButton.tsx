import {useEffect, useId, useRef, useState} from 'react';
import type {ComponentProps} from 'react';
import {setInteractionModality} from 'react-aria-components';

import {EARLY_PRESS_ATTRIBUTE, takeEarlyInput, takeEarlyPressModality, useEarlyInput} from '#/earlyInput.ts';
import type {EarlyPressModality} from '#/earlyInput.ts';
import {useIsHydrated} from '#/useIsHydrated.ts';

/*
 * Types.
 */

type QueuedPress = {pressedAt: string; modality: EarlyPressModality | undefined};

/*
 * Constants.
 */

/** The root names a native container whose press ownership is moving to a live replacement. */
export const EARLY_PRESS_OWNER_ATTRIBUTE = 'data-early-press-owner';

/*
 * Components.
 */

/** Replays one early native click through React Aria, preserving menu and form behavior. */
export function EarlyButton({
  ref,
  id,
  onClickCapture,
  'data-early-action': action,
  ...props
}: ComponentProps<'button'> & {'data-early-action'?: string}) {
  const ownId = useId();
  const buttonId = id ?? ownId;
  const button = useRef<HTMLButtonElement | null>(null);
  const adopted = useRef<string | undefined>(undefined);
  const [queued, setQueued] = useState<QueuedPress | undefined>(undefined);
  const isHydrated = useIsHydrated();
  useEarlyInput(
    buttonId,
    pressedAt => setQueued(takeQueuedPress(buttonId, pressedAt, undefined)),
    props.disabled === true ? 'disabled' : 'enabled'
  );
  useEffect(() => {
    if (queued === undefined || adopted.current === queued.pressedAt) {
      return;
    }
    const replay = (): boolean => {
      const target = findPressTarget(button.current, action);
      if (target === undefined) {
        return false;
      }
      adopted.current = queued.pressedAt;
      replayPress(target, queued.modality);
      return true;
    };
    if (replay()) {
      return;
    }
    const observer = new MutationObserver(() => {
      if (replay()) {
        observer.disconnect();
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [EARLY_PRESS_OWNER_ATTRIBUTE, 'inert']
    });
    return () => observer.disconnect();
  }, [queued, action]);
  return (
    <button
      {...props}
      id={buttonId}
      data-early-action={action}
      {...{[EARLY_PRESS_ATTRIBUTE]: isHydrated ? undefined : ''}}
      ref={element => {
        button.current = element;
        if (typeof ref === 'function') {
          return ref(element);
        }
        if (ref !== undefined && ref !== null) {
          ref.current = element;
        }
        return undefined;
      }}
      onClickCapture={event => {
        const pressedAt = String(event.timeStamp);
        if (action !== undefined && findPressTarget(button.current, action) !== button.current) {
          event.preventDefault();
          event.stopPropagation();
          const early = takeEarlyInput(buttonId) ?? pressedAt;
          setQueued(takeQueuedPress(buttonId, early, event.detail));
          return;
        }
        if (adopted.current === pressedAt) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const early = takeEarlyInput(buttonId);
        if (early !== undefined) {
          if (early === pressedAt) {
            adopted.current = early;
            takeEarlyPressModality(buttonId, early);
          } else {
            setQueued(takeQueuedPress(buttonId, early, undefined));
          }
        }
        onClickCapture?.(event);
      }}
    />
  );
}

/** @sideEffect Transfers one captured press from separately painted markup to its live control. */
export function forwardEarlyPress(source: HTMLButtonElement, target: HTMLButtonElement): void {
  const pressedAt = takeEarlyInput(source.id);
  if (pressedAt === undefined || target.disabled) {
    return;
  }
  replayPress(target, takeEarlyPressModality(source.id, pressedAt));
}

/*
 * Helpers.
 */

function replayPress(target: HTMLButtonElement, modality: EarlyPressModality | undefined): void {
  if (modality !== undefined) {
    // Document capture classifies `.click()` as virtual before this target's capture phase.
    target.addEventListener('click', () => setInteractionModality(modality), {capture: true, once: true});
  }
  target.click();
}

/** @sideEffect Consumes the original press's recorded input mode. */
function takeQueuedPress(buttonId: string, pressedAt: string, clickDetail: number | undefined): QueuedPress {
  const captured = takeEarlyPressModality(buttonId, pressedAt);
  const pointer = clickDetail !== undefined && clickDetail > 0 ? 'pointer' : undefined;
  return {pressedAt, modality: captured ?? pointer};
}

/**
 * Finds the live owner rather than opening a menu against a retired native anchor.
 * @sideEffect Reads the document's press ownership and controls.
 */
function findPressTarget(
  button: HTMLButtonElement | null,
  action: string | undefined
): HTMLButtonElement | undefined {
  if (button === null) {
    return undefined;
  }
  const ownerId = document.documentElement.getAttribute(EARLY_PRESS_OWNER_ATTRIBUTE);
  const waitingOwner = ownerId === null ? undefined : document.getElementById(ownerId);
  const canPress = (candidate: HTMLButtonElement): boolean =>
    candidate.closest('[inert]') === null && waitingOwner?.contains(candidate) !== true;
  if (canPress(button)) {
    return button;
  }
  if (action === undefined) {
    return undefined;
  }
  for (const candidate of document.querySelectorAll<HTMLButtonElement>('button[data-early-action]')) {
    if (candidate.dataset.earlyAction === action && canPress(candidate)) {
      return candidate;
    }
  }
  return undefined;
}
