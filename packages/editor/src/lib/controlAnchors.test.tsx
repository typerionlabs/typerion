import '#/index.css';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import {NativeButton, Slider} from '@typerionlabs/ui';
import {StrictMode, useEffect, useState} from 'react';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {CELL_CONTROLS, HELD_OUTPUT, heldOutputStyles, watchControlAnchors} from '#/lib/controlAnchors.ts';
import {NotebookReader} from '#/NotebookReader.tsx';
import {prepareNotebookReader} from '#/readerPreparation.ts';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import type {NotebookReaderSource} from '#/types/reader.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const MIN_WORDS = 1;
const MAX_WORDS = 60;
const OUTPUT_WIDTH_PX = 160;
const TAIL_PARAGRAPHS = 40;
const LONG_WORDS = 'word '.repeat(MAX_WORDS).trim();
const ANCHOR_SCREEN = {width: 390, height: 1600};
const MAX_ANCHOR_DRIFT_PX = 1;
const LOAD_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 60_000;
const SANDBOX_ORIGIN = `http://anchor-reader.localhost:${SANDBOX_PORT}`;
const LONG_PROSE = 'More of the notebook, under the slider.\n\n'.repeat(TAIL_PARAGRAPHS);
const FRAME_HEIGHT_PX = 120;
const MIN_GROWTH_FACTOR = 3;

const ordinaryOutput = css({display: 'block', minHeight: 'touchTarget', lineHeight: 'body'});
const heldOutput = css({...heldOutputStyles, display: 'block', minHeight: 'touchTarget', lineHeight: 'body'});
const heldParent = css({
  ...heldOutputStyles,
  padding: 'output',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border'
});
const heldFrame = css(heldOutputStyles);
const frame = css({display: 'block', width: 'fill', borderWidth: 'none'});

/*
 * Tests.
 */

test('disposing and reconnecting the owner releases peak floors without losing the ordinary minimum', async () => {
  const screen = await render(
    <StrictMode>
      <ControlScene ownership="connected" />
    </StrictMode>
  );
  const output = screen.getByLabelText('Reactive words').element();
  const naturalHeight = screen.getByLabelText('Ordinary minimum').element().getBoundingClientRect().height;
  expect(output.getBoundingClientRect().height).toBe(naturalHeight);

  for (let cycle = 0; cycle < 2; cycle++) {
    if (cycle > 0) {
      await screen.rerender(
        <StrictMode>
          <ControlScene ownership="connected" />
        </StrictMode>
      );
    }
    await growAndShrink(
      screen.getByRole('slider', {name: 'Words', exact: true}).element() as HTMLElement,
      output
    );

    await screen.rerender(
      <StrictMode>
        <ControlScene ownership="disconnected" />
      </StrictMode>
    );
    await afterPaint();
    expect(output.getBoundingClientRect().height).toBe(naturalHeight);
  }
});

test('removing the source control retires its floor before another frame can anchor to the missing row', async () => {
  const screen = await render(<ControlScene ownership="connected" />);
  const output = screen.getByLabelText('Reactive words').element();
  const naturalHeight = output.getBoundingClientRect().height;
  await growAndShrink(
    screen.getByRole('slider', {name: 'Words', exact: true}).element() as HTMLElement,
    output
  );

  await userEvent.click(screen.getByRole('button', {name: 'Remove control', exact: true}));
  await afterPaint();
  expect(output.getBoundingClientRect().height).toBe(naturalHeight);
});

test('cancelling a gesture releases floors without scrolling against the page pan', async () => {
  const root = document.documentElement;
  const previousPolicy = root.style.overflowAnchor;
  root.style.overflowAnchor = 'none';
  onTestFinished(() => {
    root.style.overflowAnchor = previousPolicy;
  });
  const screen = await render(<ControlScene ownership="connected" />);
  const output = screen.getByLabelText('Reactive words').element();
  const naturalHeight = output.getBoundingClientRect().height;
  const slider = screen.getByRole('slider', {name: 'Words', exact: true}).element() as HTMLElement;
  await growAndShrink(slider, output);
  const scrollBeforeCancel = window.scrollY;

  slider.dispatchEvent(new PointerEvent('pointercancel', {bubbles: true}));
  await afterPaint();
  expect(output.getBoundingClientRect().height).toBe(naturalHeight);
  expect(window.scrollY).toBe(scrollBeforeCancel);
});

