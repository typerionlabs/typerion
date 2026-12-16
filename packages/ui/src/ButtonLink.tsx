import {useId} from 'react';
import type {ReactNode} from 'react';
import {Link as AriaLink} from 'react-aria-components';
import type {LinkProps as AriaLinkProps} from 'react-aria-components';

import {placeLabel} from '#/Button.tsx';
import type {ButtonLook} from '#/Button.tsx';
import {useLinkActivation, useLinkPreload} from '#/LinkProvider.tsx';
import {checkIsOtherOrigin, usePageOrigin} from '#/newTab.tsx';
import {NewTabTail, readNewTabProps} from '#/NewTabLink.tsx';
import {button} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type ButtonLinkProps = ButtonLook &
  Omit<AriaLinkProps, 'className' | 'style' | 'href' | 'children'> & {href: string; children: ReactNode};

/*
 * Components.
 */

/**
 * A link drawn as a button. Like `Link`, one to another origin, or one set to open a new tab, opens in a
 * new tab with the arrow and the spoken hint.
 */
export function ButtonLink({variant, size, labelOverflow, children, ...props}: ButtonLinkProps) {
  const intent = useLinkPreload(props);
  const activation = useLinkActivation(props);
  const hintId = useId();
  const pageOrigin = usePageOrigin();
  const isNewTab = props.target === '_blank' || checkIsOtherOrigin(props.href, pageOrigin);
  return (
    <AriaLink
      {...props}
      {...(isNewTab ? readNewTabProps(props, hintId) : undefined)}
      {...intent}
      ref={activation}
      className={button({variant, size, labelOverflow})}
    >
      {placeLabel(children, labelOverflow)}
      {isNewTab && <NewTabTail hintId={hintId} />}
    </AriaLink>
  );
}
