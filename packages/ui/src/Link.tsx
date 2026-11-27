import {useId} from 'react';
import type {ReactNode} from 'react';
import {Link as AriaLink} from 'react-aria-components';
import type {LinkProps as AriaLinkProps} from 'react-aria-components';

import {externalLinkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {useLinkActivation, useLinkNewTab, useLinkPreload} from '#/LinkProvider.tsx';
import {css} from '#styled-system/css/index.js';
import {link} from '#styled-system/recipes/index.js';
import type {LinkVariant} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type LinkProps = Pick<LinkVariant, 'variant' | 'placement'> &
  Omit<AriaLinkProps, 'className' | 'style' | 'href' | 'children'> & {
    href: string;
    children: ReactNode;
    isNewTab?: boolean;
  };

/*
 * Components.
 */

/**
 * `text` is for links among controls and short lines, `prose` for running text. A `standalone` link,
 * one not inside a sentence, is a finger's reach on a touch screen.
 */
export function Link({variant, placement, isNewTab: requestedNewTab, children, ...props}: LinkProps) {
  const intent = useLinkPreload(props);
  const activation = useLinkActivation(props);
  const isNewTab = useLinkNewTab(props.href) || requestedNewTab === true;
  const hintId = useId();
  const target = isNewTab === true ? '_blank' : props.target;
  const rel = isNewTab === true ? [props.rel, 'noopener'].filter(Boolean).join(' ') : props.rel;
  const labelledBy =
    isNewTab === true && props['aria-labelledby'] !== undefined
      ? `${props['aria-labelledby']} ${hintId}`
      : props['aria-labelledby'];
  const label =
    isNewTab === true && props['aria-label'] !== undefined
      ? `${props['aria-label']} (opens in a new tab)`
      : props['aria-label'];
  return (
    <AriaLink
      {...props}
      {...intent}
      ref={activation}
      target={target}
      rel={rel}
      aria-label={label}
      aria-labelledby={labelledBy}
      className={link({variant, placement})}
    >
      {children}
      {isNewTab === true && (
        <>
          {'\u00a0'}
          <Icon glyph={externalLinkGlyph} size="text" />
          <span id={hintId} className={css({srOnly: true})}>
            {' '}
            (opens in a new tab)
          </span>
        </>
      )}
    </AriaLink>
  );
}
