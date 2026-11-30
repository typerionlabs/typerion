import {beforeAll, describe, expect, it} from 'vitest';

import {drawDiagram} from '#/diagramRendering.ts';
import {ELEMENT_MARKS, EVERY_ELEMENT} from '#/textElements.fixture.ts';
import {captureTextOutput} from '#/textOutput.fixture.ts';
import {renderTextTemplate} from '#/textRendering.ts';
import {fillTextTemplate, listTemplateDiagrams} from '#/textTemplate.ts';

/*
 * Constants.
 */

const rendered: {document?: Document} = {};
const CONSTRUCTS = [
  ['ATX and Setext headings', 'h1,h2,h3,h4,h5,h6', 20],
  ['Setext headings', 'h1', 2],
  ['strong emphasis', 'strong', 5],
  ['emphasis', 'em', 3],
  ['strikethrough', 's', 1],
  ['thematic breaks', 'hr', 2],
  ['nested blockquotes', 'blockquote blockquote', 1],
  ['nested mixed lists', 'ul ol', 1],
  ['ordered list starting number', 'ol[start="3"]', 1],
  ['fence inside list', 'li pre code.language-nested', 1],
  ['quote inside list', 'li blockquote', 1],
  ['table headers', 'table thead th', 4],
  ['table rows', 'table tbody tr', 2],
  ['left-aligned table', 'th[style="text-align:left"]', 1],
  ['right-aligned table', 'th[style="text-align:right"]', 1],
  ['centered table', 'th[style="text-align:center"]', 1],
  ['highlighted fence', 'pre code.language-typescript', 1],
  ['backtick and tilde fences', 'pre code.language-plain', 2],
  ['indented code', 'pre code:not([class])', 1],
  ['inline code', 'p > code', 2],
  ['hard breaks', 'br', 2],
  ['safe embedded raster image', 'img[alt="A small square"][title="A raster image"]', 1],
  ['URL autolink', 'a[href="https://example.test/automatic"]', 1],
  ['linkified URL', 'a[href="https://example.test/linked"]', 1],
  ['email autolink', 'a[href="mailto:reader@example.test"]', 1],
  ['full reference link and title', 'a[href="https://example.test/reference"][title="Reference title"]', 1],
  ['collapsed reference link', 'a[href="/collapsed"]', 1],
  ['shortcut reference link', 'a[href="#cell-intro"]', 2],
  ['heading link without generated anchor', 'a[href="#heading-without-generated-anchor"]', 1],
  ['raw HTML stays escaped', 'details,summary,img[alt="Raw image"]', 0],
  ['no generated heading IDs', 'h1[id],h2[id],h3[id]', 0],
  ['disabled task checkboxes', 'li.task-list-item label > input[type="checkbox"][disabled]', 6],
  ['checked tasks including uppercase marker', 'input[checked]', 3],
  ['nested task', 'li.task-list-item li.task-list-item', 1],
  ['loose task paragraphs', 'li.task-list-item > p > label', 4],
  ['citation with locator', 'a.citation', 1],
  ['static footnote', 'ol.notes > li', 1],
  ['static footnote reference', 'a.note-reference', 1],
  ['inline and display MathML', 'math', 3],
  ['display math', '.katex-display', 1],
  ['live values', 'data.live-value', 2],
  ['Mermaid image', '.diagram img[alt="flowchart diagram"]', 1],
  ['Graphviz image', '.diagram img[alt="Graphviz diagram"]', 1]
] as const;

/*
 * Tests.
 */

beforeAll(async () => {
  const template = await renderTextTemplate(EVERY_ELEMENT);
  const diagrams = await Promise.all(
    listTemplateDiagrams(template).map(async diagram => ({
      drawing: await drawDiagram(diagram, 'light'),
      isStale: false
    }))
  );
  rendered.document = new DOMParser().parseFromString(
    fillTextTemplate(template, captureTextOutput(EVERY_ELEMENT, ['42', '43']), ELEMENT_MARKS, diagrams),
    'text/html'
  );
});

describe('fixed Markdown document', () => {
  it.each(CONSTRUCTS)('%s', (_name, selector, count) => {
    expect(rendered.document!.querySelectorAll(selector)).toHaveLength(count);
  });

  it('preserves escaped punctuation, entities, soft breaks, long words and imported literal syntax', () => {
    const text = rendered.document!.body.textContent!;
    expect(text).toContain('*literal asterisks* and [brackets] and \\.');
    expect(text).toContain('Entities: & < > " A 🚀.');
    expect(text).toContain('A soft line break stays in the paragraph.');
    expect(text).toContain('foo_bar_baz');
    expect(text).toContain(':smile:');
    expect(text).toContain('😄');
    expect(text).toContain('<details><summary>Disclosure</summary>Hidden text</details>');
    expect(text).toContain('Raw break<br>stays text.');
    expect(text).toContain('<img src=“https://example.test/remote.png” width=“120” alt=“Raw image”>');
    expect(text).toContain('[ ] Escaped marker stays text');
    expect(text).toContain('[x]without-separator');
    expect(text).toContain('“quoted” – dash — ellipsis… ©');
    expect(text).toContain('LongUnbrokenString'.repeat(10));
    expect(text).toContain('Live syntax ${literal} stays literal here.');
  });
});
