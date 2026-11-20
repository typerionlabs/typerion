import {readNotebookFile} from '@typerionlabs/format';
import {findExportsCell} from '@typerionlabs/format/cells';
import {describe, expect, it} from 'vite-plus/test';

import {readConstantsSet} from '#/catalog.ts';
import {readLibraryImportLine} from '#/importLines.ts';
import {LIBRARY_NODES, readLibraryNotebookText} from '#/notebookCatalog.ts';

/*
 * Constants.
 */

const STAR_EXPORT = /\bexport\s*\*/;

/*
 * Tests.
 */

describe('readLibraryImportLine', () => {
  it("names a TypeScript notebook's values, re-exported and renamed ones included, then its types", async () => {
    expect(await readLibraryImportLine('examples', 'stars')).toBe(
      "import {computeGlowColor, stars, measuredByName, temperatureSlider, type StarName, type Star} from 'typerion:examples/stars';"
    );
  });

  it("names a Python notebook's `__all__` on Python's import line", async () => {
    expect(await readLibraryImportLine('examples', 'exoplanets')).toBe(
      'from typerion.examples.exoplanets import warm_distance_au, systems'
    );
  });

  it('imports every constant of a set', async () => {
    const names = readConstantsSet('math', 'constants')?.constants.map(constant => constant.name) ?? [];

    expect(names.length).toBeGreaterThan(1);
    expect(await readLibraryImportLine('math', 'constants')).toBe(
      `import {${names.join(', ')}} from 'typerion:math/constants';`
    );
  });

  it('answers undefined for an address the library lacks', async () => {
    expect(await readLibraryImportLine('examples', 'nowhere')).toBeUndefined();
  });

  it("finds no `export *` in an exports cell, whose names a line can't list", async () => {
    for (const node of LIBRARY_NODES.filter(entry => entry.kind === 'notebook')) {
      const text = (await readLibraryNotebookText(node.workspace, node.name)) ?? '';
      const cell = findExportsCell(readNotebookFile(text).notebook?.cells ?? []);

      expect(cell?.source ?? '', `${node.workspace}/${node.name}`).not.toMatch(STAR_EXPORT);
    }
  });

  it('reads every node the library lists, against a build of its text', async () => {
    for (const node of LIBRARY_NODES) {
      await readLibraryImportLine(node.workspace, node.name);
    }
  });
});
