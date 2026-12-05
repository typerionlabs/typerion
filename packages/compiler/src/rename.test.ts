import {readNotebookFile} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computeNotebookProgram} from '#/notebookProgram.ts';
import {checkRenameName, computeRenameOutcome} from '#/rename.ts';
import type {TypeScriptTextEdit} from '#/types/language.ts';

/*
 * Constants.
 */

const CELLS = readNotebookFile(`---
typerion: 1
title: 'Renamed'
summary: ''
---

\`\`\`ts {#speed}
const speed = 1;
\`\`\`
`).notebook?.cells;

const PROGRAM = await computeNotebookProgram(CELLS ?? [], []);

const PATH = PROGRAM.cells[0]?.path ?? '';

/*
 * Tests.
 */

describe('checkRenameName', () => {
  it("accepts a name every language a cell shares in can write, and says why it can't take any other", () => {
    expect(checkRenameName('velocity_2')).toBeUndefined();
    expect(checkRenameName('__typerionTicks')).toBe(
      "Names that start with `__typerion` are Typerion's own, so a cell can't use one."
    );
    for (const reserved of ['class', 'lambda', 'None', 'def', 'implements']) {
      expect(checkRenameName(reserved)).toBe(`\`${reserved}\` is a reserved word in Python or TypeScript.`);
    }
    for (const unwritable of ['top speed', '$velocity', '2nd']) {
      expect(checkRenameName(unwritable)).toBe(
        'Use letters, digits and underscores, not starting with a digit.'
      );
    }
  });
});

describe('computeRenameOutcome', () => {
  it("gives a cell's edits once each, in order, with the source they apply to", () => {
    const outcome = computeRenameOutcome(
      {kind: 'renamed', editsByPath: new Map([[PATH, [edit(6, 11, 'pace'), edit(6, 11, 'pace')]]])},
      PROGRAM,
      PROGRAM.files
    );

    expect(outcome).toEqual({
      kind: 'renamed',
      changes: [{cell: 'speed', source: 'const speed = 1;', edits: [{from: 6, to: 11, insert: 'pace'}]}]
    });
  });

  it('refuses edits that change one place two ways', () => {
    const outcome = computeRenameOutcome(
      {kind: 'renamed', editsByPath: new Map([[PATH, [edit(6, 11, 'pace'), edit(8, 12, 'rate')]]])},
      PROGRAM,
      PROGRAM.files
    );

    expect(outcome.kind).toBe('refused');
  });
});

/*
 * Helpers.
 */

/** An edit of the cell's one line, from `from` to `to`. */
function edit(from: number, to: number, newText: string): TypeScriptTextEdit {
  return {range: {start: {line: 0, character: from}, end: {line: 0, character: to}}, newText};
}
