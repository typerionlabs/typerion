import {expect, onTestFinished, test, vi} from 'vitest';

import {highlightReadCode} from '#/readCodeHighlight.ts';
import type {ReadCodeLanguage} from '#/types/readCode.ts';
import {token} from '#styled-system/tokens/index.js';

/*
 * Constants.
 */

const COMMENT_COLOR = token.var('colors.syntax.comment');
const STRING_COLOR = token.var('colors.syntax.string');
const NUMBER_COLOR = token.var('colors.syntax.number');

const MULTILINE_CASES: readonly {language: ReadCodeLanguage; name: string; source: string}[] = [
  {language: 'py', name: 'one-line docstring', source: '"""x"""\nafter = 1'},
  {language: 'py', name: 'multi-line docstring', source: '"""\nx\n"""\nafter = 1'},
  {language: 'py', name: 'single-quote docstring', source: "'''x'''\nafter = 1"},
  {language: 'py', name: 'raw docstring', source: 'r"""x"""\nafter = 1'},
  {language: 'py', name: 'formatted string', source: 'f"""x{2}\ny"""\nafter = 1'},
  {
    language: 'py',
    name: 'annotated function',
    source: 'def f() -> float:\n    """x"""\n    return 1'
  },
  {
    language: 'py',
    name: 'long docstring',
    source: `"""${'x'.repeat(20_000)}"""\nafter = 1`
  },
  {language: 'ts', name: 'template literal', source: 'const text = `x\ny`;\nconst after = 1;'},
  {language: 'ts', name: 'block comment', source: '/* x\ny */\nconst after = 1;'},
  {language: 'r', name: 'string', source: 'text <- "x\ny"\nafter <- 1'},
  {language: 'sql', name: 'block comment', source: '/* x\ny */\nSELECT 1;'},
  {language: 'sql', name: 'dollar quoting', source: 'SELECT $tag$x\ny$tag$;\nSELECT 1;'}
];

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

test.each(MULTILINE_CASES)('$language closes $name before ordinary code', async ({language, source}) => {
  const lines = await highlightReadCode(source, language, new AbortController().signal);
  const after = lines!.at(-1)!;
  expect(after.find(entry => entry.content === '1')?.color).toBe(NUMBER_COLOR);
  expect(after.find(entry => /return|const|after|SELECT/.test(entry.content))?.color).not.toBe(STRING_COLOR);
  for (const entry of lines!.flat()) {
    expect(source.slice(entry.offset, entry.offset + entry.content.length)).toBe(entry.content);
  }
});

test.each(['```', '~~~'])('Markdown closes a %s fence before inline code', async fence => {
  const source = `${fence}\nx\n${fence}\n\`after\``;
  const lines = await highlightReadCode(source, 'md', new AbortController().signal);
  expect(lines!.at(-1)!.find(entry => entry.content === 'after')?.color).toBe(STRING_COLOR);
});
