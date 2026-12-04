import {HighlightStyle} from '@codemirror/language';
import {tags} from '@lezer/highlight';
import {expect, test} from 'vitest';

import {readPlainText, renderCompletionDocs, renderLanguageDocs} from '#/languageDocs.ts';

/*
 * Constants.
 */

const HIGHLIGHTER = HighlightStyle.define([{tag: tags.keyword, color: 'purple'}]);

/*
 * Tests.
 */

test('a hover draws its signature as code, then its prose with inline code and emphasis', () => {
  const docs = render(
    '```typescript\nfunction greet(name: string): string\n```\nSays hello to `name`.\n\n*@param* `name` — who to greet'
  );

  expect(docs.innerHTML).toMatch(/^<pre>.*function.*greet\(name: string\): string<\/pre>/);
  expect([...docs.querySelectorAll('p')].map(paragraph => paragraph.innerHTML)).toEqual([
    'Says hello to <code>name</code>.',
    '<em>@param</em> <code>name</code> — who to greet'
  ]);
});

test("a link keeps its text and drops its target, and a name's underscores stay in the name", () => {
  expect(render('See [the docs](https://example.com) for snake_case_name and _this_.').innerHTML).toBe(
    '<p>See the docs for snake_case_name and <em>this</em>.</p>'
  );
});

test("an unclosed fence still shows its code, and markup inside code stays the code's text", () => {
  const docs = render('```ts\nconst a = `*b*`;');

  expect(docs.querySelector('pre')?.textContent).toBe('const a = `*b*`;');
  expect(docs.querySelector('em')).toBeNull();
});

test('a live region hears the words without their fences and marks', () => {
  expect(readPlainText('```ts\nconst radius: number\n```\nThe **circle**’s `radius`.')).toBe(
    'const radius: number The circle’s radius.'
  );
});

test.each(['python', 'py'])('a %s fence uses Python keyword highlighting', language => {
  const docs = render(`\`\`\`${language}\ndef greet(name: str) -> str:\n    return name\n\`\`\``);

  expect([...docs.querySelectorAll('pre span')].map(span => span.textContent)).toEqual(['def', 'return']);
  expect(docs.querySelector('pre')?.textContent).toBe('def greet(name: str) -> str:\n    return name');
});

test('an unclosed Python fence retains its grammar and treats HTML as text', () => {
  const docs = render('```python\nif value:\n    "<script>alert(1)</script>"');

  expect(docs.querySelector('pre span')?.textContent).toBe('if');
  expect(docs.querySelector('script')).toBeNull();
  expect(docs.querySelector('pre')?.textContent).toContain('<script>alert(1)</script>');
});

test('plain Python completion details use Python highlighting and keep sanitized prose', () => {
  const docs = renderCompletionDocs(
    'def greet(name: str) -> str',
    'Pass `name`. <img src=x onerror=alert(1)>',
    HIGHLIGHTER,
    'docs',
    'python'
  );

  expect(docs?.querySelector('pre span')?.textContent).toBe('def');
  expect(docs?.querySelector('p code')?.textContent).toBe('name');
  expect(docs?.querySelector('img')).toBeNull();
  expect(docs?.textContent).toContain('<img src=x onerror=alert(1)>');
});

test('R completion details use R keywords rather than the TypeScript grammar', () => {
  const docs = renderCompletionDocs('repeat { next }', undefined, HIGHLIGHTER, 'docs', 'r');

  expect([...(docs?.querySelectorAll('pre span') ?? [])].map(span => span.textContent)).toEqual([
    'repeat',
    'next'
  ]);
});

test('Lua completion details use Lua keyword highlighting', () => {
  const docs = renderCompletionDocs('local value = 1', undefined, HIGHLIGHTER, 'docs', 'lua');

  expect(docs?.querySelector('pre span')?.textContent).toBe('local');
  expect(docs?.querySelector('pre')?.textContent).toBe('local value = 1');
});

test('an unsupported fence remains plain code instead of being parsed as TypeScript', () => {
  const docs = render('```unknown\nif value:\n```');

  expect(docs.querySelector('pre')?.textContent).toBe('if value:');
  expect(docs.querySelector('pre span')).toBeNull();
});

/*
 * Helpers.
 */

function render(markdown: string): HTMLElement {
  return renderLanguageDocs(markdown, HIGHLIGHTER, 'docs');
}
