import {LinkFace} from '#/LinkFace.tsx';
import type {LinkFaceProps} from '#/LinkFace.tsx';
import {checkIsOtherOrigin, usePageOrigin} from '#/newTab.tsx';
import {NewTabLink} from '#/NewTabLink.tsx';

/*
 * Types.
 */

export type LinkProps = LinkFaceProps;

/*
 * Components.
 */

/**
 * `text` is for links among controls and short lines, `prose` for running text. A `standalone` link,
 * one not inside a sentence, is a finger's reach on a touch screen. A link to another origin opens in a
 * new tab and says so.
 */
export function Link(props: LinkProps) {
  const isOtherOrigin = checkIsOtherOrigin(props.href, usePageOrigin());
  return isOtherOrigin ? <NewTabLink {...props} /> : <LinkFace {...props} />;
}
