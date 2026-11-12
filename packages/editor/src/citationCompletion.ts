/*
 * Citation keys offered as an author types one in a text cell, from the notebook's sources, with a way
 * to add a new source there and cite it at once.
 */

import type {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource
} from '@codemirror/autocomplete';

import type {CitationSources} from '#/types/source.ts';

/*
 * Constants.
 */

/** A citation's key being typed, after its `[@`, or after a `; @` that starts another source in it. */
const CITATION_BEFORE_PATTERN = /\[@(?:[^\]\n]*;\s*@)?[\w:.#$%&+?<>~/-]*$/;

/** The key being typed, at the end of what the pattern above matched. */
const TYPED_KEY_PATTERN = /[\w:.#$%&+?<>~/-]*$/;

/** The characters a key keeps, so the menu narrows as more of one is typed. */
const KEY_CHARACTERS = /^[\w:.#$%&+?<>~/-]*$/;

/** A new source's key, numbered from 1 past those the sources already hold. */
const NEW_SOURCE_PREFIX = 'source';

/*
 * Helpers.
 */

/** Keys after `[@`, each with its source's title, and New source…, which adds one and cites it. */
export function citationCompletionSource(sources: CitationSources): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const citation = context.matchBefore(CITATION_BEFORE_PATTERN);
    if (citation === null) {
      return null;
    }
    const known: readonly Completion[] = sources
      .list()
      .map(source => ({label: source.key, detail: source.title, type: 'constant'}));
    const addSource: Completion = {
      label: 'New source…',
      detail: 'Adds an entry to the Sources',
      type: 'keyword',
      apply: (view, _completion, from, to) => {
        view.dispatch({changes: {from, to, insert: sources.add()}});
      }
    };
    return {
      from: citation.to - (TYPED_KEY_PATTERN.exec(citation.text)?.[0].length ?? 0),
      options: [...known, addSource],
      validFor: KEY_CHARACTERS
    };
  };
}

/** The first `source<n>` the sources don't hold yet. */
export function computeNewSourceKey(keys: ReadonlySet<string>): string {
  const number = Array.from({length: keys.size + 1}, (_, index) => index + 1).find(
    candidate => !keys.has(`${NEW_SOURCE_PREFIX}${candidate}`)
  );
  return `${NEW_SOURCE_PREFIX}${number ?? keys.size + 1}`;
}

/** `bibtex` with an entry for `key` after it, a title and a link to fill in, set off by a blank line. */
export function appendEmptySource(bibtex: string, key: string): string {
  return `${bibtex}${computeEntrySeparator(bibtex)}@misc{${key},\n  title = {},\n  url = {}\n}\n`;
}

function computeEntrySeparator(bibtex: string): string {
  if (bibtex.trim() === '' || bibtex.endsWith('\n\n')) {
    return '';
  }
  return bibtex.endsWith('\n') ? '\n' : '\n\n';
}
