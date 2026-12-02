import {ArticleReading} from '@typerionlabs/editor/app';
import {createElement} from 'react';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';

import {readAbout} from '#/about/about.ts';

test('About ships a current prose-only notebook with stable policy anchors', () => {
  const source = readAbout();
  expect(source.page.cells.every(cell => cell.language === 'md')).toBe(true);
  expect(source.program.cells).toEqual([]);
  const html = renderToString(
    createElement(ArticleReading, {
      reading: {kind: 'read', source},
      sandboxOrigin: 'https://about.sandbox.example'
    })
  );
  expect(html).toMatch(/<h2\b[^>]*\bid="privacy"/);
  expect(html).toMatch(/<h2\b[^>]*\bid="terms"/);
  expect(Object.values(source.text.templates).flatMap(template => template.slots)).toEqual([]);
});
