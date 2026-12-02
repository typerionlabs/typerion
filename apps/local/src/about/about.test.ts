import {expect, test} from 'vitest';

import {readAbout} from '#/about/about.ts';

test('About ships a current prose-only notebook with stable policy anchors', () => {
  const source = readAbout();
  expect(source.page.cells.every(cell => cell.language === 'md')).toBe(true);
  expect(source.program.cells).toEqual([]);
  const html = Object.values(source.text.templates)
    .map(template => template.html)
    .join('');
  expect(html).toContain('id="privacy"');
  expect(html).toContain('id="terms"');
  expect(Object.values(source.text.templates).flatMap(template => template.slots)).toEqual([]);
});
