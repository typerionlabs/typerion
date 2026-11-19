/// <reference types="vite-plus/client" />

/*
 * The library as an app lists it: its front page's cards, and the nodes an import being typed could name.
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

/** A specifier an import could name, with the node's title beside it. */
export type LibrarySpecifier = {readonly specifier: string; readonly detail: string};

/*
 * Constants.
 */

/**
 * Each preview card's address, by its path from here. A bundler names each file by its content, so a
 * browser keeps it without asking again and a new card is a new address. `tools/library-builds` writes
 * the cards.
 */
const CARD_URLS: Readonly<Record<string, string>> = import.meta.glob<string>('./cards/**/*.webp', {
  eager: true,
  query: '?url',
  import: 'default'
});

/** The width the smaller copy of each card is shot at, and the full size's. */
const NARROW_CARD_WIDTH = 640;
const FULL_CARD_WIDTH = 1200;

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
  const suffix = size === 'narrow' ? '.narrow' : '';
  const url = CARD_URLS[`./cards/${node.workspace}/${node.name}.${theme}${suffix}.webp`];
  if (url === undefined) {
    throw new Error(
      `${node.workspace}/${node.name} has no ${theme} card. Run \`bun run cards:write\` against a served app.`
    );
  }
  return url;
}
