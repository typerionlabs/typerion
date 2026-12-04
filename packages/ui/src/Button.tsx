import {Children} from 'react';
import type {ComponentProps, ReactNode} from 'react';
import {Button as AriaButton, composeRenderProps} from 'react-aria-components';

import {ButtonPendingContext} from '#/buttonPending.ts';
import {EarlyButton} from '#/EarlyButton.tsx';
import {cx} from '#styled-system/css/index.js';
import {button} from '#styled-system/recipes/index.js';
import type {ButtonVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type ButtonLook = {
  variant?: 'primary' | 'secondary' | 'quiet' | 'insert' | 'chip' | 'text';
  size?: ButtonVariant['size'];
  labelOverflow?: ButtonVariant['labelOverflow'];
};

export type ButtonProps = ButtonLook &
  Pick<ButtonVariant, 'tone' | 'glyphTone'> &
  Omit<ComponentProps<typeof AriaButton>, 'className'> & {
    className?: string;
  };

/*
 * Components.
 */

/** React Aria's button, so it works in any of its slots, such as a `TooltipTrigger`. */
export function Button({
  variant,
  size,
  tone,
  glyphTone,
  labelOverflow,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <AriaButton
      {...props}
      className={cx(button({variant, size, tone, glyphTone, labelOverflow}), className)}
      render={(buttonProps, state) => {
        // React Aria filters `aria-busy`, so the native render owns it.
        const busyProps = {...buttonProps, 'aria-busy': state.isPending || undefined};
        return props.render === undefined ? <EarlyButton {...busyProps} /> : props.render(busyProps, state);
      }}
    >
      {composeRenderProps(children, (content, {isPending}) => (
        <ButtonPendingContext value={isPending}>{placeLabel(content, labelOverflow)}</ButtonPendingContext>
      ))}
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
