import '#/index.css';
import {act} from 'react';
import {hydrateRoot} from 'react-dom/client';
import type {Root} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ReadCodeBlock} from '#/ReadCodeBlock.tsx';
import type * as HighlightModule from '#/readCodeHighlight.ts';
import type {ReadCodeLanguage} from '#/types/readCode.ts';

const loading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  return {gate: createDeferred<void>(), state: {requested: false}};
});

// Delay the real module, not its tokenizer or results.
vi.mock('#/readCodeHighlight.ts', async original => {
  loading.state.requested = true;
  await loading.gate.promise;
  return original<typeof HighlightModule>();
});

const SOURCE = '// 😀 <img src=x onerror="bad()">\r\nexport const value = "<script>bad()</script>";\r\n\r\n';
const REPLACEMENT = 'export const next = "新しい 🪐";\r\n';

/*
 * Tests.
 */

test('late real highlighting preserves source and geometry, and cannot revive replaced or retired code', async () => {
  onTestFinished(() => loading.gate.resolve());
  const screen = await render(<ReadCodeBlock source={SOURCE} language="ts" />);
  const block = screen.getByRole('group', {name: 'TypeScript source'}).element() as HTMLElement;
  const code = block.querySelector('code')!;
  await expect.poll(() => loading.state.requested).toBe(true);
  await document.fonts.ready;
  expect(code.textContent).toBe(SOURCE);
  expect(code.querySelector('span')).toBeNull();
  expect(block.dataset.highlight).toBe('pending');
  expect(block.querySelector('img, script')).toBeNull();
  const before = block.getBoundingClientRect();

  const replaced = await render(<ReadCodeBlock source="const old = 1;" language="ts" />);
  const retired = await render(<ReadCodeBlock source="const retired = 2;" language="ts" />);
  const retiredCode = retired.container.querySelector('code')!;
  await Promise.all([
    waitForVisibility(replaced.container.querySelector('pre')!, 'visible'),
    waitForVisibility(retired.container.querySelector('pre')!, 'visible')
  ]);
  await replaced.rerender(<ReadCodeBlock source={REPLACEMENT} language="ts" />);
  await retired.unmount();
  loading.gate.resolve();

  await expect.poll(() => code.querySelector('span')).not.toBeNull();
  expect(block.dataset.highlight).toBe('done');
  const replacementCode = replaced.container.querySelector('code')!;
  await expect.poll(() => replacementCode.querySelector('span')).not.toBeNull();
  expect(code.textContent).toBe(SOURCE);
  expect(replacementCode.textContent).toBe(REPLACEMENT);
  expect(retiredCode.textContent).toBe('const retired = 2;');
  expect(retiredCode.querySelector('span')).toBeNull();
  expect(block.querySelector('img, script')).toBeNull();
  expect(block.getBoundingClientRect().height).toBe(before.height);
});

