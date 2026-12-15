import {createContext, Fragment, isValidElement, use} from 'react';
import type {ReactNode} from 'react';

import {externalLinkGlyph} from '#/glyphs.tsx';
import {css} from '#styled-system/css/index.js';
import {icon} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

/** Spoken after a link's name, so a reader knows before activating it that it leaves this page's tab. */
export const NEW_TAB_HINT = '(opens in a new tab)';

/** Stands in for an unknown page origin, which no real address shares. */
const UNKNOWN_PAGE_ORIGIN = 'http://page.invalid';
const WEB_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

export const NEW_TAB_HINT_CLASS = css({srOnly: true});
const NEW_TAB_ICON_CLASS = icon({size: 'text'});

/**
 * What follows a link's text when it opens in a new tab, as `NewTabLink` draws it: a joined space, the
 * arrow, and the spoken hint. For links whose markup is HTML rather than React.
 */
export const NEW_TAB_HINT_HTML = `&nbsp;<svg class="${NEW_TAB_ICON_CLASS}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${writeElementHtml(externalLinkGlyph)}</svg><span class="${NEW_TAB_HINT_CLASS}"> ${NEW_TAB_HINT}</span>`;

const PageOriginContext = createContext<string | undefined>(undefined);

/*
 * Components.
 */

/**
 * Names the page's own origin, the same on the server and in the browser, so a link elsewhere renders
 * as one before hydration.
 */
export function PageOriginProvider({origin, children}: {origin: string; children: ReactNode}) {
  return <PageOriginContext value={origin}>{children}</PageOriginContext>;
}

/*
 * Hooks.
 */

/** The provided page origin, or the browser's own when no provider names one. */
export function usePageOrigin(): string | undefined {
  const origin = use(PageOriginContext);
  if (origin !== undefined) {
    return origin;
  }
  return typeof location === 'undefined' ? undefined : location.origin;
}

/*
 * Helpers.
 */

/**
 * A web address on another origin than the page's, which opens in a new tab. A path is on the page's
 * own, and `mailto:` or `tel:` hand off to another app. With no known page origin, every absolute web
 * address counts as another.
 */
export function checkIsOtherOrigin(href: string, pageOrigin: string | undefined): boolean {
  const base = URL.parse(pageOrigin ?? UNKNOWN_PAGE_ORIGIN);
  if (base === null) {
    throw new Error(`The page origin \`${pageOrigin}\` isn't an address.`);
  }
  const target = URL.parse(href, base);
  return target !== null && WEB_PROTOCOLS.has(target.protocol) && target.origin !== base.origin;
}

/** Writes a glyph's fixed SVG elements as markup, with React's camel-cased attributes in SVG's form. */
function writeElementHtml(node: ReactNode): string {
  if (Array.isArray(node)) {
    return node.map(writeElementHtml).join('');
  }
  if (!isValidElement<{children?: ReactNode}>(node)) {
    return '';
  }
  const {children, ...attributes} = node.props;
  if (node.type === Fragment) {
    return writeElementHtml(children);
  }
  if (typeof node.type !== 'string') {
    throw new Error('A glyph written as markup holds only SVG elements.');
  }
  const written = Object.entries(attributes)
    .map(([name, value]) => {
      const attribute = name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
      return ` ${attribute}="${String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`;
    })
    .join('');
  return `<${node.type}${written}>${writeElementHtml(children)}</${node.type}>`;
}
