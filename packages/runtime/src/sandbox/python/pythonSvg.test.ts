import {afterEach, describe, expect, test} from 'vite-plus/test';

import {disposers, readCellResult, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
import {createCellFace} from '#/sandbox/cellFace.ts';
import {computeSvgDisplay, describeOversizedFigure} from '#/sandbox/figures.ts';
import {FIGURE_CAPS} from '#/schemas/limits.ts';

/*
 * Constants.
 */

const PYODIDE_TEST_TIMEOUT_MS = 90_000;

const MARKUP = '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" data-ink="blue" /></svg>';

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

describe('typerion.view.svg', () => {
  test(
    'shows the markup as the cell face, after an XML prolog and comments as TypeScript allows',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {name: 'plain', language: 'python', source: `from typerion.view import svg\nsvg('${MARKUP}')`},
        {
          name: 'prolog',
          language: 'python',
          source: `from typerion.view import svg\nsvg('<?xml version="1.0"?>\\n<!-- note -->\\n${MARKUP}')`
        }
      ]);

      expect(readResult(runtime, 'plain')).toMatchObject({
        type: 'cell-finished',
        display: {kind: 'svg', markup: MARKUP}
      });
      expect(readResult(runtime, 'prolog')).toMatchObject({type: 'cell-finished', display: {kind: 'svg'}});
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    'refuses in the words TypeScript uses, so the two languages cannot drift',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {name: 'bad', language: 'python', source: "from typerion.view import svg\nsvg('<div></div>')"},
        {
          name: 'twice',
          language: 'python',
          source: `from typerion.view import svg\nsvg('${MARKUP}')\nsvg('${MARKUP}')`
        },
        {
          name: 'late',
          language: 'python',
          source: `from typerion.view import svg, table\nsvg('${MARKUP}')\ntable([{'a': 1}])`
        }
      ]);

      expect(readError(runtime, 'bad')).toContain(
        readTypeScriptError(() => computeSvgDisplay('<div></div>'))
      );
      expect(readError(runtime, 'twice')).toContain(readTypeScriptError(() => claimTwice('SVG', 'SVG')));
      expect(readError(runtime, 'late')).toContain(readTypeScriptError(() => claimTwice('SVG', 'table')));
    },
    PYODIDE_TEST_TIMEOUT_MS
  );

  test(
    "fails a document past the SVG cap with TypeScript's sentence for it",
    async () => {
      const length = FIGURE_CAPS.svg.length + 1;
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'huge',
          language: 'python',
          source: `from typerion.view import svg\nsvg('<svg>' + 'x' * ${length - '<svg></svg>'.length} + '</svg>')`
        }
      ]);

      expect(readError(runtime, 'huge')).toContain(
        describeOversizedFigure({kind: 'svg', markup: 'x'.repeat(length)})
      );
    },
    PYODIDE_TEST_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

function readResult(runtime: Runtime, cellName: string) {
  return runtime.messages.findLast(message => readCellResult(message)?.name === cellName);
}

function readError(runtime: Runtime, cellName: string): string {
  const result = readResult(runtime, cellName);
  if (result?.type !== 'cell-failed') {
    throw new Error(`The cell did not fail: ${JSON.stringify(result)}`);
  }
  return result.error;
}

/** The message TypeScript's own check throws. */
function readTypeScriptError(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('TypeScript accepted what the test expects it to refuse.');
}

/** @throws TypeScript's refusal of a second face. */
function claimTwice(first: 'SVG', second: 'SVG' | 'table'): void {
  const face = createCellFace();
  face.claim(first, undefined);
  face.claim(second, undefined);
}
