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
  readonly cards: readonly {readonly href: string; readonly title: string; readonly summary: string}[];
};

/** A specifier an import could name, with the node's title beside it. */
export type LibrarySpecifier = {readonly specifier: string; readonly detail: string};

/*
 * Constants.
 */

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
      .map(node => ({href: `/${node.workspace}/${node.name}`, title: node.title, summary: node.summary}))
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
