import type {SourceRecord} from '#/types/references.ts';

/*
 * Constants.
 */

/** BibTeX's marker for a shortened author list. */
const BIBTEX_OTHERS = 'others';
const MAX_FULL_AUTHORS = 3;
const AUTHOR_LIST_FORMAT = new Intl.ListFormat('en', {type: 'conjunction'});

/*
 * Helpers.
 */

/** Separate the title so reference lists can link it without linking the surrounding metadata. */
export function formatReferenceParts(source: SourceRecord): {
  before: string;
  title: string;
  after: string;
} {
  const authors = source.authors.length === 0 ? '' : `${formatAuthors(source.authors)} `;
  const venue = source.venue === undefined ? '' : ` ${endSentence(source.venue)}`;
  const licence = source.licence === undefined ? '' : ` ${endSentence(source.licence)}`;
  return {
    before: `${authors}(${source.year ?? 'n.d.'}). `,
    title: endSentence(source.title),
    after: `${venue}${licence}`
  };
}

/** Prefer an explicit URL over a DOI resolver. Link safety belongs to the rendering boundary. */
export function computeReferenceLink(source: SourceRecord): string | undefined {
  if (source.url !== undefined) {
    return source.url;
  }
  if (source.doi === undefined) {
    return undefined;
  }
  return `https://doi.org/${source.doi}`;
}

function endSentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

function formatAuthors(authors: readonly string[]): string {
  if (authors.length > MAX_FULL_AUTHORS || authors.at(-1) === BIBTEX_OTHERS) {
    return `${authors[0] ?? ''} et al.`;
  }
  return AUTHOR_LIST_FORMAT.format(authors);
}