test('nested padded floors stay stable without stretching the view they surround', async () => {
  const screen = await render(<ControlScene ownership="connected" />);
  const output = screen.getByLabelText('Reactive words').element();
  const parent = screen.getByLabelText('Nested output').element();
  const view = screen.getByTitle('Held view').element();
  const naturalOutputHeight = output.getBoundingClientRect().height;
  const naturalParentHeight = parent.getBoundingClientRect().height;
  const tallest = await growAndShrink(
    screen.getByRole('slider', {name: 'Words', exact: true}).element() as HTMLElement,
    output
  );
  await afterPaint();
  expect(view.getBoundingClientRect().height).toBe(FRAME_HEIGHT_PX);
  expect(
    Math.abs(parent.getBoundingClientRect().height - (naturalParentHeight + tallest - naturalOutputHeight))
  ).toBeLessThanOrEqual(MAX_ANCHOR_DRIFT_PX);

  await screen.rerender(<ControlScene ownership="disconnected" />);
  await afterPaint();
  expect(view.getBoundingClientRect().height).toBe(FRAME_HEIGHT_PX);
  expect(parent.getBoundingClientRect().height).toBe(naturalParentHeight);
});

test('unmounting a sibling owner preserves the surviving control session', async () => {
  const screen = await render(
    <>
      <section key="first" aria-label="First owner">
        <ControlScene ownership="connected" />
      </section>
      <section key="second" aria-label="Second owner">
        <ControlScene ownership="connected" />
      </section>
    </>
  );
  const first = screen.getByRole('region', {name: 'First owner', exact: true});
  const output = first.getByLabelText('Reactive words').element();
  const tallest = await growAndShrink(
    first.getByRole('slider', {name: 'Words', exact: true}).element() as HTMLElement,
    output
  );

  await screen.rerender(
    <>
      <section key="first" aria-label="First owner">
        <ControlScene ownership="connected" />
      </section>
    </>
  );
  await afterPaint();
  expect(output.getBoundingClientRect().height).toBe(tallest);
});

