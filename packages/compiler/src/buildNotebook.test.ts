import {readdirSync, readFileSync} from 'node:fs';

import {readNotebookFile} from '@typerionlabs/format';
import type {CellPosition} from '@typerionlabs/format';
import {beforeAll, describe, expect, it} from 'vite-plus/test';

import {buildNotebook} from '#/buildNotebook.ts';
import type {CompileTools} from '#/compileTools.ts';
import {loadCompileTools} from '#/node.ts';
import type {BuildResult, DependencyResolution, DependencyResolver} from '#/types/compile.ts';

/*
 * Types.
 */

/** A fixture's expected result: its problems at file lines, and each cell's JavaScript when it builds. */
type Expected = {
  readonly problems: readonly unknown[];
  readonly javascript?: Readonly<Record<string, string>>;
};

/*
 * Constants.
 */

const FIXTURES = new URL('../fixtures/', import.meta.url);

const FILE_SUFFIX = '.typerion.md';

const CASES = readdirSync(FIXTURES)
  .filter(name => name.endsWith(FILE_SUFFIX))
  .map(name => name.slice(0, -FILE_SUFFIX.length));

/** The nodes the fixtures import, as the library would resolve them. */
const NODES: ReadonlyMap<string, DependencyResolution> = new Map([
  ['typerion:physics/constants', {kind: 'found', source: 'export const speedOfLight = 299_792_458;\n'}],
  ['typerion:physics/broken', {kind: 'found', source: "export const g: number = '9.8';\n"}],
  ['typerion:physics/offline', {kind: 'failed', reason: 'the library is out of reach.'}]
]);

const resolveNode: DependencyResolver = specifier =>
  Promise.resolve(NODES.get(specifier) ?? {kind: 'missing'});

/*
 * Tests.
 */

describe('buildNotebook', () => {
  // `let` because the compiler loads once, and the cases share its session, as a run of `check` does.
  let tools: CompileTools;

  beforeAll(async () => {
    tools = await loadCompileTools();
  });

  it.each(CASES)('%s', async caseName => {
    const text = readFileSync(new URL(`${caseName}${FILE_SUFFIX}`, FIXTURES), 'utf8');
    const read = readNotebookFile(text);
    if (read.notebook === undefined) {
      throw new Error(`Expected ${caseName} to read, not ${read.problems[0].code}.`);
    }
    const result = await buildNotebook(tools, read.notebook, resolveNode);
    const expected = JSON.parse(
      readFileSync(new URL(`${caseName}.expected.json`, FIXTURES), 'utf8')
    ) as Expected;
    expect(placeInFile(result, read.positions)).toEqual(expected);
  });
});

/*
 * Helpers.
 */

/** The result as a fixture states it, with each problem's range at its lines in the file. */
function placeInFile(result: BuildResult, positions: readonly CellPosition[]): Expected {
  const problems = result.problems.map(problem => {
    const {severity, code, message} = problem;
    if (problem.kind === 'notebook') {
      return {severity, code, message};
    }
    const {cell, range} = problem;
    if (range === undefined) {
      return {cell, severity, code, message};
    }
    const firstLine = positions.find(position => position.name === cell)?.sourceLine ?? Number.NaN;
    const line = firstLine + range.line - 1;
    const endLine = firstLine + range.endLine - 1;
    return {cell, line, column: range.column, endLine, endColumn: range.endColumn, severity, code, message};
  });
  if (result.built === undefined) {
    return {problems};
  }
  return {problems, javascript: Object.fromEntries(result.built.javascriptByCell)};
}
