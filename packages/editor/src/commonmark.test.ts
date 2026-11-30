import {expect, test} from 'vitest';

import examples from '#/commonmark.fixture.json';
import {renderTextTemplate} from '#/textRendering.ts';
import {fillTextTemplate} from '#/textTemplate.ts';

/*
 * Constants.
 */

/** Only the configured parser policies may differ from the official examples. */
const POLICY_EXAMPLES = {
  htmlFalse: [
    21, 31, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166,
    167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187,
    188, 189, 190, 191, 201, 308, 309, 344, 475, 476, 477, 491, 494, 524, 536, 613, 614, 615, 616, 617, 623,
    625, 626, 627, 628, 629, 630, 631, 632, 642, 643
  ],
  typographer: [
    14, 46, 55, 87, 106, 197, 209, 210, 352, 359, 363, 380, 385, 395, 508, 590, 619, 620, 622, 624
  ],
  linkify: [602, 608, 611, 612]
} as const;
const ALLOWED_EXAMPLES = new Set<number>(Object.values(POLICY_EXAMPLES).flat());

/*
 * Tests.
 */

test('CommonMark 0.31.2 examples match rendered structure outside named policy differences', async () => {
  const differences = [];
  for (const example of examples) {
    const template = await renderTextTemplate(example.markdown);
    const actual = normalizeHtml(fillTextTemplate(template));
    const expected = normalizeHtml(example.html);
    if (actual !== expected) {
      differences.push({
        example: example.example,
        section: example.section,
        markdown: example.markdown,
        actual,
        expected
      });
    }
  }
  expect(differences.filter(example => !ALLOWED_EXAMPLES.has(example.example))).toEqual([]);
  expect(differences.map(example => example.example)).toEqual(
    [...ALLOWED_EXAMPLES].toSorted((left, right) => left - right)
  );
}, 60_000);

/*
 * Helpers.
 */

function normalizeHtml(html: string): string {
  const document = new DOMParser().parseFromString(html, 'text/html');
  for (const span of document.querySelectorAll('pre code span')) {
    span.replaceWith(...span.childNodes);
  }
  for (const pre of document.querySelectorAll('pre')) {
    pre.removeAttribute('role');
    pre.removeAttribute('aria-label');
  }
  for (const container of document.querySelectorAll('body,ul,ol,li,blockquote')) {
    for (const node of container.childNodes) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim() === '') {
        node.remove();
      }
    }
  }
  for (const element of document.querySelectorAll('*')) {
    element.removeAttribute('class');
    element.removeAttribute('style');
    element.removeAttribute('tabindex');
    element.removeAttribute('data-read-code-block');
    if (element.matches('h1,h2,h3,h4,h5,h6')) {
      element.removeAttribute('id');
      element.removeAttribute('data-heading');
    }
  }
  return document.body.innerHTML;
}
