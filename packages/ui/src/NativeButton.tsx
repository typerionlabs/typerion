import {useId, useRef} from 'react';
import type {ComponentProps, MouseEvent, ReactNode} from 'react';
import {Focusable} from 'react-aria-components';

import type {ButtonLook} from '#/Button.tsx';
import {EARLY_PRESS_ATTRIBUTE, takeEarlyInput, useEarlyInput} from '#/earlyInput.ts';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {Tooltip} from '#/Tooltip.tsx';
import {useIsHydrated} from '#/useIsHydrated.ts';
import {cx} from '#styled-system/css/index.js';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type NativeButtonProps = ButtonLook & {
  onPress: () => void;
  isDisabled?: boolean;
  children: ReactNode;
  /** An icon before the words, as decoration: the words name the action. */
  glyph?: Glyph;
  /** A name fuller than the words shown, such as `Restart clock` on a button that reads `Restart`. */
  'aria-label'?: string;
  className?: string;
};

/** `label` is both its name and its tooltip, such as `Play clock`. */
export type NativeIconButtonProps = Pick<ButtonLook, 'size' | 'variant'> &
  Pick<NativeButtonProps, 'onPress' | 'isDisabled'> & {glyph: Glyph; label: string};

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
  glyph,
  onPress,
  isDisabled = false,
  variant,
  size,
  className,
  'aria-label': ariaLabel
}: NativeButtonProps) {
  const pressProps = useNativePress(onPress);
  return (
    <button
      className={cx(button({variant, size, element: 'native'}), className)}
      type="button"
      {...KEEP_SERVER_STATE}
      {...pressProps}
      disabled={isDisabled}
      aria-label={ariaLabel}
    >
      {glyph !== undefined && <Icon glyph={glyph} size="label" />}
      {children}
    </button>
  );
}

/**
 * A `NativeButton` that is only an icon, for a glyph everyone reads, such as a clock's play. Its name
 * shows as a tooltip once the page's code loads, and never describes it again.
 */
export function NativeIconButton({
  glyph,
  label,
  onPress,
  isDisabled = false,
  variant,
  size
}: NativeIconButtonProps) {
  const pressProps = useNativePress(onPress);
  return (
    <Tooltip label={label}>
      {/* Told when its button can't take focus, which it otherwise expects of it. */}
      <Focusable isDisabled={isDisabled}>
        <IconFace
          className={button({variant, size, element: 'native', shape: 'icon'})}
          type="button"
          {...KEEP_SERVER_STATE}
          {...pressProps}
          disabled={isDisabled}
          aria-label={label}
        >
          <Icon glyph={glyph} />
        </IconFace>
      </Focusable>
    </Tooltip>
  );
}

/** The native button under a tooltip, which takes the tooltip's handlers but not its description. */
function IconFace(props: ComponentProps<'button'>) {
  return <button {...props} aria-describedby={undefined} />;
}

/*
 * Helpers.
 */

/**
 * A native button's id, early-press mark and click, which together count a press made before the page
 * hydrated once, and every press after it once.
 * @sideEffect Adopts a press recorded before hydration.
 */
function useNativePress(onPress: () => void) {
  const buttonId = useId();
  const isHydrated = useIsHydrated();
  // The time of the early press adopted, so React's replay of that same press, when it came as the page
  // woke, isn't a second one.
  const adoptedRef = useRef<string | undefined>(undefined);
  useEarlyInput(buttonId, pressedAt => {
    adoptedRef.current = pressedAt;
    onPress();
  });
  return {
    id: buttonId,
    [EARLY_PRESS_ATTRIBUTE]: isHydrated ? undefined : '',
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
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
    }
  };
}
