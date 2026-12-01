import type {PreparedTextTemplate} from '@typerionlabs/format/text-preparation';
import {describe, expect, it} from 'vitest';

import {captureTextOutput} from '#/textOutput.fixture.ts';
import {renderTextTemplate} from '#/textRendering.ts';
import {fillTextTemplate, listTemplateDiagrams} from '#/textTemplate.ts';

/*
 * Tests.
 */

describe('safe text rendering', () => {
  it('escapes raw HTML and inserted markup without rescanning values as template instructions', async () => {
    const template = await renderTextTemplate('<script>alert(1)</script> **${value}** ${other}');
    const html = fillTextTemplate(
      template,
      captureTextOutput(template.source, [
        '<img src=x onerror=alert(1)> **not bold** <!--typerion-slot:1-->',
        'second'
      ])
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('**not bold**');
    expect(html).toContain('&lt;!--typerion-slot:1--&gt;');
    expect(html.match(/>second<\/data>/g)).toHaveLength(1);
  });

  it('highlights literal code without executing markup or treating unknown language names as grammars', async () => {
    const source =
      '```typescript\nconst html = "<script>bad()</script>";\n```\n\n```constructor\n${literal}\n```\n';
    const template = await renderTextTemplate(source);
    const document = new DOMParser().parseFromString(template.html, 'text/html');
    const code = document.querySelector('code.language-typescript');
    expect(code?.textContent).toBe('const html = "<script>bad()</script>";\n');
    expect(code?.querySelector('span')).not.toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('code.language-constructor')?.textContent).toBe('${literal}\n');
    expect(template.expressions).toEqual([]);
  });

  it('aligns by expression and occurrence after insertion and reordering, without collapsing duplicates', async () => {
    const template = await renderTextTemplate('${newValue} ${second} ${ first } ${first}');
    const html = fillTextTemplate(
      template,
      captureTextOutput('${first} ${first} ${second}', ['one', 'another one', 'two'])
    );
    expect(html).toMatch(/data-pending="true">…<\/data>.*>two<\/data>.*>one<\/data>.*>another one<\/data>/);
  });

  it('keeps distinct occurrences across prose, math and diagram slots', async () => {
    const source = '${next()} $x=${next()}$\n\n```dot\ndigraph { a[label="${next()}"] }\n```';
    const template = await renderTextTemplate(source);
    const output = captureTextOutput(source, ['prose', 'formula', 'diagram']);
    const html = fillTextTemplate(template, output);
    expect(html).toContain('>prose</data>');
    expect(html).toContain('formula');
    expect(html).not.toMatch(/typerionslot/i);
    expect(listTemplateDiagrams(template, output)[0]?.source).toContain('label="diagram"');
  });

  it('rejects active schemes, escapes live URL attributes and preserves safe Markdown images', async () => {
    const template = await renderTextTemplate(
      '[safe](https://example.com) [bad](javascript:alert%281%29) [relative](guide/page) [value](${url}) ![image](https://example.com/pixel)'
    );
    const html = fillTextTemplate(template, captureTextOutput(template.source, ['"><script>bad</script>']));
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('href="guide/page"');
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('<script>');
    expect(html).toContain('<img src="https://example.com/pixel" alt="image">');
  });

  it('keeps references inside authored link labels literal and preserves the complete link', async () => {
    const source =
      '[before [@paper] and [^n] after](https://example.test/guide)\n\nOutside [@paper] [^n].\n\n[^n]: A note.';
    const template = await renderTextTemplate(source);
    const html = fillTextTemplate(template, undefined, {
      citations: new Map([['paper', 1]]),
      notes: new Map([['n', 1]])
    });
    const document = new DOMParser().parseFromString(html, 'text/html');
    const link = document.querySelector('a[href="https://example.test/guide"]');
    expect(link?.textContent).toBe('before [@paper] and [^n] after');
    expect(template.marks.filter(mark => mark.kind === 'citation').map(mark => mark.citation.from)).toEqual([
      source.lastIndexOf('[@paper]')
    ]);
    expect(template.marks.filter(mark => mark.kind === 'note-reference').map(mark => mark.from)).toEqual([
      source.lastIndexOf('[^n].')
    ]);
    expect(document.querySelectorAll('a.citation')).toHaveLength(1);
  });

  it('does not confuse authored token-like strings with actual slots', async () => {
    const template = await renderTextTemplate('TYPERIONSLOT0Q0end typerionslot1q0end ${value}');
    expect(fillTextTemplate(template, captureTextOutput(template.source, ['live']))).toContain(
      'TYPERIONSLOT0Q0end typerionslot1q0end'
    );
  });

  it('does not let Markdown entity decoding synthesize another live slot', async () => {
    const template = await renderTextTemplate('&#116;yperionslot0q0end ${value}');
    const html = fillTextTemplate(template, captureTextOutput(template.source, ['live']));
    expect(html).toContain('typerionslot0q0end');
    expect(html.match(/<data /g)).toHaveLength(1);
  });

  it('numbers citations and adjacent notes while escaping locators', async () => {
    const template = await renderTextTemplate(
      'See [@paper, p. "2"; @missing] [^note] and [^note].\n\n[^note]: A note cites [@paper] and keeps ${literal}.\n'
    );
    const html = fillTextTemplate(
      template,
      undefined,
      {citations: new Map([['paper', 3]]), notes: new Map([['note', 4]])},
      [],
      'cell-one'
    );
    expect(html).toContain('href="#source-3"');
    expect(html).toContain('@missing');
    expect(html).toContain('aria-label="Source 3, p. &quot;2&quot;"');
    expect(html).toContain('id="note-4" value="4"');
    expect(html).toContain('id="cell-one-note-ref-4-1"');
    expect(html).toContain('id="cell-one-note-ref-4-2"');
    expect(html).not.toContain('class="note-backlink"');
    expect(html).toContain('${literal}');
    expect(fillTextTemplate(template)).not.toContain('<ol');
  });

  it('keeps last-good formula values aligned to the old expressions after invalid edits', async () => {
    const good = await renderTextTemplate('$a=${value}$');
    const broken = await renderTextTemplate('$\\frac{a$');
    expect(fillTextTemplate(broken)).toContain('class="math-error">$\\frac{a$');
    const stale = await renderTextTemplate('$\\frac{a$', good.formulas);
    const html = fillTextTemplate(stale, captureTextOutput(good.source, ['<not TeX>']));
    expect(html).toContain('data-stale="true"');
    expect(html).toContain('class="math-problem"');
    expect(html).toContain('&lt;not TeX&gt;');
    const fixed = await renderTextTemplate('$b$', stale.formulas);
    expect(fillTextTemplate(fixed)).not.toContain('data-stale="true"');
  });

  it('keeps live formula values as escaped text rather than TeX or HTML', async () => {
    const template = await renderTextTemplate('$x=${value}$');
    const html = fillTextTemplate(
      template,
      captureTextOutput(template.source, ['\\href{javascript:alert(1)}{<img>}'])
    );
    expect(html).toContain('\\href{javascript:alert(1)}{&lt;img&gt;}');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('<math');
  });

  it('keeps prepared source, live slots, formulas, notes and diagrams usable after JSON transport', async () => {
    const source =
      'Hello ${next()} $x=${next()}$ [^n]\n\n```dot\ndigraph { a[label="${next()}"] }\n```\n\n[^n]: A note.';
    const original = await renderTextTemplate(source);
    const restored = JSON.parse(JSON.stringify(original)) as PreparedTextTemplate;
    const output = captureTextOutput(source, ['first', 'second', 'third']);
    const marks = {citations: new Map<string, number>(), notes: new Map([['n', 1]])};
    expect(fillTextTemplate(restored, output, marks)).toBe(fillTextTemplate(original, output, marks));
    expect(listTemplateDiagrams(restored, output)[0]?.source).toContain('third');
  });

  it('can resume editing a JSON-transported failed formula with no previous good drawing', async () => {
    const failed = await renderTextTemplate('$\\frac{a$');
    const restored = JSON.parse(JSON.stringify(failed)) as PreparedTextTemplate;
    const next = await renderTextTemplate('$\\frac{b$', restored.formulas);
    expect(fillTextTemplate(next)).toContain('class="math-error">$\\frac{b$');
  });

  it('fills duplicate occurrences in URL, alt and title attributes without inserting live-value markup', async () => {
    const source = '[${next()}](${next()} "${next()}") ![${next()}](${next()} "${next()}")';
    const template = await renderTextTemplate(source);
    const values = [
      'label',
      '//example.com/first',
      '"><b>link title</b>',
      '<image alt>',
      '/image-first.png',
      '"><script>title</script>'
    ];
    const html = fillTextTemplate(template, captureTextOutput(source, values));
    expect(html).toContain('href="//example.com/first"');
    expect(html).toContain('title="&quot;&gt;&lt;b&gt;link title&lt;/b&gt;"');
    expect(html).toContain('alt="&lt;image alt&gt;"');
    expect(html).toContain('src="/image-first.png"');
    expect(html).toContain('title="&quot;&gt;&lt;script&gt;title&lt;/script&gt;"');
    expect(html).not.toContain('<script>');
    expect(html).not.toMatch(/(?:alt|title|href|src)="<data/);
    expect(html).not.toMatch(/typerionslot/i);
    const restored = JSON.parse(JSON.stringify(template)) as PreparedTextTemplate;
    const changed = fillTextTemplate(
      restored,
      captureTextOutput(source, [
        'new label',
        '../second',
        'new title',
        'new alt',
        '//example.com/second.png',
        'new image title'
      ])
    );
    expect(changed).toContain('href="../second"');
    expect(changed).toContain('src="//example.com/second.png"');
    expect(changed).toContain('alt="new alt"');
  });

  it('omits pending URL attributes and refuses unsafe resolved URLs with local readable errors', async () => {
    const source = '[Go](${url}) ![Image](${url})';
    const template = await renderTextTemplate(source);
    const pending = fillTextTemplate(template);
    expect(pending).not.toMatch(/\b(?:href|src)=/);
    expect(pending).not.toMatch(/typerionslot/i);
    const bad = fillTextTemplate(
      template,
      captureTextOutput(source, ['javascript:alert(1)', 'java\nscript:alert(1)'])
    );
    expect(bad).not.toMatch(/\b(?:href|src)=/);
    expect(bad).toContain('This link address is unsafe.');
    expect(bad).toContain('This image address is unsafe.');
    const safe = fillTextTemplate(template, captureTextOutput(source, ['#note-1', '/images/plot.png']));
    expect(safe).toContain('href="#note-1"');
    expect(safe).toContain('src="/images/plot.png"');
    expect(safe).not.toContain('address is unsafe');
  });

  it('keeps live markers intact through protocol and hostname normalization before safe substitution', async () => {
    const source = '[Go](${scheme}://${host}/guide/${path})';
    const template = await renderTextTemplate(source);
    const html = fillTextTemplate(template, captureTextOutput(source, ['https', 'example.com', 'page']));
    expect(html).toContain('href="https://example.com/guide/page"');
    expect(html).not.toMatch(/typerionslot/i);
  });

  it('preserves Markdown numeric attributes while filling nearby live text', async () => {
    const source = '2. Second ${value}\n3. Third';
    const template = await renderTextTemplate(source);
    const html = fillTextTemplate(template, captureTextOutput(source, ['result']));
    expect(html).toContain('<ol start="2">');
    expect(html).toContain('>result</data>');
    expect(html).toContain('<li>Third</li>');
  });

  it.each([
    ['tilde fence', '~~~text\n${value}\n~~~', '${value}'],
    ['space-indented code', '    ${value}', '${value}'],
    ['tab-indented code', '\t${value}', '${value}'],
    ['indented math and citation', '    $x=${value}$ [@paper]', '$x=${value}$ [@paper]']
  ])(
    'preserves authored syntax in %s without leaking markers or borrowing prose results',
    async (_name, code, literal) => {
      const source = [code, '', 'Live ${value}.'].join('\n');
      const template = await renderTextTemplate(source);
      const html = fillTextTemplate(template, captureTextOutput(source, ['visible prose output']));
      expect(html).toContain(literal);
      expect(html).toContain('>visible prose output</data>');
      expect(html).not.toMatch(/typerionslot/i);
    }
  );

  it.each([
    ['without runtime slots', '<https://example.com/%74yperionslot0q0end>', []],
    ['beside an unrelated slot', '<https://example.com/%74yperionslot0q0end> ${actual}', ['runtime result']]
  ] as const)('preserves percent-decoded authored autolink text %s', async (_name, source, values) => {
    const template = await renderTextTemplate(source);
    const html = fillTextTemplate(template, captureTextOutput(source, values));
    expect(html).toContain('>https://example.com/typerionslot0q0end</a>');
    expect(html.match(/<data /g) ?? []).toHaveLength(values.length);
  });

  it.each([
    ['link', '[Go](https://é${host}.example/path)', 'href'],
    ['image', '![Plot](https://é${host}.example/path)', 'src']
  ])('normalizes the assembled mixed Unicode/live hostname of a %s', async (_name, source, attribute) => {
    const template = await renderTextTemplate(source);
    const html = fillTextTemplate(template, captureTextOutput(source, ['clair']));
    const expected = new URL('https://éclair.example/path').href;
    expect(html).toContain(`${attribute}="${expected}"`);
    expect(html).not.toMatch(/typerionslot/i);
  });

  it('preserves native normalization of a static Unicode hostname', async () => {
    const template = await renderTextTemplate('[Go](https://éclair.example/path)');
    expect(fillTextTemplate(template)).toContain(`href="${new URL('https://éclair.example/path').href}"`);
  });

  it('serializes only actually emitted marks, preserving source order and note-body scope', async () => {
    const source = [
      '~~~text',
      '[@hidden] [^hidden]',
      '~~~',
      '',
      '![[@alt] [^n]](/plot.png)',
      '',
      'See [@shown] [^n].',
      '',
      '[^n]: Details [@inside].'
    ].join('\n');
    const template = JSON.parse(JSON.stringify(await renderTextTemplate(source))) as PreparedTextTemplate;
    expect(template.marks).toMatchObject([
      {kind: 'citation', citation: {key: 'shown'}},
      {kind: 'note-reference', id: 'n', occurrence: 2},
      {kind: 'note-definition', definitionIndex: 0},
      {kind: 'citation', citation: {key: 'inside'}, withinNote: 0}
    ]);
    const citations = template.marks.flatMap(mark => (mark.kind === 'citation' ? [mark] : []));
    expect(citations.map(mark => source.slice(mark.citation.keyFrom, mark.citation.keyTo))).toEqual([
      'shown',
      'inside'
    ]);
    expect(template.notes.map(note => note.id)).toEqual(['n']);
  });

  it('does not register a note definition hidden inside literal fenced code', async () => {
    const source = '~~~text\n[^hidden]: Not a note.\n~~~\n\nSee [^n].\n\n[^n]: Real note.';
    const template = await renderTextTemplate(source);
    expect(template.notes.map(note => note.id)).toEqual(['n']);
    expect(template.marks).toMatchObject([
      {kind: 'note-reference', id: 'n', occurrence: 1},
      {kind: 'note-definition', definitionIndex: 0}
    ]);
    expect(template.html).toContain('[^hidden]: Not a note.');
    expect(template.html).not.toMatch(/typerionslot/i);
  });

  it('keeps original UTF-16/CRLF coordinates for visible values and citations in prose and notes', async () => {
    const source =
      '🌙\r\n~~~text\r\n${hidden}\r\n~~~\r\n\r\nLive ${shown} [@visible] [^n].\r\n\r\n[^n]: Details [@inside].\r\n';
    const template = await renderTextTemplate(source);
    expect(template.expressions).toEqual(['shown']);
    expect(fillTextTemplate(template, captureTextOutput(source, ['fresh']))).toContain('>fresh</data>');
    expect(template.html).toContain('${hidden}');
    const citations = template.marks.flatMap(mark => (mark.kind === 'citation' ? [mark.citation] : []));
    expect(citations.map(citation => source.slice(citation.keyFrom, citation.keyTo))).toEqual([
      'visible',
      'inside'
    ]);
    expect(citations.map(citation => source.slice(citation.from, citation.to))).toEqual([
      '[@visible]',
      '[@inside]'
    ]);
    const references = template.marks.flatMap(mark => (mark.kind === 'note-reference' ? [mark] : []));
    expect(references.map(mark => source.slice(mark.from, mark.to))).toEqual(['[^n]']);
    const definitions = template.marks.flatMap(mark => (mark.kind === 'note-definition' ? [mark] : []));
    expect(definitions.map(mark => source.slice(mark.idFrom, mark.idTo))).toEqual(['n']);
    expect(definitions.map(mark => source.slice(mark.from, mark.to))).toEqual([
      '[^n]: Details [@inside].\r\n'
    ]);
  });

  it('does not let Unicode-host Punycode synthesis turn an authored URL into another live slot', async () => {
    const authored = 'https://tαyperionslot0q0end.example/';
    const source = `[Static](${authored}) \${actual}`;
    const template = await renderTextTemplate(source);
    const html = fillTextTemplate(template, captureTextOutput(source, ['runtime result']));
    const rendered = new DOMParser().parseFromString(html, 'text/html');
    const link = rendered.querySelector('a');
    expect(new URL(link?.getAttribute('href') ?? 'invalid').href).toBe(new URL(authored).href);
    expect(link?.textContent).toBe('Static');
    expect([...rendered.querySelectorAll('data')].map(value => value.textContent)).toEqual([
      'runtime result'
    ]);
  });
});
