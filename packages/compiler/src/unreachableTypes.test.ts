import {readFile} from 'node:fs/promises';

import {expect, it} from 'vite-plus/test';

import {computeBaseFiles, PROGRAM_ROOT} from '#/notebookProgram.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';
import {computeUnreachableImports, filterUnreachableTypeDiagnostics} from '#/unreachableTypes.ts';

/*
 * Constants.
 */

const SOURCE_PATH = `${PROGRAM_ROOT}/cells/source.tsx`;
const SOURCE = `import sdk from 'unavailable/subpath';
export type Row = sdk.Row;
export const rows = sdk.load<Row[]>();
export const ids = rows.map(({id}) => id);
export const wrong: number = 'four';
export function identity(value) { return value; }
export function local(sdk: any) { return sdk.map(value => value); }
export function describe(error: unknown) {
  if (sdk.checkError(error) && error.response !== undefined) {
    return error.response.status;
  }
  return error.message;
}
export function tooLate(error: unknown) {
  if (error.response && sdk.checkError(error)) { return true; }
  return false;
}
export function either(error: unknown) {
  if (sdk.checkError(error) || true) { return error.response; }
}
export type Handler = sdk.Handler;
export const handler: Handler = value => value;
export const result = sdk.read(), independent = value => value;
`;

/*
 * Tests.
 */

it('includes authored module imports in JSX without absorbing compiler-injected imports or ordinary strings', () => {
  const source = `import sdk from 'unavailable/subpath';
export {value} from 'forwarded';
export const loaded = import('lazy');
export type Row = import('types').Row;
export const label = 'react/jsx-runtime';
export const node = <div>{label}</div>;
`;
  const unavailable = new Set(['unavailable/subpath', 'forwarded', 'lazy', 'types', 'react/jsx-runtime']);
  expect([...computeUnreachableImports(new Map([[SOURCE_PATH, source]]), unavailable)]).toEqual([
    'unavailable/subpath',
    'forwarded',
    'lazy',
    'types'
  ]);
});

it('omits only inference that reaches unavailable types, following the real lexical definitions', async () => {
  const diagnostics = await checkSource(SOURCE, new Set(['unavailable/subpath']));
  expect(diagnostics.map(({code, text}) => ({code, text}))).toEqual([
    {code: 2322, text: "Type 'string' is not assignable to type 'number'."},
    {code: 7006, text: "Parameter 'value' implicitly has an 'any' type."},
    {code: 7006, text: "Parameter 'value' implicitly has an 'any' type."},
    {code: 18046, text: "'error' is of type 'unknown'."},
    {code: 18046, text: "'error' is of type 'unknown'."},
    {code: 18046, text: "'error' is of type 'unknown'."},
    {code: 7006, text: "Parameter 'value' implicitly has an 'any' type."}
  ]);
});

it('keeps ordinary untyped API mistakes when no declarations failed to download', async () => {
  const source = `export const rows: any = [];
export const ids = rows.map(({id}) => id);
export function describe(error: unknown) { return error.message; }
`;
  const diagnostics = await checkSource(source, new Set());
  expect(diagnostics.map(diagnostic => diagnostic.code)).toEqual([7031, 18046]);
});

/*
 * Helpers.
 */

/** @sideEffect Loads the real checker and opens a short-lived session. */
async function checkSource(source: string, unreachable: ReadonlySet<string>) {
  const checker = await loadTsrsChecker(await readFile(new URL('./vendor/tsrs/tsrs.wasm', import.meta.url)));
  const base = computeBaseFiles({
    packages: new Map(),
    declarationFiles: new Map(),
    revision: '',
    unreachable
  });
  const session = checker.startSession(PROGRAM_ROOT, base.files);
  try {
    session.open(SOURCE_PATH, source);
    const checked = await session.check([SOURCE_PATH]);
    return filterUnreachableTypeDiagnostics(
      checked.diagnostics,
      new Map([...Object.entries(base.files), [SOURCE_PATH, source]]),
      session,
      unreachable
    );
  } finally {
    session.dispose();
  }
}
