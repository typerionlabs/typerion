import {readNotebookFile} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computeNotebookProgram} from '#/notebookProgram.ts';
import {computeCellReferences} from '#/references.ts';
import {computePosition} from '#/sourcePositions.ts';
import type {TypeScriptLocation} from '#/types/language.ts';

/*
 * Constants.
 */

const NOTEBOOK = readNotebookFile(`---
typerion: 1
title: 'Referenced'
summary: ''
---

\`\`\`csv {#planets}
name,moons
Saturn,146
\`\`\`

\`\`\`ts {#orbit}
export const period = 365.25;
\`\`\`

<!-- cell caption -->
A year lasts \${cell.orbit.period} days.
`).notebook;

const PROGRAM = await computeNotebookProgram(NOTEBOOK?.cells ?? [], []);

/*
 * Tests.
 */

describe('computeCellReferences', () => {
  it("places uses in a cell and in a text cell's live value, once each, and drops a data cell's module", () => {
    const period = locate('orbit', 'period');

    const references = computeCellReferences(
      [locate('caption', 'period'), period, period, locate('planets', 'rows')],
      PROGRAM,
      PROGRAM.files
    );

    expect(
      references.places.map(({cell, source, spans}) => ({
        cell,
        words: spans.map(span => source.slice(span.from, span.to))
      }))
    ).toEqual([
      {cell: 'orbit', words: ['period']},
      {cell: 'caption', words: ['period']}
    ]);
    expect(references.places[1]?.source).toBe(NOTEBOOK?.cells.find(cell => cell.name === 'caption')?.source);
  });
});

/*
 * Helpers.
 */

/** The last `name` in a cell's module in the program, as the language service would point at it. */
function locate(cellName: string, name: string): TypeScriptLocation {
  const path = PROGRAM.cells.find(cell => cell.name === cellName)?.path ?? '';
  const text = PROGRAM.files.get(path) ?? '';
  const from = text.lastIndexOf(name);
  return {path, range: {start: computePosition(text, from), end: computePosition(text, from + name.length)}};
}
