import {Button as AriaButton} from 'react-aria-components';
import type {ButtonProps as AriaButtonProps} from 'react-aria-components';

import {EarlyButton} from '#/EarlyButton.tsx';
import {button} from '#styled-system/recipes/index.js';
import type {ButtonVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type IconButtonFaceProps = Pick<ButtonVariant, 'variant' | 'size'> &
  Omit<AriaButtonProps, 'className' | 'render'> & {
    ariaKeyshortcuts: string | undefined;
  };

/*
 * Components.
 */

export function IconButtonFace({variant, size, ariaKeyshortcuts, ...props}: IconButtonFaceProps) {
  return (
    <AriaButton
      {...props}
      className={button({variant, size, shape: 'icon'})}
      render={buttonProps => (
        // React Aria omits key shortcuts and may attach a duplicate tooltip description.
        <EarlyButton
          {...buttonProps}
          aria-describedby={props['aria-describedby']}
          aria-keyshortcuts={ariaKeyshortcuts}
        />
      )}
    />
  );
}