test(
  'a provider-free reader keeps its native control in place when real prose above it shrinks',
  async () => {
    const previousViewport = {width: window.innerWidth, height: window.innerHeight};
    onTestFinished(() => page.viewport(previousViewport.width, previousViewport.height));
    await page.viewport(ANCHOR_SCREEN.width, ANCHOR_SCREEN.height);
    const source = await prepare(
      [
        '```ts {#words read=""}\n' +
          "import {computed, signal} from 'typerion:signal';\n" +
          `export const count = signal(${MAX_WORDS});\n` +
          "export const said = computed(() => 'word '.repeat(count.get()));\n" +
          '```',
        '<!-- cell said -->\n\n${cell.words.said}',
        '```ts {#control}\n' +
          "import {count} from 'cell:words';\n" +
          "import {slider} from 'typerion:input';\n" +
          "import {effect} from 'typerion:signal';\n" +
          `const words = slider({label: 'Words', min: ${MIN_WORDS}, max: ${MAX_WORDS}, value: ${MAX_WORDS}, step: 1});\n` +
          'effect(() => count.set(words.get()));\n' +
          '```',
        '<!-- cell tail -->\n\n' + LONG_PROSE
      ].join('\n\n')
    );
    const screen = await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} headingPlacement="pageEdge" />
    );
    await expect
      .element(screen.getByText(LONG_WORDS, {exact: true}), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    const control = screen.getByRole('slider', {name: 'Words', exact: true});
    await expect.element(control, {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await document.fonts.ready;
    window.scrollTo({top: 0, behavior: 'instant'});
    const slider = control.element() as HTMLElement;
    slider.focus();
    expect(window.scrollY).toBe(0);
    const before = slider.getBoundingClientRect().top;
    await userEvent.keyboard('{Home}');
    await expect.element(screen.getByText('word', {exact: true}), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await afterPaint();
    expect(Math.abs(slider.getBoundingClientRect().top - before)).toBeLessThanOrEqual(MAX_ANCHOR_DRIFT_PX);
  },
  TEST_TIMEOUT_MS
);

/*
 * Helpers.
 */

function ControlScene({ownership}: {ownership: 'connected' | 'disconnected'}) {
  const [words, setWords] = useState(MIN_WORDS);
  const [hasControl, setHasControl] = useState(true);
  useEffect(() => {
    if (ownership === 'connected') {
      return watchControlAnchors();
    }
    return undefined;
  }, [ownership]);
  return (
    <div style={{width: OUTPUT_WIDTH_PX}}>
      <output className={ordinaryOutput} aria-label="Ordinary minimum">
        word
      </output>
      <section className={heldParent} aria-label="Nested output" {...HELD_OUTPUT}>
        <div className={heldFrame} {...HELD_OUTPUT}>
          <iframe
            title="Held view"
            className={frame}
            style={{height: FRAME_HEIGHT_PX}}
            srcDoc="<p>Fixed view</p>"
          />
        </div>
        <output className={heldOutput} aria-label="Reactive words" {...HELD_OUTPUT}>
          {'word '.repeat(words).trim()}
        </output>
      </section>
      {hasControl && (
        <ul {...CELL_CONTROLS}>
          <li>
            <Slider
              label="Words"
              value={words}
              min={MIN_WORDS}
              max={MAX_WORDS}
              defaultValue={MIN_WORDS}
              onChange={setWords}
            />
          </li>
        </ul>
      )}
      <NativeButton onPress={() => setHasControl(false)}>Remove control</NativeButton>
      {Array.from({length: TAIL_PARAGRAPHS}, (_, index) => (
        <p key={index}>More of the notebook, under the slider.</p>
      ))}
    </div>
  );
}

/** @sideEffect Changes real words through the native range input and observes their retained height. */
async function growAndShrink(slider: HTMLElement, output: Element): Promise<number> {
  const naturalHeight = output.getBoundingClientRect().height;
  slider.focus();
  await userEvent.keyboard('{End}');
  await expect.poll(() => output.textContent).toBe(LONG_WORDS);
  await afterPaint();
  const tallest = output.getBoundingClientRect().height;
  expect(tallest).toBeGreaterThan(naturalHeight * MIN_GROWTH_FACTOR);
  await userEvent.keyboard('{Home}');
  await expect.poll(() => output.textContent).toBe('word');
  await afterPaint();
  expect(output.getBoundingClientRect().height).toBe(tallest);
  return tallest;
}

/** @sideEffect Waits until the preceding layout has been painted. */
async function afterPaint(): Promise<void> {
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

/** @sideEffect Compiles and prepares a real reader source, then disposes its checker. */
async function prepare(body: string): Promise<NotebookReaderSource> {
  const parsed = readNotebookFile(
    `---\ntyperion: 1\ntitle: Control geometry\nsummary: A live article.\n---\n\n${body}\n`
  );
  if (parsed.notebook === undefined) {
    throw new Error('The control geometry notebook did not parse.');
  }
  const checker = createNotebookChecker({resolve: async () => ({kind: 'missing'})});
  try {
    const checked = await checker.check(parsed.notebook);
    if (checked.kind !== 'checked') {
      throw new Error(checked.message);
    }
    expect(checked.result.problems).toEqual([]);
    return await prepareNotebookReader({
      notebook: parsed.notebook,
      build: checked.result,
      idPrefix: 'control-geometry'
    });
  } finally {
    checker.dispose();
  }
}
