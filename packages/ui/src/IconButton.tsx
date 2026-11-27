import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {useId} from 'react';
import {Button as AriaButton} from 'react-aria-components';
import type {ButtonProps as AriaButtonProps} from 'react-aria-components';

import type {ButtonLook} from '#/Button.tsx';
import {EarlyButton} from '#/EarlyButton.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {computeAriaShortcuts} from '#/shortcuts.ts';
import {ButtonProgress} from '#/Spinner.tsx';
import {TipAnchor} from '#/Toggletip.tsx';
import {Tooltip} from '#/Tooltip.tsx';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

/**
 * A toolbar look, or `inline` for an icon beside text, such as an ⓘ by a heading, which swaps to its
 * `activeGlyph`, the filled face, while active. Its tooltip shows its name and its `shortcut`, or for a
 * toggletip its `tip`, a few sentences that a tap opens too and that are read as its description.
 */
export type IconButtonProps = Pick<ButtonLook, 'size'> &
  ({variant?: ButtonLook['variant']; activeGlyph?: never} | {variant: 'inline'; activeGlyph: Glyph}) &
  (
    | {shortcut?: HotkeyChord; tip?: never; tooltip?: 'name' | 'none'; 'aria-describedby'?: string}
    | {tip: string; shortcut?: never; tooltip?: never; 'aria-describedby'?: never}
  ) & {glyph: Glyph; label: string} & Omit<
    AriaButtonProps,
    'className' | 'children' | 'aria-label' | 'aria-describedby' | 'render'
  >;

/*
 * Constants.
 */

/** An inline glyph's size, by its button's: a little smaller than the text beside it. */
const INLINE_GLYPH_SIZES = {sm: 'xs', md: 'md'} as const;

/*
 * Components.
 */

/**
 * A button that is only an icon, for a glyph everyone reads. Its `label` names it and its tooltip, and
 * its `shortcut` is announced as its key. Repeated controls can omit the name tooltip.
 */
export function IconButton({
  glyph,
  activeGlyph,
  label,
  shortcut,
  tip,
  tooltip = 'name',
  variant,
  size = 'md',
  ...props
}: IconButtonProps) {
  const tipId = useId();
  const ariaShortcuts = computeAriaShortcuts(shortcut);
  const description = tip === undefined ? props['aria-describedby'] : tipId;
  const control = (
    <AriaButton
      {...props}
      aria-label={label}
      className={button({variant, size, shape: 'icon'})}
      render={buttonProps => (
        // React Aria passes only the attributes it knows, which leaves out `aria-keyshortcuts`. The
        // description is the tip's or the caller's alone, never the tooltip that repeats the name.
        <EarlyButton {...buttonProps} aria-describedby={description} aria-keyshortcuts={ariaShortcuts} />
      )}
    >
      {({isPending}) => (
        <>
          {activeGlyph === undefined ? (
            <Icon glyph={glyph} />
          ) : (
            <>
              <Icon glyph={glyph} size={INLINE_GLYPH_SIZES[size]} />
              <Icon glyph={activeGlyph} size={INLINE_GLYPH_SIZES[size]} />
            </>
          )}
          {isPending && <ButtonProgress />}
        </>
      )}
    </AriaButton>
  );
  if (tip !== undefined) {
    return (
      <TipAnchor tip={tip} tipId={tipId}>
        {control}
      </TipAnchor>
    );
  }
  if (tooltip === 'none') {
    return control;
  }
  return (
    <Tooltip label={label} shortcut={shortcut}>
      {control}
    </Tooltip>
  );
}
