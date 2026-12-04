import type {LibrarySection} from '#/types/nodes.ts';

/*
 * Types.
 */

export type CatalogTab = 'examples' | 'learn' | 'constants';

/*
 * Constants.
 */

/** Stable section anchors are independent of their visible headings. */
export const CATALOG_SECTIONS: readonly {
  readonly section: LibrarySection;
  readonly heading: string;
  readonly tab: CatalogTab;
  readonly id: string;
}[] = [
  {section: 'articles', heading: 'Articles', tab: 'examples', id: 'articles'},
  {section: 'start', heading: 'Languages', tab: 'learn', id: 'languages'},
  {section: 'cells', heading: 'Cells', tab: 'learn', id: 'cells'},
  {section: 'packages', heading: 'Packages', tab: 'learn', id: 'packages'},
  {section: 'chart-types', heading: 'Chart types', tab: 'learn', id: 'chart-types'},
  {section: 'web', heading: 'Web', tab: 'learn', id: 'web'},
  {section: 'constants', heading: 'Constants', tab: 'constants', id: 'constants'}
];

/*
 * Helpers.
 */

/** Resolves old section headings and current anchors before a catalog renders. */
export function readCatalogDestination(hash: string): {tab: CatalogTab; hash: string} | undefined {
  const anchor = hash.replace(/^#/, '');
  const id = anchor === 'start-here' || anchor === 'start' ? 'languages' : anchor;
  const section = CATALOG_SECTIONS.find(section => section.id === id);
  return section === undefined ? undefined : {tab: section.tab, hash: section.id};
}

/** Hashes never reach the server. Resolve bookmarked sections in the head, before the old tab paints. */
export function createCatalogRedirectScript(): string {
  const destinations = Object.fromEntries(
    [...CATALOG_SECTIONS.map(section => section.id), 'start-here', 'start'].map(hash => {
      const destination = readCatalogDestination(hash)!;
      const path = `/${destination.tab}`;
      return [hash, `${path}#${destination.hash}`];
    })
  );
  return `(()=>{const targets=${JSON.stringify(destinations)};const key=location.hash.slice(1);const target=Object.hasOwn(targets,key)?targets[key]:undefined;if(target&&['/','/examples','/learn','/constants'].includes(location.pathname)&&location.pathname+location.search+location.hash!==target){document.documentElement.style.visibility='hidden';location.replace(target)}})();`;
}
