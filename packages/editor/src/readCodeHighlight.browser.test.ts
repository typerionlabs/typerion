import {expect, onTestFinished, test, vi} from 'vitest';

import {highlightReadCode} from '#/readCodeHighlight.ts';
import {token} from '#styled-system/tokens/index.js';

/*
 * Constants.
 */

const COMMENT_COLOR = token.var('colors.syntax.comment');

/*
 * Tests.
 */

test('a comment over several lines keeps its color on each, and the code after it its own', async () => {
  const opening = Array.from({length: 10}, (_, index) => `const line${index} = ${index};`);
  const comment = ['/*', ' const hidden = 1;', ' const alsoHidden = 2;', '*/'];
  const source = [...opening, ...comment, 'const after = 3;'].join('\r\n');

  const lines = await highlightReadCode(source, 'ts', new AbortController().signal);

  expect(lines).toBeDefined();
  const tokens = lines!.flat();
  expect(tokens.map(entry => entry.content).join('')).toBe(source.replaceAll('\r\n', ''));
  for (const entry of tokens) {
    expect(source.slice(entry.offset, entry.offset + entry.content.length)).toBe(entry.content);
  }
  const commented = tokens.filter(entry => /hidden|alsoHidden/.test(entry.content));
  expect(commented.length).toBeGreaterThan(0);
  for (const entry of commented) {
    expect(entry.color).toBe(COMMENT_COLOR);
  }
  const after = tokens.find(entry => entry.content.includes('const') && entry.offset > source.indexOf('*/'));
  expect(after?.color).not.toBe(COMMENT_COLOR);
});

test('code is colored while timers are held, as a hidden tab holds them', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'setInterval']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const source = Array.from({length: 30}, (_, index) => `const line${index} = ${index};`).join('\n');

  const lines = await highlightReadCode(source, 'ts', new AbortController().signal);

  expect(lines).toHaveLength(30);
});
