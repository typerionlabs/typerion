import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {useId, useRef} from 'react';
import type {ComponentProps, MouseEvent, ReactNode} from 'react';
import {Focusable} from 'react-aria-components';

import {placeLabel} from '#/Button.tsx';
import type {ButtonLook} from '#/Button.tsx';
import {EARLY_PRESS_ATTRIBUTE, takeEarlyInput, useEarlyInput} from '#/earlyInput.ts';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {computeAriaShortcuts} from '#/shortcuts.ts';
import {Tooltip} from '#/Tooltip.tsx';
import {useIsHydrated} from '#/useIsHydrated.ts';
import {cx} from '#styled-system/css/index.js';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type NativeButtonProps = ButtonLook &
  Pick<
    ComponentProps<'button'>,
    'aria-controls' | 'aria-expanded' | 'aria-haspopup' | 'aria-pressed' | 'ref' | 'suppressHydrationWarning'
  > & {
    onPress: () => void;
    isDisabled?: boolean;
    /** A page bootstrap may handle the early press itself, rather than queue it for hydration. */
    beforeHydration?: 'adopt' | 'external';
    children: ReactNode;
    /** An icon before the words, as decoration: the words name the action. */
    glyph?: Glyph;
    /** A name fuller than the words shown, such as `Restart clock` on a button that reads `Restart`. */
    'aria-label'?: string;
    className?: string;
  };

/** `label` is both its name and its tooltip, such as `Play clock`. */
export type NativeIconButtonProps = Pick<ButtonLook, 'size' | 'variant'> &
  Pick<
    NativeButtonProps,
    | 'onPress'
    | 'isDisabled'
    | 'beforeHydration'
    | 'aria-controls'
    | 'aria-expanded'
    | 'aria-haspopup'
    | 'aria-pressed'
    | 'ref'
    | 'suppressHydrationWarning'
  > & {glyph: Glyph; label: string; shortcut?: HotkeyChord};

/*
 * Constants.
 */

/**
 * React's button types omit HTML's `autocomplete`. Native controls use the browser's hover state,
 * separate from React Aria's pointer mark.
 */
const NATIVE_BUTTON_ATTRIBUTES = {autoComplete: 'off', 'data-native-control': true};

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
  labelOverflow,
  className,
  beforeHydration = 'adopt',
  'aria-label': ariaLabel,
  ...attributes
}: NativeButtonProps) {
  const pressProps = useNativePress(onPress, beforeHydration, isDisabled ? 'disabled' : 'enabled');
  return (
    <button
      className={cx(button({variant, size, labelOverflow, element: 'native'}), className)}
      type="button"
      {...NATIVE_BUTTON_ATTRIBUTES}
      {...attributes}
      {...pressProps}
      disabled={isDisabled}
      aria-label={ariaLabel}
    >
      {glyph !== undefined && <Icon glyph={glyph} size="label" />}
      {placeLabel(children, labelOverflow)}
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
  shortcut,
  onPress,
  isDisabled = false,
  variant,
  size,
  beforeHydration = 'adopt',
  ...attributes
}: NativeIconButtonProps) {
  const pressProps = useNativePress(onPress, beforeHydration, isDisabled ? 'disabled' : 'enabled');
  return (
    <Tooltip label={label} shortcut={shortcut}>
      {/* Told when its button can't take focus, which it otherwise expects of it. */}
      <Focusable isDisabled={isDisabled}>
        <IconFace
          className={button({variant, size, element: 'native', shape: 'icon'})}
          type="button"
          {...NATIVE_BUTTON_ATTRIBUTES}
          {...attributes}
          {...pressProps}
          disabled={isDisabled}
          aria-label={label}
          aria-keyshortcuts={computeAriaShortcuts(shortcut)}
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
 * Hooks.
 */

/**
 * A native button's id, early-press mark and click, which together count a press made before the page
 * hydrated once, and every press after it once.
 * @sideEffect Adopts a press recorded before hydration.
 */
function useNativePress(
  onPress: () => void,
  beforeHydration: 'adopt' | 'external',
  availability: 'enabled' | 'disabled'
) {
  const buttonId = useId();
  const isHydrated = useIsHydrated();
  // The time of the early press adopted, so React's replay of that same press, when it came as the page
  // woke, isn't a second one.
  const adoptedRef = useRef<string | undefined>(undefined);
  useEarlyInput(buttonId, pressedAt => {
    if (beforeHydration === 'external') {
      return;
    }
    adoptedRef.current = pressedAt;
    if (availability === 'enabled') {
      onPress();
    }
  });
  if (beforeHydration === 'external') {
    return {
      id: buttonId,
      onClick: () => {
        if (availability === 'enabled') {
          onPress();
        }
      }
    };
  }
  return {
    id: buttonId,
    [EARLY_PRESS_ATTRIBUTE]: isHydrated ? undefined : '',
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      const pressedAt = String(event.timeStamp);
      // A press made before hydration that its effect has yet to adopt, heard here first.
      const early = takeEarlyInput(buttonId);
      if (availability === 'disabled' || event.currentTarget.matches(':disabled')) {
        adoptedRef.current = early ?? pressedAt;
        return;
      }
      if (early !== undefined && early !== pressedAt) {
        const button = event.currentTarget;
        adoptedRef.current = early;
        onPress();
        // Let the owner's React update commit before admitting the distinct, current press.
        queueMicrotask(() => {
          if (button.isConnected && !button.matches(':disabled')) {
            onPress();
          }
        });
        return;
      }
      if (pressedAt !== adoptedRef.current) {
        onPress();
      }
    }
  };
}
