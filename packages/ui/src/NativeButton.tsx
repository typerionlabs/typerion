import {useId, useRef} from 'react';
import type {ReactNode} from 'react';

import type {ButtonLook} from '#/Button.tsx';
import {EARLY_PRESS_ATTRIBUTE, takeEarlyInput, useEarlyInput} from '#/earlyInput.ts';
import {useIsHydrated} from '#/useIsHydrated.ts';
import {cx} from '#styled-system/css/index.js';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type NativeButtonProps = ButtonLook & {
  children: ReactNode;
  onPress: () => void;
  isDisabled?: boolean;
  /** A name fuller than the words shown, such as `Pause clock` on a button that reads `Pause`. */
  'aria-label'?: string;
  className?: string;
};

/*
 * Constants.
 */

/**
 * HTML allows `autocomplete` on a button, and React passes it through, but its button types leave it
 * out, so it goes in by spread.
 */
const KEEP_SERVER_STATE = {autoComplete: 'off'};

/*
 * Components.
 */

/**
 * A button that takes a press from the server's markup, before the page's code loads. The press is
 * adopted once the page hydrates, given `EARLY_INPUT_SCRIPT`, and presses made before then count as
 * one. Firefox keeps a button's `disabled` across a reload, which would no longer match the server's
 * markup at hydration, so `autocomplete="off"` tells it to keep the server's.
 */
export function NativeButton({
  children,
  onPress,
  isDisabled = false,
  variant,
  size,
  className,
  'aria-label': ariaLabel
}: NativeButtonProps) {
  const buttonId = useId();
  const isHydrated = useIsHydrated();
  // The time of the early press adopted, so React's replay of that same press, when it came as the page
  // woke, isn't a second one.
  const adoptedRef = useRef<string | undefined>(undefined);
  useEarlyInput(buttonId, pressedAt => {
    adoptedRef.current = pressedAt;
    onPress();
  });
  const earlyMark = isHydrated ? undefined : '';
  return (
    <button
      className={cx(button({variant, size, element: 'native'}), className)}
      id={buttonId}
      type="button"
      {...KEEP_SERVER_STATE}
      disabled={isDisabled}
      aria-label={ariaLabel}
      {...{[EARLY_PRESS_ATTRIBUTE]: earlyMark}}
      onClick={event => {
        const pressedAt = String(event.timeStamp);
        // A press made before hydration that its effect has yet to adopt, heard here first.
        const early = takeEarlyInput(buttonId);
        if (early !== undefined && early !== pressedAt) {
          adoptedRef.current = early;
          onPress();
        }
        if (pressedAt !== adoptedRef.current) {
          onPress();
        }
      }}
    >
      {children}
    </button>
  );
}
