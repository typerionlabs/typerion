import type {HotkeyChord} from '@tanstack/react-hotkeys';
import type {ComponentProps, ReactNode} from 'react';
import {Focusable} from 'react-aria-components';

import {placeLabel} from '#/Button.tsx';
import type {ButtonLook} from '#/Button.tsx';
import {EarlyButton} from '#/EarlyButton.tsx';
import {EARLY_PRESS_ATTRIBUTE} from '#/earlyInput.ts';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {computeAriaShortcuts} from '#/shortcuts.ts';
import {Tooltip} from '#/Tooltip.tsx';
import type {NativePress} from '#/types/controls.ts';
import {cx} from '#styled-system/css/index.js';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type NativeButtonProps = ButtonLook &
  NativePress &
  Pick<
    ComponentProps<'button'>,
    | 'id'
    | 'aria-controls'
    | 'aria-expanded'
    | 'aria-haspopup'
    | 'aria-pressed'
    | 'ref'
    | 'suppressHydrationWarning'
  > & {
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
  NativePress &
  Pick<
    NativeButtonProps,
    | 'id'
    | 'isDisabled'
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
  const Face = beforeHydration === 'adopt' ? EarlyButton : 'button';
  return (
    <Face
      className={cx(button({variant, size, labelOverflow, element: 'native'}), className)}
      type="button"
      {...NATIVE_BUTTON_ATTRIBUTES}
      {...attributes}
      {...{[EARLY_PRESS_ATTRIBUTE]: beforeHydration === 'handoff' ? '' : undefined}}
      onClick={onPress}
      disabled={isDisabled}
      aria-label={ariaLabel}
    >
      {glyph !== undefined && <Icon glyph={glyph} size="label" />}
      {placeLabel(children, labelOverflow)}
    </Face>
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
  const Face = beforeHydration === 'adopt' ? EarlyButton : 'button';
  return (
    <Tooltip label={label} shortcut={shortcut}>
      {/* Told when its button can't take focus, which it otherwise expects of it. */}
      <Focusable isDisabled={isDisabled}>
        <IconFace
          className={button({variant, size, element: 'native', shape: 'icon'})}
          type="button"
          {...NATIVE_BUTTON_ATTRIBUTES}
          {...attributes}
          {...{[EARLY_PRESS_ATTRIBUTE]: beforeHydration === 'handoff' ? '' : undefined}}
          as={Face}
          onClick={onPress}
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
function IconFace({as: Face, ...props}: ComponentProps<'button'> & {as: typeof EarlyButton | 'button'}) {
  return <Face {...props} aria-describedby={undefined} />;
}
