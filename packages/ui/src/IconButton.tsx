import {Button as AriaButton} from 'react-aria-components';
import type {ButtonProps as AriaButtonProps} from 'react-aria-components';

import type {ButtonLook} from '#/Button.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {computeAriaShortcuts} from '#/shortcuts.ts';
import {Tooltip} from '#/Tooltip.tsx';
import type {TooltipProps} from '#/Tooltip.tsx';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type IconButtonProps = ButtonLook &
  Pick<TooltipProps, 'shortcut'> & {glyph: Glyph; label: string} & Omit<
    AriaButtonProps,
    'className' | 'children' | 'aria-label' | 'render'
  >;

/*
 * Components.
 */

/**
 * A button that is only an icon, for a glyph everyone reads. Its `label` is both name and tooltip, so
 * the tooltip never describes it again, and its `shortcut` is announced as its key.
 */
export function IconButton({glyph, label, shortcut, variant, size, ...props}: IconButtonProps) {
  const ariaShortcuts = computeAriaShortcuts(shortcut);
  return (
    <Tooltip label={label} shortcut={shortcut}>
      <AriaButton
        {...props}
        aria-label={label}
        className={button({variant, size, shape: 'icon'})}
        render={buttonProps => (
          // React Aria passes only the attributes it knows, which leaves out `aria-keyshortcuts`. The
          // description is the caller's alone, never the tooltip that repeats the name.
          <button
            {...buttonProps}
            aria-describedby={props['aria-describedby']}
            aria-keyshortcuts={ariaShortcuts}
          />
        )}
      >
        <Icon glyph={glyph} />
      </AriaButton>
    </Tooltip>
  );
}
