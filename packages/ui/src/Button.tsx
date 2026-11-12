import {Children} from 'react';
import type {ComponentProps, ReactNode} from 'react';
import {Button as AriaButton} from 'react-aria-components';

import {cx} from '#styled-system/css/index.js';
import {button} from '#styled-system/recipes/index.js';
import type {ButtonVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

/** A button's look. `inline` belongs to `IconButton` alone, since only an icon sits in a line of text. */
export type ButtonLook = {
  variant?: Exclude<ButtonVariant['variant'], 'inline' | 'disclosure'>;
  size?: ButtonVariant['size'];
  labelOverflow?: ButtonVariant['labelOverflow'];
};

export type ButtonProps = ButtonLook &
  Pick<ButtonVariant, 'tone'> &
  Omit<ComponentProps<typeof AriaButton>, 'className'> & {className?: string};

/*
 * Components.
 */

/** React Aria's button, so it works in any of its slots, such as a `TooltipTrigger`. */
export function Button({variant, size, tone, labelOverflow, className, children, ...props}: ButtonProps) {
  const label = typeof children === 'function' ? children : placeLabel(children, labelOverflow);
  return (
    <AriaButton {...props} className={cx(button({variant, size, tone, labelOverflow}), className)}>
      {label}
    </AriaButton>
  );
}

/*
 * Helpers.
 */

/**
 * A button's label, each of its bare text parts in an element of its own when it truncates, since an
 * ellipsis needs a box of text to end.
 */
export function placeLabel(children: ReactNode, labelOverflow: ButtonLook['labelOverflow']): ReactNode {
  if (labelOverflow !== 'truncates') {
    return children;
  }
  return Children.map(children, child =>
    typeof child === 'string' || typeof child === 'number' ? <span>{child}</span> : child
  );
}
