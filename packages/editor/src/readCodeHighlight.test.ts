import {expect, onTestFinished, test, vi} from 'vitest';

import {highlightReadCode} from '#/readCodeHighlight.ts';
import {token} from '#styled-system/tokens/index.js';

vi.mock('@shikijs/langs-precompiled/typescript', () => {
  throw new Error('The precompiled grammar needs the `v` flag.');
});

/*
 * Constants.
 */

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

test('server preparation colors code without browser scheduling APIs', async () => {
  vi.stubGlobal('scheduler', undefined);
  vi.stubGlobal('MessageChannel', undefined);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const source = '// Preparation\nconst count = 42;';
  const lines = await highlightReadCode(source, 'ts', new AbortController().signal);
  expect(lines?.map(line => line.map(entry => entry.content).join('')).join('\n')).toBe(source);
  expect(lines?.[0]?.find(entry => entry.content.includes('Preparation'))?.color).toBe(COMMENT_COLOR);
});

test('Lua long comments retain their matching bracket level', async () => {
  const source = '--[=[\ncomment ]]\nstill comment\n]=]\nlocal value = 1';
  const lines = await highlightReadCode(source, 'lua', new AbortController().signal);

  expect(lines?.[2]?.find(entry => entry.content.includes('still comment'))?.color).toBe(COMMENT_COLOR);
  expect(lines?.[4]?.find(entry => entry.content.includes('local'))?.color).not.toBe(COMMENT_COLOR);
});

/*
 * Helpers.
 */

/** Constructs a `RegExp` as a browser before Unicode sets and inline modifiers would. */
function refuseUnicodeSets(target: RegExpConstructor, args: readonly unknown[]): object {
  const [pattern, flags] = args;
  if (typeof pattern === 'string' && /\(\?[ims-]+:/.test(pattern)) {
    throw new SyntaxError('Inline modifiers are not supported.');
  }
  if (typeof flags === 'string' && flags.includes('v')) {
    throw new SyntaxError(`Invalid flags supplied to RegExp constructor '${flags}'`);
  }
  return Reflect.construct(target, args);
}
