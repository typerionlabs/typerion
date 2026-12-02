import {expect, test} from 'vite-plus/test';

import {createTextMarkdown} from '#/cells/textMarkdown.ts';

/*
 * Tests.
 */

test('renders literal keys without enabling authored HTML', () => {
  const html = createTextMarkdown().render('Press <kbd>Mod</kbd>+<kbd>Enter</kbd>, then <kbd>Escape</kbd>.');
  expect(html).toBe('<p>Press <kbd data-key="Mod">Mod</kbd>+<kbd>Enter</kbd>, then <kbd>Escape</kbd>.</p>\n');
});

test('leaves attributed keys, nested markup and other HTML inert', () => {
  const html = createTextMarkdown().render(
    '<kbd onclick="bad()">Mod</kbd> <kbd><img src=x onerror=bad()></kbd> <script>bad()</script>'
  );
  expect(html).not.toContain('<kbd');
  expect(html).not.toContain('<img');
  expect(html).not.toContain('<script');
  expect(html).toContain('&lt;kbd onclick=');
});

test('keeps escaped notation and code examples literal', () => {
  const html = createTextMarkdown().render(
    '`<kbd>Mod</kbd>` and \\<kbd>Enter</kbd>\n\n```html\n<kbd>Mod</kbd>\n```'
  );
  expect(html).not.toContain('<kbd');
  expect(html).toContain('<code>&lt;kbd&gt;Mod&lt;/kbd&gt;</code>');
});
