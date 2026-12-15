import {useId} from 'react';

import {externalLinkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {LinkFace} from '#/LinkFace.tsx';
import type {LinkFaceProps} from '#/LinkFace.tsx';
import {NEW_TAB_HINT, NEW_TAB_HINT_CLASS} from '#/newTab.tsx';

/*
 * Types.
 */

export type NewTabLinkProps = Omit<LinkFaceProps, 'target'>;

/*
 * Components.
 */

/** Opens a separate tab with an isolated opener and visible and spoken context hints. */
export function NewTabLink({children, ...props}: NewTabLinkProps) {
  const hintId = useId();
  const labelledBy =
    props['aria-labelledby'] === undefined ? undefined : `${props['aria-labelledby']} ${hintId}`;
  const label = props['aria-label'] === undefined ? undefined : `${props['aria-label']} ${NEW_TAB_HINT}`;
  return (
    <LinkFace
      {...props}
      target="_blank"
      rel={[props.rel, 'noopener'].filter(Boolean).join(' ')}
      aria-label={label}
      aria-labelledby={labelledBy}
    >
      {children}
      {'\u00a0'}
      <Icon glyph={externalLinkGlyph} size="text" />
      <span id={hintId} className={NEW_TAB_HINT_CLASS}>
        {' '}
        {NEW_TAB_HINT}
      </span>
    </LinkFace>
  );
}
