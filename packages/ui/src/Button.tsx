import {Button as AriaButton} from 'react-aria-components';
import type {ButtonProps as AriaButtonProps} from 'react-aria-components';

import {cx} from '#styled-system/css/index.js';
import {button} from '#styled-system/recipes/index.js';
import type {ButtonVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

/** A button's look. `inline` belongs to `IconButton` alone, since only an icon sits in a line of text. */
export type ButtonLook = {
  variant?: Exclude<ButtonVariant['variant'], 'inline'>;
  size?: ButtonVariant['size'];
};

export type ButtonProps = ButtonLook &
  Pick<ButtonVariant, 'tone'> &
  Omit<AriaButtonProps, 'className'> & {className?: string};

/*
 * Components.
 */

/** React Aria's button, so it works in any of its slots, such as a `TooltipTrigger`. */
export function Button({variant, size, tone, className, ...props}: ButtonProps) {
  return <AriaButton {...props} className={cx(button({variant, size, tone}), className)} />;
}
