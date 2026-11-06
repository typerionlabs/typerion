import {describe, expect, it} from 'vite-plus/test';

import {listTypeScriptImports} from '#/cells/typeScriptCells.ts';

/*
 * Tests.
 */

describe('listTypeScriptImports', () => {
  it('reads every form of import and re-export, in order', () => {
    const source = [
      "import {radius} from 'cell:circle';",
      'import type {Unit} from "typerion:physics/constants";',
      "import 'cell:setup';",
      "export {g} from 'typerion:physics/gravity';",
      "const later = await import('typerion:math/primes');"
    ].join('\n');
    expect(listTypeScriptImports(source)?.map(entry => entry.specifier)).toEqual([
      'cell:circle',
      'typerion:physics/constants',
      'cell:setup',
      'typerion:physics/gravity',
      'typerion:math/primes'
    ]);
  });

  it("places each at its string literal's offsets, quotes included", () => {
    const source = "import {g} from 'cell:g';\nawait import('cell:h');";
    expect(listTypeScriptImports(source)?.map(entry => source.slice(entry.from, entry.to))).toEqual([
      "'cell:g'",
      "'cell:h'"
    ]);
  });

  it('leaves out an import in a comment or a string', () => {
    const source = "// import {g} from 'typerion:physics/old';\nconst note = \"import 'cell:x'\";";
    expect(listTypeScriptImports(source)).toEqual([]);
  });

  it('tells a type-only import or re-export from one that reads a value named `type`', () => {
    const source = [
      "import type {Unit} from 'cell:a';",
      "import type * as all from 'cell:b';",
      "export type {Unit} from 'cell:c';",
      "import type  from 'cell:d';",
      "import type, {g} from 'cell:e';",
      "import {type Unit} from 'cell:f';"
    ].join('\n');
    expect(listTypeScriptImports(source)?.map(entry => entry.isTypeOnly)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false
    ]);
  });

  it("reads nothing from a source the lexer can't read, as one with JSX", () => {
    expect(listTypeScriptImports("import {a} from 'cell:a';\nexport const el = <p>{a}</p>;")).toBeUndefined();
  });
});
