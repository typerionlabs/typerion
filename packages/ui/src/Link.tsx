import type {ReactNode} from 'react';
import {Link as AriaLink} from 'react-aria-components';
import type {LinkProps as AriaLinkProps} from 'react-aria-components';

import {link} from '#styled-system/recipes/index.js';
import type {LinkVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type LinkProps = Pick<LinkVariant, 'variant'> &
  Omit<AriaLinkProps, 'className' | 'style' | 'href' | 'children'> & {href: string; children: ReactNode};

/*
 * Components.
 */

/** `text` is for links among controls and short lines, `prose` for running text. */
export function Link({variant, ...props}: LinkProps) {
  return <AriaLink {...props} className={link({variant})} />;
}
