import {readNotebookFile} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computeDefinitionTarget} from '#/definition.ts';
import {computeNotebookProgram} from '#/notebookProgram.ts';
import {computePosition} from '#/sourcePositions.ts';

/*
 * Constants.
 */

const NOTEBOOK = readNotebookFile(`---
typerion: 1
title: 'Defined'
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

describe('computeDefinitionTarget', () => {
  it("places a definition in a text cell's module at its live value in the text", () => {
    const location = locate('caption', 'period');

    const target = computeDefinitionTarget(location, PROGRAM, PROGRAM.files);

    const caption = NOTEBOOK?.cells.find(cell => cell.name === 'caption')?.source ?? '';
    expect(target?.kind === 'cell' ? caption.slice(target.from, target.to) : target).toBe('period');
  });

  it("names what a data cell's module defines, for the editor to find in the cell", () => {
    expect(computeDefinitionTarget(locate('planets', 'rows'), PROGRAM, PROGRAM.files)).toEqual({
      kind: 'export',
      cell: 'planets',
      name: 'rows'
    });
  });

  it('leaves a definition outside the notebook as its declaration file', () => {
    const range = {start: {line: 0, character: 0}, end: {line: 0, character: 0}};

    expect(computeDefinitionTarget({path: '/lib.d.ts', range}, PROGRAM, PROGRAM.files)).toEqual({
      kind: 'declaration',
      path: '/lib.d.ts'
    });
  });

  it("names the notebook another notebook's cell belongs to, for the host to open there", () => {
    const text = 'export function computeGlowColor(kelvin: number): string {}';
    const from = text.indexOf('computeGlowColor');
    const range = {
      start: computePosition(text, from),
      end: computePosition(text, from + 'computeGlowColor'.length)
    };
    const path = '/notebook/deps/_/0a1b/examples/stars/light.tsx';

    expect(computeDefinitionTarget({path, range}, PROGRAM, new Map([[path, text]]))).toEqual({
      kind: 'node',
      specifier: 'typerion:examples/stars',
      name: 'computeGlowColor'
    });
  });
});

/*
 * Helpers.
 */

/** The last `name` in a cell's module in the program, as the language service would point at it. */
function locate(cellName: string, name: string) {
  const path = PROGRAM.cells.find(cell => cell.name === cellName)?.path ?? '';
  const text = PROGRAM.files.get(path) ?? '';
  const from = text.lastIndexOf(name);
  return {path, range: {start: computePosition(text, from), end: computePosition(text, from + name.length)}};
}
