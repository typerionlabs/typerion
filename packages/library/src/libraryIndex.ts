/// <reference types="vite-plus/client" />

/*
 * The library as an app lists it: its front page's cards, the picture a link to a notebook's page
 * previews with, and the nodes an import being typed could name.
 */

import type {LibraryNode, LibrarySection} from '#/types/nodes.ts';

/*
 * Types.
 */

/** A part of the front page: its heading, and a card for each node at its own address. */
export type LibraryIndexSection = {
  readonly heading: string;
  readonly cards: readonly {
    readonly href: string;
    readonly title: string;
    readonly summary: string;
    /** Where a notebook's preview card is served, in each theme. A set of constants has none. */
    readonly preview: Readonly<Record<CardTheme, CardPicture>> | undefined;
  }[];
};

export type CardTheme = 'light' | 'dark';

/** A preview card's full-size file, and the `srcset` that also offers its smaller copy. */
export type CardPicture = {readonly src: string; readonly srcSet: string};

/** A link preview's picture: a library notebook's card, by its path on the app's own origin. */
export type PreviewCard = {
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly type: 'image/webp';
  readonly alt: string;
};

/** A `<meta>` tag a page's head carries, by its Open Graph `property` or its `name`. */
export type PreviewMetaTag =
  | {readonly property: string; readonly content: string}
  | {readonly name: string; readonly content: string};

/** A specifier an import could name, with the node's title beside it. */
export type LibrarySpecifier = {readonly specifier: string; readonly detail: string};

/*
 * Constants.
 */

/**
 * Each preview card's address, by its path from here. A bundler names each file by its content, so a
 * browser keeps it without asking again and a new card is a new address. A full-size card is always its
 * own file, never inlined, since a link preview fetches it by an absolute address. `tools/library-builds`
 * writes the cards.
 */
const CARD_URLS: Readonly<Record<string, string>> = {
  ...import.meta.glob<string>('./cards/**/*.narrow.webp', {eager: true, query: '?url', import: 'default'}),
  ...import.meta.glob<string>(['./cards/**/*.webp', '!./cards/**/*.narrow.webp'], {
    eager: true,
    query: '?url&no-inline',
    import: 'default'
  })
};

/** The width the smaller copy of each card is shot at, and the full size's. */
const NARROW_CARD_WIDTH = 640;
const FULL_CARD_WIDTH = 1200;

/** The full-size card's height, in the 1200 by 630 shape every link-preview platform documents. */
const FULL_CARD_HEIGHT = 630;

/**
 * The theme a link preview shows. Platforms that unfurl a link take one picture and never see the
 * reader's theme.
 */
const PREVIEW_CARD_THEME: CardTheme = 'light';

/** The scheme every library specifier starts with. */
const NODE_SCHEME = 'typerion';

/*
 * Helpers.
 */

/** The library's sections as the front page lists them, each node a card at its own address. */
export function computeIndexSections(
  sections: readonly {readonly section: LibrarySection; readonly heading: string}[],
  nodes: readonly LibraryNode[]
): readonly LibraryIndexSection[] {
  return sections.map(({section, heading}) => ({
    heading,
    cards: nodes
      .filter(node => node.section === section)
      .map(node => ({
        href: `/${node.workspace}/${node.name}`,
        title: node.title,
        summary: node.summary,
        preview:
          node.kind === 'notebook'
            ? {light: computeCardPicture(node, 'light'), dark: computeCardPicture(node, 'dark')}
            : undefined
      }))
  }));
}

/**
 * The picture a link to a library notebook's page previews with, its light card served at `path` on the
 * app's own origin, or `undefined` for a node with no card, such as a set of constants or a notebook
 * outside the library.
 */
export function readLibraryPreviewCard(
  node: Pick<LibraryNode, 'workspace' | 'name' | 'title'>
): PreviewCard | undefined {
  const path = CARD_URLS[computeCardKey(node, PREVIEW_CARD_THEME, 'full')];
  if (path === undefined) {
    return undefined;
  }
  return {
    path,
    width: FULL_CARD_WIDTH,
    height: FULL_CARD_HEIGHT,
    type: 'image/webp',
    // A card is what the notebook opens with: its first figure, its first output, or its title.
    alt: `The opening view of ${node.title}`
  };
}

/**
 * The head tags that preview a page's link with `card`, which link-preview platforms read only as an
 * absolute address. None without a card, or without the app's public `origin` to make it absolute.
 */
export function computePreviewCardMeta(
  card: PreviewCard | undefined,
  origin: string | undefined
): PreviewMetaTag[] {
  if (card === undefined || origin === undefined) {
    return [];
  }
  return [
    {property: 'og:image', content: new URL(card.path, origin).href},
    {property: 'og:image:width', content: `${card.width}`},
    {property: 'og:image:height', content: `${card.height}`},
    {property: 'og:image:type', content: card.type},
    {property: 'og:image:alt', content: card.alt},
    {name: 'twitter:card', content: 'summary_large_image'}
  ];
}

/** The specifier a notebook imports `<workspace>/<name>` by. */
export function computeNodeSpecifier(workspace: string, name: string): string {
  return `${NODE_SCHEME}:${workspace}/${name}`;
}

/**
 * The library's nodes an import being typed could name, by the PoC's rule: those the text begins, or all
 * of them once it begins `typerion`, for the editor's list to narrow as more is typed.
 */
export function searchLibraryNodes(
  nodes: readonly LibraryNode[],
  query: string
): readonly LibrarySpecifier[] {
  return nodes
    .map(node => ({specifier: computeNodeSpecifier(node.workspace, node.name), detail: node.title}))
    .filter(entry => entry.specifier.startsWith(query) || query.startsWith(NODE_SCHEME));
}

/** A card's two files, which the front page offers by the width its screen needs. */
function computeCardPicture(node: Pick<LibraryNode, 'workspace' | 'name'>, theme: CardTheme): CardPicture {
  const src = computeCardUrl(node, theme, 'full');
  const narrow = computeCardUrl(node, theme, 'narrow');
  return {src, srcSet: `${narrow} ${NARROW_CARD_WIDTH}w, ${src} ${FULL_CARD_WIDTH}w`};
}

/**
 * Where a notebook's preview card is served.
 * @throws For a notebook with no card in `theme`, so one added without its cards fails rather than show an
 * empty picture.
 */
function computeCardUrl(
  node: Pick<LibraryNode, 'workspace' | 'name'>,
  theme: CardTheme,
  size: 'full' | 'narrow'
): string {
  const url = CARD_URLS[computeCardKey(node, theme, size)];
  if (url === undefined) {
    throw new Error(
      `${node.workspace}/${node.name} has no ${theme} card. Run \`bun run cards:write\` against a served app.`
    );
  }
  return url;
}

/** A card's path from here, as `CARD_URLS` keys it. */
function computeCardKey(
  node: Pick<LibraryNode, 'workspace' | 'name'>,
  theme: CardTheme,
  size: 'full' | 'narrow'
): string {
  const suffix = size === 'narrow' ? '.narrow' : '';
  return `./cards/${node.workspace}/${node.name}.${theme}${suffix}.webp`;
}
