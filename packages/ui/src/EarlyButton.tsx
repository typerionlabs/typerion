import {useEffect, useId, useRef, useState} from 'react';
import type {ComponentProps} from 'react';

import {EARLY_PRESS_ATTRIBUTE, takeEarlyInput, useEarlyInput} from '#/earlyInput.ts';
import {useIsHydrated} from '#/useIsHydrated.ts';

/*
 * Components.
 */

/** Replays one early native click through React Aria, preserving menu and form behavior. */
export function EarlyButton({ref, id, onClickCapture, ...props}: ComponentProps<'button'>) {
  const ownId = useId();
  const buttonId = id ?? ownId;
  const button = useRef<HTMLButtonElement | null>(null);
  const adopted = useRef<string | undefined>(undefined);
  const [queued, setQueued] = useState<string | undefined>(undefined);
  const isHydrated = useIsHydrated();
  useEarlyInput(buttonId, setQueued, props.disabled === true ? 'disabled' : 'enabled');
  useEffect(() => {
    if (queued === undefined || adopted.current === queued) {
      return;
    }
    adopted.current = queued;
    button.current?.click();
  }, [queued]);
  return (
    <button
      {...props}
      id={buttonId}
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
        if (adopted.current === pressedAt) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const early = takeEarlyInput(buttonId);
        if (early !== undefined) {
          if (early === pressedAt) {
            adopted.current = early;
          } else {
            setQueued(early);
          }
        }
        onClickCapture?.(event);
      }}
    />
  );
}