test('parsed server source preserves CRLF through offscreen hydration and real highlighting', async () => {
  const container = document.createElement('div');
  container.style.paddingTop = '200vh';
  let root: Root | undefined;
  onTestFinished(async () => {
    await runAct(() => root?.unmount());
    container.remove();
    loading.gate.resolve();
  });
  const node = <ReadCodeBlock source={SOURCE} language="ts" />;
  container.innerHTML = renderToString(node);
  document.body.append(container);
  const block = container.querySelector('pre')!;
  const code = block.querySelector('code')!;
  expect(block.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
  expect(code.textContent).toBe(SOURCE);
  expect(code.querySelector('img, script')).toBeNull();
  const before = block.getBoundingClientRect().height;
  const hydrationErrors: unknown[] = [];
  await runAct(() => {
    root = hydrateRoot(container, node, {onRecoverableError: error => hydrationErrors.push(error)});
  });
  await waitForVisibility(block, 'hidden');
  expect(code.textContent).toBe(SOURCE);
  expect(hydrationErrors).toEqual([]);
  loading.gate.resolve();
  block.scrollIntoView();
  await expect.poll(() => code.querySelector('span')).not.toBeNull();
  expect(code.textContent).toBe(SOURCE);
  expect(code.querySelector('img, script')).toBeNull();
  expect(block.getBoundingClientRect().height).toBe(before);
});

test.each<{language: ReadCodeLanguage; source: string}>([
  {language: 'ts', source: 'export const value: number = 42;\r\n'},
  {language: 'py', source: 'def answer():\n    return "🪐"\n'},
  {language: 'r', source: 'answer <- function() { TRUE }\n'},
  {language: 'sql', source: 'SELECT "<p>" AS answer FROM observations;\n'},
  {language: 'md', source: '# Heading\n\n**Bold** and `code`\n'},
  {language: 'data', source: 'name,value\r\n"🪐, star",42\r\n'},
  {language: 'html', source: '<p title="🪐">&amp;</p><script>const answer = 42;</script>\n'},
  {language: 'css', source: '.answer { color: red; --label: "🪐"; }\n'}
])('colors $language with its real grammar without changing authored text', async ({language, source}) => {
  const screen = await render(<ReadCodeBlock source={source} language={language} />);
  const code = screen.container.querySelector('code')!;
  await expect.poll(() => code.querySelectorAll('span').length).toBeGreaterThan(1);
  expect(code.textContent).toBe(source);
  expect(code.querySelector('p, script, style')).toBeNull();
  const colors = new Set(Array.from(code.querySelectorAll('span'), span => getComputedStyle(span).color));
  expect(colors.size).toBeGreaterThan(1);
});

test('native selection and keyboard scrolling work without an editing surface', async () => {
  const source = `export const longValue = "${'selectable '.repeat(80)}";`;
  const screen = await render(
    <div style={{width: '16rem'}}>
      <ReadCodeBlock source={source} language="ts" />
    </div>
  );
  const block = screen.getByRole('group', {name: 'TypeScript source'}).element() as HTMLElement;
  const code = block.querySelector('code')!;
  await expect.poll(() => code.querySelector('span')).not.toBeNull();
  const selection = window.getSelection()!;
  onTestFinished(() => selection.removeAllRanges());
  const range = document.createRange();
  range.selectNodeContents(code);
  selection.removeAllRanges();
  selection.addRange(range);
  expect(selection.toString()).toBe(source);
  selection.removeAllRanges();
  expect(block.scrollWidth).toBeGreaterThan(block.clientWidth);
  block.focus();
  await expect.element(block).toHaveFocus();
  await userEvent.keyboard('{ArrowRight}');
  await expect.poll(() => block.scrollLeft).toBeGreaterThan(0);
  expect(code.textContent).toBe(source);
});

test('off-screen source stays plain until its real viewport reveal', async () => {
  const screen = await render(
    <div style={{paddingTop: '200vh'}}>
      <ReadCodeBlock source={SOURCE} language="ts" />
    </div>
  );
  const block = screen.getByRole('group', {name: 'TypeScript source'}).element();
  const code = block.querySelector('code')!;
  await waitForVisibility(block, 'hidden');
  expect(code.textContent).toBe(SOURCE);
  expect(code.querySelector('span')).toBeNull();
  block.scrollIntoView();
  await expect.poll(() => code.querySelector('span')).not.toBeNull();
  expect(code.textContent).toBe(SOURCE);
});

/*
 * Helpers.
 */

function waitForVisibility(element: Element, visibility: 'visible' | 'hidden'): Promise<void> {
  return new Promise(resolve => {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting === (visibility === 'visible'))) {
        observer.disconnect();
        resolve();
      }
    });
    observer.observe(element);
    onTestFinished(() => observer.disconnect());
  });
}

async function runAct(callback: () => void): Promise<void> {
  const previous: unknown = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  try {
    await act(async () => callback());
  } finally {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
  }
}
