import {prepareTextHeadings} from '@typerionlabs/format/heading-preparation';
import {expect, test} from 'vitest';

import {renderTextTemplate} from '#/textRendering.ts';

/*
 * Tests.
 */

test('old prepared headings gain the same ids as new prose, including images, entities and live formulas', async () => {
  const source =
    '## ![A **chart**](https://example.test/chart.png) &amp; `code`\n\n## Count ${cell.a.count}\n\n## Formula $x + ${cell.a.count}$\n\n## ![Plot ${cell.a.count}](https://example.test/chart.png)';
  const template = await renderTextTemplate(source);
  const old = {
    ...template,
    html: template.html.replace(/ id="[^"]*" data-heading="\d+" tabindex="-1"/gu, '')
  };
  const prepared = prepareTextHeadings(old);
  expect(prepared.html).toBe(template.html);
  expect(prepared.headings).toEqual([
    'a-chart--code',
    'count-cellacount',
    'formula-x--cellacount',
    'plot-cellacount'
  ]);
});

test('an earlier literal suffix and a note heading reserve ids before the next cell', () => {
  const used = new Set<string>();
  const first = prepareTextHeadings(
    {
      html: '<h2>Results</h2><h3>Results-1</h3>',
      notes: [{id: 'detail', html: '<h2>Results</h2>'}],
      slots: []
    },
    used
  );
  const later = prepareTextHeadings({html: '<h2>Results</h2>', notes: [], slots: []}, used);
  expect(first.html).toContain('id="results-1"');
  expect(first.notes[0]?.html).toContain('id="results-2"');
  expect(later.html).toContain('id="results-3"');
});
