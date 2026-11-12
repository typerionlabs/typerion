import type {Cell} from '@typerionlabs/format';
import {describe, expect, it} from 'vitest';

import {planFix} from '#/problemFixes.ts';

/*
 * Constants.
 */

const FIELDS = {read: undefined, classes: [], attributes: [], shell: undefined} as const;

/*
 * Tests.
 */

describe('planFix', () => {
  it('applies an edit fix only while its cell is the source its check read', () => {
    const cells = [code('use', 'ts', 'total = PLACES;')];
    const fix = {kind: 'edit', title: 'Import', edits: [{from: 0, to: 0, insert: 'import x;\n'}]} as const;

    expect(planFix(cells, 'use', fix, 'total = PLACES;')).toEqual({cellName: 'use', edits: fix.edits});
    expect(planFix(cells, 'use', fix, 'total = PLACE;')).toBeUndefined();
  });

  it("shares a name from the cell that defines it: Python's __all__, TypeScript's export", () => {
    const share = (cell: string, name: string) => ({kind: 'share', title: 'Share', cell, name}) as const;
    const cells = [
      code('listed', 'py', "names = ['Mars']\nhidden = 1\n__all__ = ['names']\n"),
      code('unlisted', 'py', 'hidden = 1'),
      code('typed', 'ts', 'const secret = 4;\n'),
      code('elsewhere', 'py', "print('hidden = 1')\n")
    ];

    expect(planFix(cells, 'use', share('listed', 'hidden'), undefined)?.edits).toEqual([
      {from: 46, to: 46, insert: ", 'hidden'"}
    ]);
    expect(planFix(cells, 'use', share('unlisted', 'hidden'), undefined)?.edits).toEqual([
      {from: 10, to: 10, insert: "\n__all__ = ['hidden']\n"}
    ]);
    expect(planFix(cells, 'use', share('typed', 'secret'), undefined)?.edits).toEqual([
      {from: 0, to: 0, insert: 'export '}
    ]);
    expect(planFix(cells, 'use', share('elsewhere', 'hidden'), undefined)).toBeUndefined();
  });
});

/*
 * Helpers.
 */

function code(name: string, language: 'ts' | 'py', source: string): Cell {
  return {...FIELDS, name, language, source};
}
