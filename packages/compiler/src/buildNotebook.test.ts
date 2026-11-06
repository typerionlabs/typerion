import {readdirSync, readFileSync} from 'node:fs';

import {readNotebookFile} from '@typerionlabs/format';
import type {CellPosition, Notebook} from '@typerionlabs/format';
import {beforeAll, describe, expect, it} from 'vite-plus/test';

import {buildNotebook} from '#/buildNotebook.ts';
import type {CompileTools} from '#/compileTools.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import type {FakeResponse} from '#/fakeFetch.fixture.ts';
import {loadCompileTools} from '#/node.ts';
import type {BuildResult, DependencyResolution, DependencyResolver} from '#/types/compile.ts';

/*
 * Types.
 */

/**
 * A fixture's expected result: its problems at file lines, each cell's JavaScript when it builds, and
 * what it resolved of npm when it imports a package.
 */
type Expected = {
  readonly problems: readonly unknown[];
  readonly javascript?: Readonly<Record<string, string>>;
  readonly packages?: {
    readonly moduleUrls: Readonly<Record<string, string>> | undefined;
    readonly lockAdditions: unknown;
    readonly failures: readonly unknown[];
  };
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

/**
 * esm.sh's answers for the fixtures' packages, recorded 2026-11-06, beside two it can't be relied on to
 * give: an outage, and a JSX runtime small enough to keep in the repo.
 */
const ESM_SH_RESPONSES: Readonly<Record<string, FakeResponse>> = {
  ...(JSON.parse(readFileSync(new URL('esm-sh.responses.json', FIXTURES), 'utf8')) as Record<
    string,
    FakeResponse
  >),
  'HEAD https://esm.sh/registry-down?target=es2022': {status: 503},
  'HEAD https://esm.sh/react/jsx-runtime?target=es2022': {
    headers: {
      'x-esm-path': '/react@19.3.1/es2022/jsx-runtime.mjs',
      'x-typescript-types': 'https://esm.sh/@types/react@19.3.0/jsx-runtime.d.ts'
    }
  },
  'GET https://esm.sh/@types/react@19.3.0/jsx-runtime.d.ts': {
    text: [
      'export namespace JSX {',
      '  type Element = unknown;',
      '  interface IntrinsicElements { [name: string]: Record<string, unknown> }',
      '}',
      'export declare function jsx(type: unknown, props: unknown): JSX.Element;',
      'export declare function jsxs(type: unknown, props: unknown): JSX.Element;',
      'export declare const Fragment: unknown;'
    ].join('\n')
  }
};

/** Past the ceiling on one declaration file's size. */
const TOO_LARGE_BYTES = 8_000_001;

const resolveNode: DependencyResolver = specifier =>
  Promise.resolve(NODES.get(specifier) ?? {kind: 'missing'});

/*
 * Tests.
 */

// Shuffled, since the cases share one compiler as a run of `check` does, and no case may depend on
// what an earlier one left in it.
describe.shuffle('buildNotebook', () => {
  // `let` because the compiler loads once, and the cases share its session, as a run of `check` does.
  let tools: CompileTools;

  beforeAll(async () => {
    tools = await loadCompileTools({fetch: createFakeFetch(ESM_SH_RESPONSES)});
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

describe('buildNotebook across builds', () => {
  it('asks again, once online, for a JSX runtime that only the check found missing', async () => {
    const isOnline = {value: false};
    const answer = createFakeFetch(ESM_SH_RESPONSES);
    const offlineThenOnline = (async (input: string | URL | Request, init?: RequestInit) => {
      if (!isOnline.value) {
        throw new TypeError('Failed to fetch');
      }
      return answer(input, init);
    }) as typeof fetch;
    const tools = await loadCompileTools({fetch: offlineThenOnline});
    const notebook = readNotebook('export const box = <div className="card">Hi</div>;');

    const offline = await buildNotebook(tools, notebook, resolveNode);
    isOnline.value = true;
    const online = await buildNotebook(tools, notebook, resolveNode);

    expect(offline.problems.map(problem => problem.code)).toContain('package-unreachable');
    expect(online.problems).toEqual([]);
  });

  it('types a package too large to read as `any` with a warning, never an error', async () => {
    const tools = await loadCompileTools({
      fetch: createFakeFetch({
        'HEAD https://esm.sh/big?target=es2022': {
          headers: {
            'x-esm-path': '/big@1.0.0/es2022/big.mjs',
            'x-typescript-types': 'https://esm.sh/big@1.0.0/index.d.ts'
          }
        },
        'GET https://esm.sh/big@1.0.0/index.d.ts': {
          headers: {'content-length': String(TOO_LARGE_BYTES)}
        }
      })
    });
    const notebook = readNotebook("import {big} from 'big';\n\nexport const value: number = big;");

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems.map(problem => `${problem.severity} ${problem.code}`)).toEqual([
      'warning package-types-truncated'
    ]);
    expect(result.built).toBeDefined();
  });
});

/*
 * Helpers.
 */

/** A notebook of one TypeScript cell. */
function readNotebook(source: string): Notebook {
  const read = readNotebookFile(
    `---\ntyperion: 1\ntitle: 'One cell'\nsummary: ''\n---\n\n\`\`\`ts {#cell-1}\n${source}\n\`\`\`\n`
  );
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0].code}.`);
  }
  return read.notebook;
}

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
  const packages = describePackages(result);
  const javascript =
    result.built === undefined ? undefined : Object.fromEntries(result.built.javascriptByCell);
  if (packages === undefined) {
    return javascript === undefined ? {problems} : {problems, javascript};
  }
  return javascript === undefined ? {problems, packages} : {problems, javascript, packages};
}

/** What the build resolved of npm, or `undefined` for a notebook that imports no package. */
function describePackages(result: BuildResult): Expected['packages'] {
  const moduleUrls =
    result.built === undefined ? undefined : Object.fromEntries(result.built.moduleUrlByPackage);
  const isEmpty =
    Object.keys(moduleUrls ?? {}).length === 0 &&
    Object.keys(result.lockAdditions).length === 0 &&
    result.packageFailures.length === 0;
  if (isEmpty) {
    return undefined;
  }
  return {moduleUrls, lockAdditions: result.lockAdditions, failures: result.packageFailures};
}
