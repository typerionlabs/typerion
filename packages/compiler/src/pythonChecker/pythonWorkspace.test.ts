import {readFile} from 'node:fs/promises';

import {describe, expect, it} from 'vite-plus/test';

import {loadPythonChecker} from '#/pythonChecker/pythonChecker.ts';
import {computePythonLines, createPythonPosition} from '#/pythonChecker/pythonWorkspace.ts';

/*
 * Constants.
 */

const SOURCE = '😀\r\nx\ry\n';

/*
 * Tests.
 */

describe('authored Python positions', () => {
  it('keeps UTF-16 offsets across CRLF, CR, LF and the final empty line', () => {
    expect(computePythonLines(SOURCE)).toEqual([
      {from: 0, to: 2},
      {from: 4, to: 5},
      {from: 6, to: 7},
      {from: 8, to: 8}
    ]);
  });

  it('uses one-based native coordinates at line ends and the final empty line', async () => {
    await loadPythonChecker(await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)));
    const lines = computePythonLines(SOURCE);
    for (const {offset, line, column} of [
      {offset: 2, line: 1, column: 3},
      {offset: 5, line: 2, column: 2},
      {offset: 8, line: 4, column: 1}
    ]) {
      const position = createPythonPosition(lines, offset);
      try {
        expect([position?.line, position?.column]).toEqual([line, column]);
      } finally {
        position?.free();
      }
    }
  });

  it('refuses offsets between CRLF and outside authored character boundaries', () => {
    const lines = computePythonLines(SOURCE);
    for (const offset of [-1, 0.5, 3, SOURCE.length + 1]) {
      expect(createPythonPosition(lines, offset)).toBeUndefined();
    }
  });
});
