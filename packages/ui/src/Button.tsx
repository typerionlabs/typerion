import {Button as AriaButton} from 'react-aria-components';
import type {ButtonProps as AriaButtonProps} from 'react-aria-components';

import {cx} from '#styled-system/css/index.js';
import {button} from '#styled-system/recipes/index.js';
import type {ButtonVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type ButtonLook = Pick<ButtonVariant, 'variant' | 'size'>;

export type ButtonProps = ButtonLook & Omit<AriaButtonProps, 'className'> & {className?: string};

/*
 * Components.
 */

/** React Aria's button, so it works in any of its slots, such as a `TooltipTrigger`. */
export function Button({variant, size, className, ...props}: ButtonProps) {
  return <AriaButton {...props} className={cx(button({variant, size}), className)} />;
}
