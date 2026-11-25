import type {ReactNode} from 'react';
import {Link as AriaLink} from 'react-aria-components';
import type {LinkProps as AriaLinkProps} from 'react-aria-components';

import {placeLabel} from '#/Button.tsx';
import type {ButtonLook} from '#/Button.tsx';
import {useLinkActivation, useLinkPreload} from '#/LinkProvider.tsx';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type ButtonLinkProps = ButtonLook &
  Omit<AriaLinkProps, 'className' | 'style' | 'href' | 'children'> & {href: string; children: ReactNode};

/*
 * Components.
 */

export function ButtonLink({variant, size, labelOverflow, children, ...props}: ButtonLinkProps) {
  const intent = useLinkPreload(props);
  const activation = useLinkActivation(props);
  return (
    <AriaLink {...props} {...intent} ref={activation} className={button({variant, size, labelOverflow})}>
      {placeLabel(children, labelOverflow)}
    </AriaLink>
  );
}
