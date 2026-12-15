import '#/index.css';
import type {PreparedTextTemplate} from '@typerionlabs/format/text-preparation';
import {computeTextMarkId, computeTextNoteReferenceId} from '@typerionlabs/format/text-targets';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {ArticleProse} from '#/ArticleProse.tsx';
import {ELEMENT_MARKS, EVERY_ELEMENT} from '#/textElements.fixture.ts';
import {captureTextOutput} from '#/textOutput.fixture.ts';
import {TextProse} from '#/TextProse.tsx';
import {renderTextTemplate} from '#/textRendering.ts';

/*
 * Tests.
 */

test.each([TextProse, ArticleProse])(
  'heading links update the address, clear chrome and continue keyboard reading in $name',
  async Prose => {
    const original = location.href;
    onTestFinished(() => history.replaceState(history.state, '', original));
    const source = '[See results](#results)\n\n## Results\n\n[Continue](https://example.test/next)';
    const screen = await render(
      <article>
        <div style={{height: '120vh'}} />
        <Prose source={source} prepared={await renderTextTemplate(source)} />
        <div style={{height: '120vh'}} />
      </article>
    );
    const heading = screen.getByRole('heading', {name: 'Results'});
    await screen.getByRole('link', {name: 'See results'}).click();
    await expect.element(heading).toHaveFocus();
    expect(location.hash).toBe('#results');
    expect(heading.element().getBoundingClientRect().top).toBeCloseTo(
      Number.parseFloat(getComputedStyle(heading.element()).scrollMarginTop),
      0
    );
    await userEvent.tab();
    await expect.element(screen.getByRole('link', {name: 'Continue (opens in a new tab)'})).toHaveFocus();
  }
);

test('an encoded initial heading fragment waits for prose and does not steal focus on a later update', async () => {
  const original = location.href;
  onTestFinished(() => history.replaceState(history.state, '', original));
  history.replaceState(history.state, '', '#caf%C3%A9');
  const source = '## Café\n\n[Continue](https://example.test/next)';
  const prepared = await renderTextTemplate(source);
  const screen = await render(
    <article>
      <TextProse source={source} prepared={prepared} />
    </article>
  );
  await expect.element(screen.getByRole('heading', {name: 'Café'})).toHaveFocus();
  screen.getByRole('link', {name: 'Continue (opens in a new tab)'}).element().focus();
  await screen.rerender(
    <article>
      <TextProse source={source} prepared={prepared} marks={{notes: new Map(), citations: new Map()}} />
    </article>
  );
  await expect.element(screen.getByRole('link', {name: 'Continue (opens in a new tab)'})).toHaveFocus();
});

