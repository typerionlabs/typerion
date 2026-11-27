import {Children} from 'react';
import type {ComponentProps, ReactNode} from 'react';
import {Button as AriaButton, composeRenderProps} from 'react-aria-components';

import {EarlyButton} from '#/EarlyButton.tsx';
import {ButtonProgress} from '#/Spinner.tsx';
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
  Omit<ComponentProps<typeof AriaButton>, 'className'> & {
    className?: string;
    /** Both labels contribute to the button's size before either state starts. */
    pendingLabel?: ReactNode;
  };

/*
 * Components.
 */

/** React Aria's button, so it works in any of its slots, such as a `TooltipTrigger`. */
export function Button({
  variant,
  size,
  tone,
  labelOverflow,
  className,
  children,
  pendingLabel,
  ...props
}: ButtonProps) {
  return (
    <AriaButton
      {...props}
      className={cx(button({variant, size, tone, labelOverflow}), className)}
      render={props.render ?? (buttonProps => <EarlyButton {...buttonProps} />)}
    >
      {composeRenderProps(children, (content, {isPending}) => {
        const contentLabel = placeLabel(content, labelOverflow);
        const label = isPending ? <span data-button-content>{contentLabel}</span> : contentLabel;
        return (
          <>
            {pendingLabel === undefined ? (
              label
            ) : (
              <span data-button-labels>
                <span data-button-label aria-hidden={isPending}>
                  {contentLabel}
                </span>
                <span data-button-label aria-hidden={!isPending}>
                  {pendingLabel}
                </span>
              </span>
            )}
            {isPending && <ButtonProgress />}
          </>
        );
      })}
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
