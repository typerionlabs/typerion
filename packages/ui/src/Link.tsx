import {LinkFace} from '#/LinkFace.tsx';
import type {LinkFaceProps} from '#/LinkFace.tsx';
import {useLinkNewTab} from '#/LinkProvider.tsx';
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
 * one not inside a sentence, is a finger's reach on a touch screen.
 */
export function Link(props: LinkProps) {
  const shouldOpenInNewTab = useLinkNewTab(props.href);
  return shouldOpenInNewTab ? <NewTabLink {...props} /> : <LinkFace {...props} />;
}
