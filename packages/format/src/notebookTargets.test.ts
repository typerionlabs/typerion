import {expect, test} from 'vite-plus/test';

import {collectNotebookTextTargets} from '#/notebookTargets.ts';
import {computeNotebookText} from '#/notebookText.ts';
import {readNotebookFile} from '#/readNotebookFile.ts';
import {parseBibtex} from '#/references/index.ts';
import {prepareTextTemplate} from '#/textPreparation.ts';
import type {PreparedTextTemplate} from '#/types/text.ts';

/*
 * Tests.
 */

test('unrendered definitions reserve heading suffixes without inventing targets or hiding their authored links', async () => {
  const first = await prepareTextTemplate('[^unused]: ## Results\n[Link](#absent)');
  const second = await prepareTextTemplate('## Results');
  const targets = collect([first, second]);
  expect(targets.ids.has('results')).toBe(false);
  expect(targets.ids.has('results-1')).toBe(true);
  expect(targets.links).toEqual([{cell: 'cell-0', destination: '#absent'}]);
});

test('a retained formula drawing makes its old heading unknowable from the current source', async () => {
  const previous = await prepareTextTemplate('## $x^2$');
  const source = '## $\\unknowncommand$';
  const fresh = await prepareTextTemplate(source);
  const retained = await prepareTextTemplate(source, {lastFormulas: previous.formulas});
  const known = collect([previous]);
  const failed = collect([fresh]);
  const stale = collect([retained]);
  expect(known.ids.has('x2')).toBe(true);
  expect(stale.ids.has('x2')).toBe(true);
  expect(failed.ids.has('x2')).toBe(false);
  expect(known.hasUncertainHeadings).toBe(false);
  expect(failed.hasUncertainHeadings).toBe(true);
  expect(stale.hasUncertainHeadings).toBe(true);
});

/*
 * Helpers.
 */

function collect(templates: readonly PreparedTextTemplate[]) {
  const source = [
    '---',
    'typerion: 1',
    'title: Targets',
    '---',
    '',
    ...templates.flatMap((template, index) => [`<!-- cell cell-${index} -->`, '', template.source, ''])
  ].join('\n');
  const notebook = readNotebookFile(source).notebook!;
  const cells = templates.map((template, index) => ({
    id: `cell-${index}`,
    anchorPrefix: `cell-${index}`,
    ...template
  }));
  const text = computeNotebookText({cells, references: {source: '', parsed: parseBibtex('')}});
  return collectNotebookTextTargets(notebook, new Map(cells.map(cell => [cell.id, cell])), text);
}
