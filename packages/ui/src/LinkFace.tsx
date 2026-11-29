import type {ReactNode} from 'react';
import {Link as AriaLink} from 'react-aria-components';
import type {LinkProps as AriaLinkProps} from 'react-aria-components';

import {useLinkActivation, useLinkPreload} from '#/LinkProvider.tsx';
import {link} from '#styled-system/recipes/index.js';
import type {LinkVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type LinkFaceProps = Pick<LinkVariant, 'variant' | 'placement'> &
  Omit<AriaLinkProps, 'className' | 'style' | 'href' | 'children'> & {
    href: string;
    children: ReactNode;
  };

/*
 * Components.
 */

export function LinkFace({variant, placement, children, ...props}: LinkFaceProps) {
  const intent = useLinkPreload(props);
  const activation = useLinkActivation(props);
  return (
    <AriaLink {...props} {...intent} ref={activation} className={link({variant, placement})}>
      {children}
    </AriaLink>
  );
}
