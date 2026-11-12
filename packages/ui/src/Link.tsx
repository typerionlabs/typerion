import type {ReactNode} from 'react';
import {Link as AriaLink} from 'react-aria-components';
import type {LinkProps as AriaLinkProps} from 'react-aria-components';

import {useLinkPreload} from '#/LinkProvider.tsx';
import {link} from '#styled-system/recipes/index.js';
import type {LinkVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type LinkProps = Pick<LinkVariant, 'variant' | 'placement'> &
  Omit<AriaLinkProps, 'className' | 'style' | 'href' | 'children'> & {href: string; children: ReactNode};

/*
 * Components.
 */

/**
 * `text` is for links among controls and short lines, `prose` for running text. A `standalone` link,
 * one not inside a sentence, is a finger's reach on a touch screen.
 */
export function Link({variant, placement, ...props}: LinkProps) {
  const intent = useLinkPreload(props);
  return <AriaLink {...props} {...intent} className={link({variant, placement})} />;
}