test('renders every Markdown element with one heading scale, visible list markers and contained phone overflow', async () => {
  const previous = {width: innerWidth, height: innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  const prepared = await renderTextTemplate(EVERY_ELEMENT);
  for (const Prose of [TextProse, ArticleProse]) {
    const screen = await render(
      <main>
        <Prose source={EVERY_ELEMENT} prepared={prepared} marks={ELEMENT_MARKS} />
        <section id="source-1" aria-label="Sources">
          Example source.
        </section>
      </main>
    );
    await expect.element(screen.getByRole('img', {name: 'flowchart diagram'})).toBeVisible();
    await expect.element(screen.getByRole('img', {name: 'Graphviz diagram'})).toBeVisible();
    const root = screen.container.querySelector<HTMLElement>('[data-text-prose]')!;
    for (const width of [1024, 320]) {
      await page.viewport(width, 900);
      const headings = Array.from(root.querySelectorAll('h1,h2,h3,h4,h5,h6')).slice(0, 6);
      const sizes = headings.map(heading => Number.parseFloat(getComputedStyle(heading).fontSize));
      expect(sizes.every((size, index) => index === 0 || size < sizes[index - 1]!)).toBe(true);
      expect(getComputedStyle(root.querySelector('ul')!).listStyleType).toBe('disc');
      expect(getComputedStyle(root.querySelector('ul ul')!).listStyleType).toBe('circle');
      expect(getComputedStyle(root.querySelector('ol')!).listStyleType).toBe('decimal');
      expect(getComputedStyle(root.querySelector('ol.notes > li')!).listStylePosition).toBe('inside');
      expect(getComputedStyle(root.querySelector('strong')!).fontWeight).not.toBe(
        getComputedStyle(root).fontWeight
      );
      expect(getComputedStyle(root.querySelector('em')!).fontStyle).toBe('italic');
      expect(getComputedStyle(root.querySelector('s')!).textDecorationLine).toBe('line-through');
      expect(getComputedStyle(root.querySelector('blockquote')!).borderInlineStartStyle).toBe('solid');
      expect(root.querySelector('br')).not.toBeNull();
      expect(root.querySelector('hr')).not.toBeNull();
      expect(root.querySelectorAll('table th')).toHaveLength(4);
      expect(root.querySelector('ol[start="3"]')).not.toBeNull();
      expect(root.querySelector('pre code.language-typescript')?.textContent).toBe(
        "const message = '<not HTML>';\nconsole.log(message);\n"
      );
      expect(root.querySelector('pre code.language-typescript span')).not.toBeNull();
      await expect.element(screen.getByRole('img', {name: 'A small square'})).toBeVisible();
      await expect
        .element(screen.getByRole('link', {name: 'Read the guide (opens in a new tab)'}))
        .toHaveAttribute('href', 'https://example.test/guide');
      await expect.element(screen.getByRole('link', {name: 'Note 1', exact: true})).toBeVisible();
      await expect.element(screen.getByRole('link', {name: 'Source 1, p. 2'})).toBeVisible();
      expect(root.querySelector('math')).not.toBeNull();
      expect(root.textContent).toContain('<strong>not an HTML element</strong>');
      expect(root.querySelector('strong')?.textContent).toBe('strong emphasis');
      expect(getComputedStyle(root.firstElementChild!).marginTop).toBe('0px');
      expect(getComputedStyle(root.lastElementChild!).marginBottom).toBe('0px');
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      if (width === 320) {
        const table = root.querySelector('table')!;
        expect(getComputedStyle(table).overflowX).toBe('auto');
        expect(table.scrollWidth).toBeGreaterThan(table.clientWidth);
        const code = root.querySelector<HTMLPreElement>('pre:has(.language-plain)')!;
        code.focus();
        await userEvent.keyboard('{ArrowRight}');
        await vi.waitFor(() => expect(code.scrollLeft).toBeGreaterThan(0));
      }
    }
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await screen.unmount();
  }
});

test('task checkboxes stay named, immutable and aligned with the first line in editing and prepared prose', async () => {
  const previous = {width: innerWidth, height: innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  const source =
    '- [ ] **Review** ${count} observations $x^2$ with a long explanation that wraps across several lines on a phone\n- [x] Read the [guide](https://example.test/task)\n  - [X] Nested task\n  - Plain child\n- Plain sibling\n\n- [ ] Loose task\n\n  Second paragraph.\n\n[x]: https://example.test/not-a-task-link';
  const prepared = await renderTextTemplate(source);
  for (const Prose of [TextProse, ArticleProse]) {
    const screen = await render(
      <Prose source={source} prepared={prepared} output={captureTextOutput(source, ['42'])} />
    );
    const unchecked = screen.getByRole('checkbox', {name: /^Review 42 observations/});
    const checked = screen.getByRole('checkbox', {name: 'Read the guide (opens in a new tab)'});
    await expect.element(unchecked).not.toBeChecked();
    await expect.element(checked).toBeChecked();
    await expect.element(unchecked).toBeDisabled();
    await expect.element(screen.getByRole('checkbox', {name: 'Nested task'})).toBeChecked();
    const input = unchecked.element() as HTMLInputElement;
    for (const width of [1024, 320]) {
      await page.viewport(width, 900);
      const label = input.closest('label')!;
      const firstLine = label.getClientRects()[0]!;
      const box = label.querySelector('.task-list-box')!.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(firstLine.top - 4);
      expect(box.bottom).toBeLessThanOrEqual(firstLine.bottom + 4);
      expect(box.left).toBeGreaterThanOrEqual(label.closest('li')!.getBoundingClientRect().left);
      expect(getComputedStyle(label.closest('li')!).listStyleType).toBe('none');
      const plain = [...screen.container.querySelectorAll('li')].find(
        item => item.textContent === 'Plain child'
      )!;
      expect(getComputedStyle(plain).listStyleType).toBe('circle');
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    }
    await userEvent.click(screen.getByText('Review', {exact: true}), {force: true});
    await expect.element(unchecked).not.toBeChecked();
    await userEvent.tab();
    await expect.element(screen.getByRole('link', {name: 'guide (opens in a new tab)'})).toHaveFocus();
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await screen.unmount();
  }
});

test('adjacent notes keep semantic reading order and focusable citations without return arrows or axe violations', async () => {
  const source = '## Results\n\n**Count:** ${count}. See [@paper] and note [^n].\n\n[^n]: A useful note.';
  const marks = {citations: new Map([['paper', 1]]), notes: new Map([['n', 1]])};
  const prepared = await renderTextTemplate(source);
  const screen = await render(
    <main>
      <h1>Notebook</h1>
      <TextProse
        source={source}
        output={captureTextOutput(source, ['<not markup>'])}
        marks={marks}
        prepared={prepared}
      />
      <section id="source-1" aria-label="Sources">
        Source one
      </section>
    </main>
  );
  await expect.element(screen.getByRole('heading', {name: 'Results'})).toBeVisible();
  await expect.element(screen.getByText('<not markup>')).toBeVisible();
  await userEvent.tab();
  await expect.element(screen.getByRole('link', {name: 'Source 1'})).toHaveFocus();
  const originalUrl = location.href;
  const originalHistory = history.length;
  await userEvent.keyboard('{Enter}');
  expect(document.activeElement?.id).toBe('source-1');
  expect(location.href).toBe(originalUrl);
  expect(history.length).toBe(originalHistory);
  const note = screen.getByRole('link', {name: 'Note 1', exact: true});
  note.element().focus();
  await userEvent.keyboard('{Enter}');
  expect(document.activeElement?.id).toBe('note-1');
  expect(screen.getByRole('link', {name: 'Back to note 1, reference 1'}).query()).toBeNull();
  expect(note.element().compareDocumentPosition(document.activeElement!)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING
  );
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('new and reordered expressions stay aligned while duplicate expression results remain distinct', async () => {
  const source = '${first} ${first} ${second}';
  const output = captureTextOutput(source, ['one', 'another one', 'two']);
  const screen = await render(<TextProse source={source} output={output} />);
  await expect.element(screen.getByText('another one')).toBeVisible();
  await screen.rerender(<TextProse source="${newValue} ${second} ${ first } ${first}" output={output} />);
  await vi.waitFor(() =>
    expect(screen.container.querySelector('[data-stale]')?.getAttribute('data-stale')).toBe('false')
  );
  expect(Array.from(screen.container.querySelectorAll('data'), element => element.textContent)).toEqual([
    '…',
    'two',
    'one',
    'another one'
  ]);
});

test('keeps a last-good formula during invalid editing and recovers without losing readable math', async () => {
  const screen = await render(<TextProse source="$x^2$" />);
  await vi.waitFor(() => expect(screen.container.querySelector('math')).not.toBeNull());
  await screen.rerender(<TextProse source="$\\frac{x$" />);
  await vi.waitFor(() => expect(screen.container.querySelector('.math-problem')).not.toBeNull());
  expect(screen.container.querySelector('math')).not.toBeNull();
  await screen.rerender(<TextProse source="$y^2$" />);
  await vi.waitFor(() => expect(screen.container.querySelector('.math-problem')).toBeNull());
  await vi.waitFor(() => expect(screen.container.querySelector('math')?.textContent).toContain('y'));
});

test('live numbers stay on the display formula baseline as their values change', async () => {
  const source = '$$A = ${radius}^2 = ${area}$$';
  const prepared = await renderTextTemplate(source);
  const screen = await render(
    <TextProse source={source} prepared={prepared} output={captureTextOutput(source, ['3', '28.3'])} />
  );
  await vi.waitFor(() => {
    const formula = screen.container.querySelector('.katex');
    expect(formula === null ? '' : getComputedStyle(formula).fontFamily).toContain('KaTeX');
  });
  await document.fonts.ready;
  for (const values of [
    ['3', '28.3'],
    ['6', '113.1']
  ]) {
    await screen.rerender(
      <TextProse source={source} prepared={prepared} output={captureTextOutput(source, values)} />
    );
    await vi.waitFor(() => {
      const formula = screen.container.querySelector('.katex-html');
      const equals = formula?.querySelectorAll('.mrel').item(1);
      const numbers = formula?.querySelectorAll('.live-value');
      expect(numbers?.length).toBe(2);
      if (equals === null || equals === undefined || numbers === undefined) {
        throw new Error('The formula has not rendered.');
      }
      for (const number of numbers) {
        expect(
          Math.abs(number.getBoundingClientRect().bottom - equals.getBoundingClientRect().bottom)
        ).toBeLessThan(3);
      }
    });
  }
});

test('real diagram images retain their last good drawing on errors and expose a readable problem', async () => {
  const screen = await render(
    <main>
      <TextProse source={'```dot\ndigraph { a -> b }\n```'} />
    </main>
  );
  await expect.element(screen.getByRole('img', {name: 'Graphviz diagram'})).toBeVisible();
  const first = screen.getByRole('img', {name: 'Graphviz diagram'}).element().getAttribute('src');
  await screen.rerender(
    <main>
      <TextProse source={'```dot\ndigraph { a -> }\n```'} />
    </main>
  );
  await expect.element(screen.getByRole('status')).toBeVisible();
  expect(screen.getByRole('img', {name: 'Graphviz diagram'}).element().getAttribute('src')).toBe(first);
  expect((await axe.run(screen.container)).violations).toEqual([]);
}, 30_000);

test('diagram names use their kind unless the author supplied accessible words', async () => {
  for (const [source, name] of [
    ['```mermaid\nflowchart LR\nA --> B\n```', 'flowchart diagram'],
    [
      '```mermaid\nflowchart LR\naccDescr: Water flows from the spring to the sea\nA --> B\n```',
      'Water flows from the spring to the sea'
    ]
  ]) {
    const screen = await render(
      <main>
        <TextProse source={source} />
      </main>
    );
    await expect.element(screen.getByRole('img', {name}), {timeout: 30_000}).toBeVisible();
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await screen.unmount();
  }
}, 60_000);

test('a mismatched prepared template is never displayed as the current source', async () => {
  const prepared = await renderTextTemplate('Wrong notebook');
  const screen = await render(<TextProse source="Right notebook" prepared={prepared} />);
  await expect.element(screen.getByText('Right notebook')).toBeVisible();
  expect(screen.container.textContent).not.toContain('Wrong notebook');
});

test('JSON-transported prepared output paints immediately and retains distinct repeated values', async () => {
  const source = '${next()} ${next()}';
  const prepared = JSON.parse(JSON.stringify(await renderTextTemplate(source))) as PreparedTextTemplate;
  const screen = await render(
    <TextProse source={source} prepared={prepared} output={captureTextOutput(source, ['first', 'second'])} />
  );
  expect(Array.from(screen.container.querySelectorAll('data'), element => element.textContent)).toEqual([
    'first',
    'second'
  ]);
});

test('pending and refused live URLs expose no request attribute, while safe values update native links and image text', async () => {
  const source = '[Go](${url}) ![${alt}](${url} "${title}")';
  const prepared = await renderTextTemplate(source);
  const screen = await render(
    <main>
      <TextProse source={source} prepared={prepared} />
    </main>
  );
  expect(screen.container.querySelector('a')?.hasAttribute('href')).toBe(false);
  expect(screen.container.querySelector('img')?.hasAttribute('src')).toBe(false);
  const image =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2uoAAAAASUVORK5CYII=';
  await screen.rerender(
    <main>
      <TextProse
        source={source}
        prepared={prepared}
        output={captureTextOutput(source, ['../first', '<safe alt>', image, '"><b>title</b>'])}
      />
    </main>
  );
  await expect.element(screen.getByRole('link', {name: 'Go'})).toHaveAttribute('href', '../first');
  await expect.element(screen.getByRole('img', {name: '<safe alt>'})).toHaveAttribute('src', image);
  expect(screen.getByRole('img', {name: '<safe alt>'}).element().getAttribute('title')).toBe(
    '"><b>title</b>'
  );
  expect(screen.container.querySelector('b')).toBeNull();
  await screen.rerender(
    <main>
      <TextProse
        source={source}
        prepared={prepared}
        output={captureTextOutput(source, ['javascript:bad()', 'Image', 'java\tscript:bad()', 'Title'])}
      />
    </main>
  );
  expect(screen.container.querySelector('a')?.hasAttribute('href')).toBe(false);
  expect(screen.container.querySelector('img')?.hasAttribute('src')).toBe(false);
  await expect.element(screen.getByText('This link address is unsafe.')).toBeVisible();
  await expect.element(screen.getByText('This image address is unsafe.')).toBeVisible();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('global note backlinks return to the actual references across cells without changing URL or history', async () => {
  const idPrefix = 'notebook-one';
  const anchorPrefix = 'introduction';
  const targetIds = [1, 2].map(occurrence =>
    computeTextNoteReferenceId(anchorPrefix, 1, occurrence, idPrefix)
  );
  const marks = {
    idPrefix,
    citations: new Map<string, number>(),
    notes: new Map([['shared', 1]]),
    noteBacklinks: new Map([
      ['shared', targetIds.map((targetId, index) => ({targetId, label: `Back to introduction ${index + 1}`}))]
    ])
  };
  const referenceSource = 'First [^shared], and again [^shared].';
  const definitionSource = '[^shared]: The shared note lives in another cell.';
  const [references, definition] = await Promise.all([
    renderTextTemplate(referenceSource),
    renderTextTemplate(definitionSource)
  ]);
  const screen = await render(
    <main>
      <h1>Notebook</h1>
      <TextProse source={referenceSource} prepared={references} marks={marks} anchorPrefix={anchorPrefix} />
      <TextProse source={definitionSource} prepared={definition} marks={marks} anchorPrefix="details" />
    </main>
  );
  const oldUrl = location.href;
  const oldHistory = history.length;
  const noteLinks = screen.getByRole('link', {name: 'Note 1', exact: true});
  for (const [index, targetId] of targetIds.entries()) {
    const reference = noteLinks.nth(index);
    expect(reference.element().id).toBe(targetId);
    await userEvent.click(reference);
    expect(document.activeElement?.id).toBe(computeTextMarkId('note', 1, idPrefix));
    const backlink = screen.getByRole('link', {name: `Back to introduction ${index + 1}`, exact: true});
    expect(decodeURIComponent(backlink.element().getAttribute('href')?.slice(1) ?? '')).toBe(targetId);
    await userEvent.click(backlink);
    await expect.element(reference).toHaveFocus();
    expect(location.href).toBe(oldUrl);
    expect(history.length).toBe(oldHistory);
  }
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
