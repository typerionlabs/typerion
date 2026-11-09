import {expect, it} from 'vitest';

import {renderMath} from '#/mathRendering.ts';

/*
 * Tests.
 */

it('keeps accessible MathML while refusing authored links, styles and arbitrary HTML classes', () => {
  const html = renderMath(
    '\\href{javascript:alert(1)}{x} + \\htmlStyle{position:fixed}{x} + \\htmlClass{app-overlay}{x}',
    'inline'
  );
  expect(html).toContain('<math');
  expect(html).not.toContain('<a ');
  expect(html).not.toContain('style="position:fixed');
  expect(html).not.toContain('class="app-overlay"');
  expect(renderMath('\\htmlClass{live-value}{\\text{slot}}', 'inline')).toContain(
    'class="enclosing live-value"'
  );
});

it('bounds recursive macro expansion and does not share authored macros with another formula', () => {
  expect(() => renderMath('\\def\\loop{\\loop}\\loop', 'inline')).toThrow();
  renderMath('\\gdef\\notebookOnly{1}\\notebookOnly', 'inline');
  expect(() => renderMath('\\notebookOnly', 'inline')).toThrow();
});
