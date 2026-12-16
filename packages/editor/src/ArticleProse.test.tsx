import '#/index.css';
import type {PreparedTextTemplate} from '@typerionlabs/format/text-preparation';
import {KEYBOARD_PLATFORM_SCRIPT} from '@typerionlabs/ui/keyboard-platform';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {ArticleProse} from '#/ArticleProse.tsx';
import {renderTextTemplate} from '#/textRendering.ts';

/*
 * Tests.
 */

test('replaces a last-good diagram with its current failure in a reader', async () => {
  const screen = await render(<ArticleProse source={'```dot\ndigraph { a -> b }\n```'} />);
  await expect.element(screen.getByRole('img', {name: 'Graphviz diagram'})).toBeVisible();
  await screen.rerender(<ArticleProse source={'```dot\ndigraph { a -> }\n```'} />);
  await expect.element(screen.getByRole('status')).toBeVisible();
  await expect.element(screen.getByRole('img', {name: 'Graphviz diagram'})).not.toBeInTheDocument();
}, 30_000);

test('rejects supplied metadata from another source and publishes the actual displayed template', async () => {
  const wrong = await renderTextTemplate('Wrong notebook [@wrong].');
  const source = 'Right notebook [@paper].';
  const notified = vi.fn<(template: PreparedTextTemplate | undefined) => void>();
  const screen = await render(<ArticleProse source={source} prepared={wrong} onTemplateChange={notified} />);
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

test.each([
  {platform: 'MacIntel', expected: '⌘'},
  {platform: 'Win32', expected: 'Ctrl'},
  {platform: 'Linux x86_64', expected: 'Ctrl'},
  {platform: '', expected: 'Ctrl'}
])('key notation renders safely and fits its own label on $platform', async ({platform, expected}) => {
  const root = document.documentElement;
  const previous = root.getAttribute('data-keyboard-platform');
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  vi.spyOn(navigator, 'vendor', 'get').mockReturnValue('');
  vi.spyOn(navigator, 'maxTouchPoints', 'get').mockReturnValue(0);
  onTestFinished(() => {
    vi.restoreAllMocks();
    if (previous === null) {
      root.removeAttribute('data-keyboard-platform');
    } else {
      root.setAttribute('data-keyboard-platform', previous);
    }
  });
  root.removeAttribute('data-keyboard-platform');
  const source = 'Press <kbd>Mod</kbd>+<kbd>Enter</kbd>.';
  const prepared = await renderTextTemplate(source);
  const screen = await render(<ArticleProse source={source} prepared={prepared} />);
  await document.fonts.ready;
  const key = screen.container.querySelector<HTMLElement>('kbd')!;
  const script = document.createElement('script');
  script.textContent = KEYBOARD_PLATFORM_SCRIPT;
  document.head.append(script);
  script.remove();
  const label = [...key.querySelectorAll('span[data-keyboard]')].find(
    node => getComputedStyle(node).visibility === 'visible'
  );
  expect(label?.textContent).toBe(expected);
  expect(key.querySelector('[data-modifier-key]')!.getBoundingClientRect().width).toBe(
    label!.getBoundingClientRect().width
  );
  await expect.element(screen.getByText('Enter', {exact: true})).toBeVisible();
});
