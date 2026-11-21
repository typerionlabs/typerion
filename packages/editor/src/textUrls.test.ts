import {expect, it} from 'vitest';

import {parseIsSafeTextUrl, normalizeTextUrl} from '#/textUrls.ts';

/*
 * Tests.
 */

it.each([
  'https://example.com/path',
  'https://example.com/\u{1d49c}',
  'http://example.com',
  '//example.com/image.png',
  '/images/plot.png',
  '../images/plot.png',
  'guide/page',
  '#note-1',
  'mailto:milo@example.com',
  'data:image/png;base64,aGVsbG8='
])('preserves native safe Markdown destination %s', url => {
  expect(parseIsSafeTextUrl(url)).toBe(true);
});

it.each([
  'javascript:alert(1)',
  ' JAVASCRIPT:alert(1)',
  'vbscript:bad()',
  'file:///private.txt',
  'data:text/html,<script>bad()</script>',
  'data:image/svg+xml,<svg/>',
  'java\nscript:alert(1)',
  'java\tscript:alert(1)',
  'https://example.com/\u0000pixel',
  'https://example.com/\u001fpixel',
  'https://example.com/\u007fpixel',
  'https://example.com/\u009fpixel'
])('refuses active schemes and control-character destination %s', url => {
  expect(parseIsSafeTextUrl(url)).toBe(false);
});

it('normalizes assembled internationalized link, image and mail destinations without a Markdown parser', () => {
  const hostname = new URL('https://éclair.example/').hostname;
  expect(normalizeTextUrl('https://éclair.example/path')).toBe(`https://${hostname}/path`);
  expect(normalizeTextUrl('//éclair.example/plot.png')).toBe(`//${hostname}/plot.png`);
  expect(normalizeTextUrl('mailto:milo@éclair.example')).toBe(`mailto:milo@${hostname}`);
});

it.each([
  ['../éclair?q=é#été', '../%C3%A9clair?q=%C3%A9#%C3%A9t%C3%A9'],
  ['guide/page', 'guide/page'],
  ['//example.com/plot.png', '//example.com/plot.png'],
  ['#note-1', '#note-1'],
  ['/images/already%20encoded.png', '/images/already%20encoded.png']
])('preserves native Markdown URL normalization for %s', (source, expected) => {
  expect(normalizeTextUrl(source)).toBe(expected);
});
