import {Button as AriaButton, composeRenderProps} from 'react-aria-components';
import type {ButtonProps as AriaButtonProps} from 'react-aria-components';

import {ButtonPendingContext} from '#/buttonPending.ts';
import {EarlyButton} from '#/EarlyButton.tsx';
import {button} from '#styled-system/recipes/index.js';
import type {ButtonVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type IconButtonFaceProps = Pick<ButtonVariant, 'variant' | 'size' | 'glyphTone'> &
  Omit<AriaButtonProps, 'className' | 'render'> & {
    ariaKeyshortcuts: string | undefined;
  };

/*
 * Components.
 */

export function IconButtonFace({
  variant,
  size,
  glyphTone,
  ariaKeyshortcuts,
  children,
  ...props
}: IconButtonFaceProps) {
  return (
    <AriaButton
      {...props}
      className={button({variant, size, glyphTone, shape: 'icon'})}
      render={(buttonProps, {isPending}) => (
        // React Aria omits key shortcuts and may attach a duplicate tooltip description.
        <EarlyButton
          {...buttonProps}
          aria-busy={isPending || undefined}
          aria-describedby={props['aria-describedby']}
          aria-keyshortcuts={ariaKeyshortcuts}
        />
      )}
    >
      {composeRenderProps(children, (content, {isPending}) => (
        <ButtonPendingContext value={isPending}>{content}</ButtonPendingContext>
      ))}
    </AriaButton>
  );
}
