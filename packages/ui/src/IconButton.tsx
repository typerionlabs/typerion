import {Button as AriaButton} from 'react-aria-components';
import type {ButtonProps as AriaButtonProps} from 'react-aria-components';

import type {ButtonLook} from '#/Button.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {Tooltip} from '#/Tooltip.tsx';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type IconButtonProps = ButtonLook & {glyph: Glyph; label: string} & Omit<
    AriaButtonProps,
    'className' | 'children' | 'aria-label'
  >;

/*
 * Components.
 */

/** A button that is only an icon, for a glyph everyone reads. Its `label` is both name and tooltip. */
export function IconButton({glyph, label, variant, size, ...props}: IconButtonProps) {
  return (
    <Tooltip label={label}>
      <AriaButton {...props} aria-label={label} className={button({variant, size, shape: 'icon'})}>
        <Icon glyph={glyph} />
      </AriaButton>
    </Tooltip>
  );
}
