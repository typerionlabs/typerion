import {readFile} from 'node:fs/promises';

import {describe, expect, it} from 'vite-plus/test';

import {checkNotebook} from '#/checkNotebook.ts';
import {loadCompileTools} from '#/node.ts';

/*
 * Constants.
 */

const TARGET_CASES = [
  {name: 'prose heading', fragment: 'results', target: '## Results'},
  {
    name: 'first repeat across cells',
    fragment: 'results-1',
    target: '## Results\n\n<!-- cell repeat -->\n\n## Results'
  },
  {
    name: 'second repeat across cells',
    fragment: 'results-2',
    target: '## Results\n\n<!-- cell repeat -->\n\n## Results\n\n<!-- cell third -->\n\n## Results'
  },
  {name: 'reserved heading prefix', fragment: 'heading-cell-intro', target: '## cell-intro'},
  {name: 'cell anchor', fragment: 'cell-intro', target: 'A cell.'},
  {name: 'footnote', fragment: 'note-1', target: 'A note[^n].\n\n[^n]: A definition.'},
  {name: 'citation', fragment: 'source-1', target: 'A citation [@paper].'},
  {name: 'note backlink', fragment: 'intro-note-ref-1-1', target: 'A note[^n].\n\n[^n]: A definition.'},
  {name: 'scoped note', fragment: 'book-note-1', target: 'A note[^n].\n\n[^n]: A definition.'},
  {name: 'scoped citation', fragment: 'book-source-1', target: 'A citation [@paper].'},
  {
    name: 'scoped backlink',
    fragment: 'book-intro-note-ref-1-1',
    target: 'A note[^n].\n\n[^n]: A definition.'
  },
  {name: 'heading in a note definition', fragment: 'detail', target: 'A note[^n].\n\n[^n]: ## Detail'},
  {name: 'encoded Unicode', fragment: 'caf%C3%A9', target: '## Café'},
  {name: 'static formula', fragment: 'energy-e--mc2', target: '## Energy $E = mc^2$'},
  {name: 'live heading value', fragment: 'live-1--2', target: '## Live ${1 + 2}'},
  {name: 'live heading formula', fragment: 'value-x--1', target: '## Value $x = ${1}$'},
  {name: 'uncertain formula heading', fragment: 'previous-formula', target: '## $\\unknowncommand$'}
] as const;

const EXCLUSION_CASES = [
  {name: 'path', source: '[Link](other.md#absent)'},
  {name: 'host', source: '[Link](//example.test/#absent)'},
  {name: 'scheme', source: '[Link](https://example.test/#absent)'},
  {name: 'text fragment', source: '[Link](#:~:text=absent)'},
  {name: 'element and text fragment', source: '[Link](#absent:~:text=quote)'},
  {name: 'empty fragment', source: '[Link](#)'},
  {name: 'browser top', source: '[Link](#top)'},
  {name: 'browser top case', source: '[Link](#TOP)'},
  {name: 'inline code', source: '`[Link](#absent)`'},
  {name: 'fenced code', source: '~~~text\n[Link](#absent)\n~~~'},
  {name: 'indented code', source: '    [Link](#absent)'},
  {name: 'raw text', source: 'Raw #absent is not a link.'},
  {name: 'escaped raw HTML', source: '<a href="#absent">Link</a>'},
  {name: 'live destination', source: '[Link](${"#absent"})'}
] as const;

/*
 * Tests.
 */

describe('agent fragment warnings', () => {
  it.each(TARGET_CASES)('accepts $name until its target is removed', async ({fragment, target}) => {
    const linked = await check(`[Link](#${fragment})`, target);
    expect(linked.problems.filter(problem => problem.severity === 'warning')).toEqual([]);
    const removed = await check(`[Link](#${fragment})`);
    expect(removed.problems).toEqual([
      expect.objectContaining({cell: 'links', severity: 'warning', language: 'md'})
    ]);
  });

  it.each(EXCLUSION_CASES)('ignores $name', async ({source}) => {
    expect((await check(source)).problems.filter(problem => problem.severity === 'warning')).toEqual([]);
  });

  it.each([
    {fragment: 'Results', target: '## Results', hint: ' (try "#results")'},
    {fragment: 'result.s', target: '## Results', hint: ' (try "#results")'},
    {fragment: 'results-1', target: '## Results', hint: ' (try "#results")'},
    {fragment: 'results', target: '## Results-1', hint: ' (try "#results-1")'},
    {fragment: 'results1', target: '## Results-1', hint: ' (try "#results-1")'},
    {fragment: 'results-1-1', target: '## Results-1', hint: ' (try "#results-1")'},
    {fragment: 'Results', target: '## Results\n\n## Results', hint: ''}
  ])('suggests only one close match for $fragment in $target', async ({fragment, target, hint}) => {
    const checked = await check(`[Link](#${fragment})`, target);
    expect(checked.problems).toEqual([
      {
        cell: 'links',
        line: null,
        column: null,
        severity: 'warning',
        language: 'md',
        code: 'text-fragment-link',
        message: `Cell "links" links to "#${fragment}", but no heading or anchor with that name exists in this notebook${hint}.`
      }
    ]);
    expect(checked.built?.build.problems).toEqual([]);
    expect(checked.built?.build.built).toBeDefined();
  });

  it('accepts a reference definition until its heading target is removed', async () => {
    const source = '[Link][ref]\n\n[ref]: #results';
    expect((await check(source, '## Results')).problems).toEqual([]);
    expect((await check(source)).problems).toEqual([
      expect.objectContaining({cell: 'links', severity: 'warning'})
    ]);
  });

  it('checks reference-style destinations and never mistakes escaped HTML for a target', async () => {
    expect((await check('[Link][ref]\n\n[ref]: #ghost', '<span id="ghost">text</span>')).problems).toEqual([
      expect.objectContaining({
        message:
          'Cell "links" links to "#ghost", but no heading or anchor with that name exists in this notebook.'
      })
    ]);
  });

  it('runs the conformance notebook through the checker entry point', async () => {
    const source = await readFile(
      new URL('../../check/fixtures/fragment-links.typerion.md', import.meta.url),
      'utf8'
    );
    const checked = await checkSource(source);
    expect(checked.problems).toEqual([
      {
        cell: 'links',
        line: null,
        column: null,
        severity: 'warning',
        language: 'md',
        code: 'text-fragment-link',
        message:
          'Cell "links" links to "#missing", but no heading or anchor with that name exists in this notebook.'
      }
    ]);
    expect(checked.built?.build.problems).toEqual([]);
  });
});

/*
 * Helpers.
 */

function check(prose: string, target?: string) {
  return checkSource(
    [
      '---',
      'typerion: 1',
      'title: Fragment links',
      '---',
      '',
      '<!-- cell links -->',
      '',
      prose,
      '',
      ...(target === undefined ? [] : ['<!-- cell intro -->', '', target, '']),
      '```bibtex {.references}',
      '@book{paper, title = {Example}, author = {Example}, year = {2026}}',
      '```',
      ''
    ].join('\n')
  );
}

async function checkSource(source: string) {
  return checkNotebook(
    await loadCompileTools(),
    source,
    async () => ({kind: 'missing'}),
    async () => ({kind: 'skipped'})
  );
}
