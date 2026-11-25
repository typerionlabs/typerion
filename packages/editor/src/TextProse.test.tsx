import '#/index.css';
import axe from 'axe-core';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {computeTextMarkId, computeTextNoteReferenceId} from '#/textAnchors.ts';
import {captureTextOutput} from '#/textOutput.fixture.ts';
import {TextProse, TOUCH_TARGET_VARIABLE} from '#/TextProse.tsx';
import {renderTextTemplate} from '#/textRendering.ts';
import type {PreparedTextTemplate} from '#/textTemplate.ts';
import {token} from '#styled-system/tokens/index.js';

/*
 * Tests.
 */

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

test('rejects supplied metadata from another source and publishes the actual displayed template', async () => {
  const wrong = await renderTextTemplate('Wrong notebook [@wrong].');
  const source = 'Right notebook [@paper].';
  const notified = vi.fn<(template: PreparedTextTemplate | undefined) => void>();
  const screen = await render(
    <TextProse source={source} prepared={wrong} onTemplateChange={notified} mode="article" />
  );
  await vi.waitFor(() => expect(notified.mock.calls.at(-1)?.[0]?.source).toBe(source));
  const current = notified.mock.calls.at(-1)?.[0];
  expect(
    notified.mock.calls.every(([template]) => template === undefined || template.source === source)
  ).toBe(true);
  expect(current?.source).toBe(source);
  expect(current?.marks).toMatchObject([{kind: 'citation', citation: {key: 'paper'}}]);
  expect(screen.container.textContent).not.toContain('Wrong notebook');
  expect(screen.container.querySelector('[data-stale="true"]')).toBeNull();
});

test('the touch target variable is the token’s, and the page gives it a positive length', () => {
  expect(`var(${TOUCH_TARGET_VARIABLE})`).toBe(token.var('sizes.touchTarget'));
  const value = getComputedStyle(document.documentElement).getPropertyValue(TOUCH_TARGET_VARIABLE).trim();
  expect(value).toMatch(/^\d*\.?\d+(?:px|rem)$/);
  expect(Number.parseFloat(value)).toBeGreaterThan(0);
});
