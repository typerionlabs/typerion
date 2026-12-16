import {useId} from 'react';
import type {LinkProps as AriaLinkProps} from 'react-aria-components';

import {externalLinkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {LinkFace} from '#/LinkFace.tsx';
import type {LinkFaceProps} from '#/LinkFace.tsx';
import {NEW_TAB_HINT, NEW_TAB_HINT_CLASS} from '#/newTab.tsx';

/*
 * Types.
 */

export type NewTabLinkProps = Omit<LinkFaceProps, 'target'> & {
  /**
   * Whether the trailing arrow shows. Hide it only where the link is an address on its own line, which
   * reads as a link without one. The new tab and the spoken hint stay either way.
   */
  arrow?: 'visible' | 'hidden';
};

/*
 * Components.
 */

/** Opens a separate tab with an isolated opener and visible and spoken context hints. */
export function NewTabLink({children, arrow = 'visible', ...props}: NewTabLinkProps) {
  const hintId = useId();
  return (
    <LinkFace {...props} {...readNewTabProps(props, hintId)}>
      {children}
      <NewTabTail hintId={hintId} arrow={arrow} />
    </LinkFace>
  );
}

/** The joined space, arrow and spoken hint that end the face of anything that opens a new tab. */
export function NewTabTail({hintId, arrow = 'visible'}: {hintId: string; arrow?: 'visible' | 'hidden'}) {
  return (
    <>
      {arrow === 'visible' && (
        <>
          {'\u00a0'}
          <Icon glyph={externalLinkGlyph} size="text" />
        </>
      )}
      <span id={hintId} className={NEW_TAB_HINT_CLASS}>
        {' '}
        {NEW_TAB_HINT}
      </span>
    </>
  );
}

/*
 * Helpers.
 */

/** The attributes that open a new tab with an isolated opener and name the hint to assistive tech. */
export function readNewTabProps(
  props: Pick<AriaLinkProps, 'rel' | 'aria-label' | 'aria-labelledby'>,
  hintId: string
) {
  return {
    target: '_blank',
    rel: [props.rel, 'noopener'].filter(Boolean).join(' '),
    'aria-label': props['aria-label'] === undefined ? undefined : `${props['aria-label']} ${NEW_TAB_HINT}`,
    'aria-labelledby':
      props['aria-labelledby'] === undefined ? undefined : `${props['aria-labelledby']} ${hintId}`
  };
}
