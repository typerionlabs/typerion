import {readFileSync} from 'node:fs';

import {expect, onTestFinished, test, vi} from 'vitest';

import {highlightReadCode} from '#/readCodeHighlight.ts';
import {token} from '#styled-system/tokens/index.js';

vi.mock('@shikijs/langs-precompiled/typescript', () => {
  throw new Error('The precompiled grammar needs the `v` flag.');
});
vi.mock('@shikijs/engine-javascript/raw', () => {
  throw new Error('The raw engine reads only precompiled grammars.');
});

/*
 * Constants.
 */

const PACKAGE_JSON = new URL('../package.json', import.meta.url);

const COMMENT_COLOR = token.var('colors.syntax.comment');

/*
 * Tests.
 */

test('a browser without the `v` flag colors code from the plain grammar', async () => {
  vi.stubGlobal('RegExp', new Proxy(RegExp, {construct: refuseUnicodeSets}));
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });

  const lines = await highlightReadCode('// note\nconst after = 1;', 'ts', new AbortController().signal);

  expect(lines?.[0]?.find(entry => entry.content.includes('note'))?.color).toBe(COMMENT_COLOR);
  expect(lines?.[1]?.find(entry => entry.content.includes('const'))?.color).not.toBe(COMMENT_COLOR);
});

test('every Shiki package is pinned to one version, as precompiled grammars are built for their engine', () => {
  const {dependencies} = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')) as {
    dependencies: Record<string, string>;
  };
  const shiki = Object.entries(dependencies).filter(([name]) => name.startsWith('@shikijs/'));

  expect(shiki.map(([name]) => name)).toEqual(expect.arrayContaining(['@shikijs/langs-precompiled']));
  expect(new Set(shiki.map(([, version]) => version)).size).toBe(1);
});

/*
 * Helpers.
 */

/** Constructs a `RegExp` as a browser before the `v` flag would, refusing that flag. */
function refuseUnicodeSets(target: RegExpConstructor, args: readonly unknown[]): object {
  const [, flags] = args;
  if (typeof flags === 'string' && flags.includes('v')) {
    throw new SyntaxError(`Invalid flags supplied to RegExp constructor '${flags}'`);
  }
  return Reflect.construct(target, args);
}
