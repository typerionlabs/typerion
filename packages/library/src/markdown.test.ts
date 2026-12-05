import {describe, expect, test} from 'vite-plus/test';

import {writeConstantsMarkdown} from '#/markdown.ts';
import type {ConstantsSet} from '#/types/constants.ts';

/*
 * Constants.
 */

const set: ConstantsSet = {
  workspace: 'science',
  name: 'example',
  title: 'Example constants',
  summary: 'A collection of values.',
  constants: [
    {
      name: 'ACCELERATION',
      value: 9.80665,
      unit: 'm/s2',
      source: 'Defined',
      status: {kind: 'defined'},
      provenance: {edition: 'Standard 2022', entry: 'Acceleration', decimal: '9.80665'},
      cites: 'standard',
      description: 'Standard | acceleration'
    },
    {
      name: 'RATIO',
      value: 1.25,
      unit: '1',
      source: 'Measured',
      description: 'A ratio',
      status: {kind: 'measured', uncertainty: 0.01},
      provenance: {edition: 'Standard 2022', entry: 'Ratio', decimal: '1.25'}
    }
  ],
  sources: [
    {
      key: 'standard',
      authors: ['A. Author'],
      title: 'Standard',
      year: '2022',
      doi: '10.1234/example',
      licence: 'CC BY',
      note: 'A note.'
    }
  ]
};

/*
 * Tests.
 */

describe('writeConstantsMarkdown', () => {
  test('derives imports, table values and references from the set', () => {
    const markdown = writeConstantsMarkdown(set, {pageUrl: 'https://example.test/constants'});
    expect(markdown).toContain("import {ACCELERATION} from 'typerion:science/example';");
    expect(markdown).toContain('from typerion.science.example import ACCELERATION');
    expect(markdown).toContain('typerion.science.example::ACCELERATION');
    expect(markdown).toContain('https://example.test/constants');
    const rows = markdown.split('\n').filter(line => line.startsWith('| `'));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Standard \\| acceleration');
    expect(rows[0]).toContain('Exact by definition.');
    expect(rows[1]).toContain('Standard uncertainty: 0.01.');
    expect(markdown).toContain(
      '[standard] A. Author (2022). [Standard.](https://doi.org/10.1234/example) CC BY. A note.'
    );
  });

  test('includes only a host-supplied suggestion and omits absent sources', () => {
    const markdown = writeConstantsMarkdown(
      {...set, constants: [], sources: []},
      {
        pageUrl: '/example',
        suggestLine: 'Suggest a constant here.'
      }
    );
    expect(markdown).toContain('Suggest a constant here.');
    expect(markdown).not.toContain('## Sources');
    expect(markdown).not.toContain('## Import');
  });

  test('prefers source URLs over DOI links', () => {
    const source = {...set.sources[0]!, url: 'https://example.test/source'};
    const markdown = writeConstantsMarkdown({...set, sources: [source]}, {pageUrl: '/example'});
    expect(markdown).toContain('[Standard.](https://example.test/source)');
    expect(markdown).not.toContain('https://doi.org/');
  });
});
