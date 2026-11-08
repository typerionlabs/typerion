import {describe, expect, it} from 'vite-plus/test';

import {parseBibtex} from '#/references/bibtex.ts';

/*
 * Tests.
 */

describe('parseBibtex', () => {
  it('reads braced, quoted, bare and concatenated values without losing entry or key offsets', () => {
    const entryText = `@Article{  orbit:2024/a ,
  TITLE = "The {outer} orbit" # { --- } # {revisited},
  author = {Milo Reed and Hale, milo},
  year = 2024,
  journal = {Astrophysics {Letters}},
  url = {https://example.org/papers/orbit},
  doi = {10.1000/orbit},
  license = {CC BY 4.0},
  note = {Use with attribution},
}`;
    const prefix = '🌍 References follow.\n';
    const text = `${prefix}${entryText}\nEnd of bibliography.`;
    const result = parseBibtex(text);
    expect(result.problems).toEqual([]);
    expect(result.entries).toHaveLength(1);
    const [entry] = result.entries;
    expect(entry).toMatchObject({
      from: prefix.length,
      to: prefix.length + entryText.length,
      keyFrom: text.indexOf('orbit:2024/a'),
      keyTo: text.indexOf('orbit:2024/a') + 'orbit:2024/a'.length,
      record: {
        key: 'orbit:2024/a',
        authors: ['Milo Reed', 'milo Hale'],
        title: 'The outer orbit — revisited',
        year: '2024',
        venue: 'Astrophysics Letters',
        url: 'https://example.org/papers/orbit',
        doi: '10.1000/orbit',
        licence: 'CC BY 4.0',
        note: 'Use with attribution'
      }
    });
  });

  it('balances nested braces and escaped delimiters and protects quotes inside braces', () => {
    const result = parseBibtex(String.raw`@misc{braces,
  title = {A {nested {title}} with \{escaped\} delimiters},
}
@misc(quoted, title = "A {\"o} in quotes", year = 2023)`);
    expect(result.problems).toEqual([]);
    expect(result.entries.map(entry => entry.record)).toMatchObject([
      {key: 'braces', title: 'A nested title with escaped delimiters'},
      {key: 'quoted', title: 'A ö in quotes', year: '2023'}
    ]);
  });

  it('protects field values in parenthesized entries and retains the following entry', () => {
    const entries = [
      '@misc(p, title={The interval (0,1]})',
      '@misc(q, title="A closing ) stays in its value")',
      '@misc{after, title={Following entry}}'
    ];
    const text = entries.join('\n');
    const result = parseBibtex(text);
    expect(result.problems).toEqual([]);
    expect(result.entries.map(entry => text.slice(entry.from, entry.to))).toEqual(entries);
    expect(result.entries.map(entry => entry.record.title)).toEqual([
      'The interval (0,1]',
      'A closing ) stays in its value',
      'Following entry'
    ]);
  });

  it('preserves link identifiers separately from display typography', () => {
    const result = parseBibtex(String.raw`@misc{links,
  title={A -- B},
  url={https://example.test/~milo/a--b?q=x---y\&page=two\_parts},
  doi={10.1000/part--a~b\_c}
}`);
    expect(result.problems).toEqual([]);
    expect(result.entries[0]?.record).toMatchObject({
      title: 'A – B',
      url: 'https://example.test/~milo/a--b?q=x---y&page=two_parts',
      doi: '10.1000/part--a~b_c'
    });
  });

  it('keeps inherited object names as unknown LaTeX commands', () => {
    const result = parseBibtex(String.raw`@misc{commands, title={\constructor{word} \toString{text}}}`);
    expect(result.problems).toEqual([]);
    expect(result.entries[0]?.record.title).toBe(String.raw`\constructorword \toStringtext`);
  });

  it('keeps braced organizations whole and reorders suffixes without splitting protected commas', () => {
    const result = parseBibtex(`@book{names,
  title = {A catalogue},
  author = {{Research and Development, Inc.} and Reed, Jr, Milo and {de la Cruz}, milo and others}
}`);
    expect(result.problems).toEqual([]);
    expect(result.entries[0]?.record.authors).toEqual([
      'Research and Development, Inc.',
      'Milo Reed Jr',
      'milo de la Cruz',
      'others'
    ]);
  });

  it('uses editors only when the author field is absent and ignores empty author segments', () => {
    const result = parseBibtex(`@book{editors, title={Collected work}, editor={Reed, Milo and Hale, milo}}
@book{authors, title={Original work}, author={  and Milo Reed and  }, editor={Ignored Editor}}
@book{anonymous, title={Anonymous work}, author={}, editor={Ignored Editor}}`);
    expect(result.problems).toEqual([]);
    expect(result.entries.map(entry => entry.record.authors)).toEqual([
      ['Milo Reed', 'milo Hale'],
      ['Milo Reed'],
      []
    ]);
  });

  it.each([
    [String.raw`{\"o} {\'e} {\^i} {\~n}`, 'ö é î ñ'],
    ['{\\`a}', 'à'],
    [String.raw`{\=a} {\.z} {\c{c}} {\u{g}} {\v{c}} {\H{o}}`, 'ā ż ç ğ č ő'],
    [
      String.raw`\ss{} \o{} \O{} \aa{} \AA{} \ae{} \AE{} \oe{} \OE{} \l{} \L{} \i{}`,
      'ß ø Ø å Å æ Æ œ Œ ł Ł ı'
    ],
    [String.raw`A\&B \%{} \_{} ~ -- --- {kept}   spacing`, 'A&B % _ – — kept spacing'],
    [String.raw`\unknown{word}`, String.raw`\unknownword`]
  ])('normalizes LaTeX display text in %s', (raw, expected) => {
    const result = parseBibtex(`@misc{latex, title = {${raw}}}`);
    expect(result.problems).toEqual([]);
    expect(result.entries[0]?.record.title).toBe(expected);
  });

  it('preserves spaces after escaped control symbols while consuming accent arguments', () => {
    const result = parseBibtex(String.raw`@misc{spaces,
  title = {A \& B costs 5\% of the total \_ value, with \" o accents}
}`);
    expect(result.problems).toEqual([]);
    expect(result.entries[0]?.record.title).toBe('A & B costs 5% of the total _ value, with ö accents');
  });

  it('applies publication, date, licence and repeated-field precedence independently of field order', () => {
    const result = parseBibtex(`@misc{preferred,
  publisher={Publisher}, booktitle={Book}, journal={Journal}, journaltitle={Alternate journal},
  date={2024-03-12}, year={2023}, license={Fallback licence}, licence={Preferred licence},
  title={Earlier title}, title={Final title}
}
@misc{fallback, title={Fallback}, date={2022-10}, institution={Institute}, license={CC0}}
@misc{minimal, title={Only title}}`);
    expect(result.problems).toEqual([]);
    expect(result.entries.map(entry => entry.record)).toEqual([
      {
        key: 'preferred',
        authors: [],
        title: 'Final title',
        year: '2023',
        venue: 'Journal',
        url: undefined,
        doi: undefined,
        licence: 'Preferred licence',
        note: undefined
      },
      {
        key: 'fallback',
        authors: [],
        title: 'Fallback',
        year: '2022',
        venue: 'Institute',
        url: undefined,
        doi: undefined,
        licence: 'CC0',
        note: undefined
      },
      {
        key: 'minimal',
        authors: [],
        title: 'Only title',
        year: undefined,
        venue: undefined,
        url: undefined,
        doi: undefined,
        licence: undefined,
        note: undefined
      }
    ]);
  });

  it('skips complete balanced comments including apparent entries inside them', () => {
    const result = parseBibtex(`Text outside entries is ignored.
@CoMmEnT{A {nested} note containing @misc{hidden, title={Hidden}}}
@comment(A balanced (parenthesized) comment)
@custom{visible, title={Visible}}`);
    expect(result.problems).toEqual([]);
    expect(result.entries.map(entry => entry.record.key)).toEqual(['visible']);
  });

  it('diagnoses unsupported directives at their whole-entry spans and continues after each', () => {
    const unsupported = ['@string{abbr = {Journal}}', '@PREAMBLE{"A preamble"}'];
    const text = [...unsupported, '@misc{valid, title={Kept}}'].join('\n');
    const result = parseBibtex(text);
    expect(result.entries.map(entry => entry.record.key)).toEqual(['valid']);
    expect(result.problems.map(problem => text.slice(problem.from, problem.to))).toEqual(unsupported);
  });

  it('retains the first valid duplicate, does not reserve invalid entries, and treats key case distinctly', () => {
    const text = `@misc{same, note={No title}}
@misc{same, title={First}}
@misc{ same , title={Duplicate}}
@misc{Same, title={Distinct}}`;
    const result = parseBibtex(text);
    expect(result.entries.map(entry => [entry.record.key, entry.record.title])).toEqual([
      ['same', 'First'],
      ['Same', 'Distinct']
    ]);
    expect(
      result.problems.map(problem => ({
        from: problem.from,
        to: problem.to,
        text: text.slice(problem.from, problem.to)
      }))
    ).toEqual([
      {from: text.indexOf('same'), to: text.indexOf('same') + 4, text: 'same'},
      {from: text.lastIndexOf('same'), to: text.lastIndexOf('same') + 4, text: 'same'}
    ]);
  });

  it.each(['bad key', '-leading', 'trailing-', ':leading', 'key.'])(
    'rejects invalid citation key %s without losing the next entry',
    key => {
      const text = `@misc{ ${key} , title={Rejected}}\n@misc{valid, title={Kept}}`;
      const result = parseBibtex(text);
      expect(result.entries.map(entry => entry.record.key)).toEqual(['valid']);
      expect(result.problems.map(problem => text.slice(problem.from, problem.to))).toEqual([key]);
    }
  );

  it('marks an absent key at the entry header and resumes at the next complete entry', () => {
    const text = '@misc{, title={Missing key}}\n@misc{valid, title={Kept}}';
    const result = parseBibtex(text);
    expect(result.entries.map(entry => entry.record.key)).toEqual(['valid']);
    expect(result.problems).toMatchObject([{from: 0, to: '@misc{'.length}]);
  });

  it.each([
    ['@not-an-entry', '@not-an-entry'],
    ['@misc{bad, title {Missing equals}}', 'title {Missing equals}'],
    ['@misc{bad, title = }', 'title = '],
    ['@misc{bad, title = "Unclosed quote}', 'title = "Unclosed quote'],
    ['@misc{bad, title = {Part} # }', 'title = {Part} # '],
    ['@misc{bad, title = {   }}', 'bad']
  ])('recovers from malformed input %s and marks only its failing span', (invalid, span) => {
    const text = `@misc{before, title={Before}}\n${invalid}\n@misc{after, title={After}}`;
    const result = parseBibtex(text);
    expect(result.entries.map(entry => entry.record.key)).toEqual(['before', 'after']);
    expect(result.problems.map(problem => text.slice(problem.from, problem.to))).toEqual([span]);
  });

  it.each(['@misc{open, title={Unclosed', '@misc(open, title={Closed title}'])(
    'marks an unclosed entry through EOF in %s and retains earlier entries',
    open => {
      const prefix = '@misc{before, title={Before}}\n';
      const text = `${prefix}${open}`;
      const result = parseBibtex(text);
      expect(result.entries.map(entry => entry.record.key)).toEqual(['before']);
      expect(result.problems).toMatchObject([{from: prefix.length, to: text.length}]);
    }
  );
});
