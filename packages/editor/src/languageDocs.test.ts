import {HighlightStyle} from '@codemirror/language';
import {tags} from '@lezer/highlight';
import {expect, test} from 'vitest';

import {readPlainText, renderLanguageDocs} from '#/languageDocs.ts';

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

/*
 * Helpers.
 */

function render(markdown: string): HTMLElement {
  return renderLanguageDocs(markdown, HIGHLIGHTER, 'docs');
}
