import {describe, expect, it} from 'vite-plus/test';

import {computeReferenceLink, formatReferenceParts} from '#/references/sources.ts';

/*
 * Tests.
 */

describe('formatReferenceParts', () => {
  it('separates a linkable title from date, venue and licence without duplicating punctuation', () => {
    expect(
      formatReferenceParts({
        key: 'paper',
        authors: ['Milo Reed'],
        title: 'What changed?',
        year: '2024',
        venue: 'Research, Inc.',
        licence: 'CC BY 4.0',
        note: 'An acknowledgement displayed separately'
      })
    ).toEqual({
      before: 'Milo Reed (2024). ',
      title: 'What changed?',
      after: ' Research, Inc. CC BY 4.0.'
    });
  });

  it('keeps an undated anonymous reference readable without adding absent metadata', () => {
    expect(formatReferenceParts({key: 'anonymous', authors: [], title: 'A catalogue'})).toEqual({
      before: '(n.d.). ',
      title: 'A catalogue.',
      after: ''
    });
  });

  it.each([
    [['Milo Reed'], 'Milo Reed'],
    [['Milo Reed', 'Iris Hale'], 'Milo Reed and Iris Hale'],
    [['Milo Reed', 'Iris Hale', 'Nora Vale'], 'Milo Reed, Iris Hale, and Nora Vale'],
    [['Milo Reed', 'Iris Hale', 'Nora Vale', 'Leo Moss'], 'Milo Reed et al.'],
    [['Milo Reed', 'others'], 'Milo Reed et al.'],
    [['Milo Reed', 'Iris Hale', 'others'], 'Milo Reed et al.']
  ] as const)('formats author-list boundary %j', (authors, formatted) => {
    expect(formatReferenceParts({key: 'authors', authors, title: 'Title', year: '2024'}).before).toBe(
      `${formatted} (2024). `
    );
  });

  it.each(['Finished.', 'Question?', 'Exclamation!', 'Needs punctuation'])(
    'terminates each displayed part once for %s',
    text => {
      const parts = formatReferenceParts({
        key: 'punctuation',
        authors: [],
        title: text,
        venue: text,
        licence: text
      });
      const expected = text === 'Needs punctuation' ? `${text}.` : text;
      expect(parts.title).toBe(expected);
      expect(parts.after).toBe(` ${expected} ${expected}`);
    }
  );
});

describe('computeReferenceLink', () => {
  it('prefers a supplied URL and retains its query and fragment', () => {
    expect(
      computeReferenceLink({
        key: 'linked',
        authors: [],
        title: 'Linked',
        url: 'https://example.org/paper?edition=2#methods',
        doi: '10.1000/paper'
      })
    ).toBe('https://example.org/paper?edition=2#methods');
  });

  it('constructs a DOI resolver only when there is no URL', () => {
    expect(
      computeReferenceLink({
        key: 'doi',
        authors: [],
        title: 'DOI',
        doi: '10.1000/journal.2024/12'
      })
    ).toBe('https://doi.org/10.1000/journal.2024/12');
    expect(computeReferenceLink({key: 'unlinked', authors: [], title: 'Unlinked'})).toBeUndefined();
  });
});
