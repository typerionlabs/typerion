import {expect, it} from 'vite-plus/test';

import {isCodeCell, isCompiledCell, isDataCell, isQueryCell, isTextCell, isWorkerCell} from '#/languages.ts';

/*
 * Constants.
 */

const CELL_KIND_PREDICATES = [
  isCodeCell,
  isCompiledCell,
  isDataCell,
  isQueryCell,
  isTextCell,
  isWorkerCell
] as const;

/*
 * Tests.
 */

it('rejects missing, runtime-only and inherited language tags', () => {
  for (const predicate of CELL_KIND_PREDICATES) {
    expect(predicate(undefined)).toBe(false);
    expect(predicate({language: 'python'})).toBe(false);
    expect(predicate({language: 'constructor'})).toBe(false);
  }
});
