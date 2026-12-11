import {ArticleReading} from '@typerionlabs/editor/app';
import {createElement} from 'react';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';

import {readAbout} from '#/about/about.ts';
import type {AboutStorage} from '#/about/about.ts';

test.each(['browser', 'folder'] as const)(
  'About ships a current prose-only notebook with stable policy anchors in %s mode',
  storage => {
    const source = readAbout(storage);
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
  }
);

test("a folder's About says its notebooks are files, and the browser's says they stay in the browser", () => {
  expect(readPrivacy('folder')).toContain('Notebooks save as files in the folder you opened.');
  expect(readPrivacy('folder')).not.toContain('Notebooks and settings stay in this browser');
  expect(readPrivacy('browser')).toContain('Notebooks and settings stay in this browser.');
});

/*
 * Helpers.
 */

function readPrivacy(storage: AboutStorage): string {
  return readAbout(storage).text.templates.privacy.html;
}
