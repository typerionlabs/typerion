import '#/index.css';
import axe from 'axe-core';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {CopyBlock} from '#/CopyBlock.tsx';

/*
 * Constants.
 */

const CONFIRMATION_MS = 2000;

/*
 * Tests.
 */

test('server markup leaves clipboard feedback empty until a copy is attempted', () => {
  const html = renderToString(<CopyBlock text="https://example.com/mcp" />);
  expect(html).not.toContain('Could not copy.');
  const container = document.createElement('div');
  container.innerHTML = html;
  expect(container.querySelector('[role="status"]')?.textContent).toBe('');
});

for (const theme of ['light', 'dark']) {
  test(`a refused clipboard leaves selectable text and one announcement without moving the ${theme} phone layout`, async () => {
    await page.viewport(320, 640);
    const previousTheme = document.documentElement.className;
    document.documentElement.className = theme;
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockRejectedValueOnce(new Error('Denied'))
      .mockResolvedValue();
    onTestFinished(async () => {
      writeText.mockRestore();
      document.documentElement.className = previousTheme;
      await page.viewport(1280, 900);
    });
    const text = 'https://example.com/' + 'long-path/'.repeat(20);
    const screen = await render(<CopyBlock text={text} label="Copy address" />);
    expect(screen.container.textContent).not.toContain('Could not copy.');
    await expect.element(screen.getByRole('status')).toHaveTextContent('');
    const before = screen.container.getBoundingClientRect();
    await userEvent.click(screen.getByRole('button', {name: 'Copy address'}));
    const status = screen.getByRole('status');
    await expect.element(status).toHaveTextContent('Could not copy. Select the text and copy it.');
    expect(screen.container.getBoundingClientRect().height).toBe(before.height);
    expect(screen.container.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    expect(getComputedStyle(screen.container.querySelector('pre')!).userSelect).toBe('text');
    const pre = screen.container.querySelector('pre')!.getBoundingClientRect();
    const control = screen.getByRole('button', {name: 'Copy address'}).element().getBoundingClientRect();
    expect(pre.right).toBeLessThanOrEqual(control.left);
    expect(control.top + control.height / 2).toBeLessThan(pre.top + pre.height / 2);
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole('button', {name: 'Copy address'}));
    await expect.element(status).toHaveTextContent('Copied.');
    expect(screen.container.getBoundingClientRect().height).toBe(before.height);
    await userEvent.unhover(screen.getByRole('button', {name: 'Copy address'}));
    await userEvent.hover(screen.getByRole('button', {name: 'Copy address'}));
    await expect.element(page.getByRole('tooltip', {includeHidden: true})).toHaveTextContent('Copied');
  });
}

test.each([
  {name: 'single line', text: 'https://example.com/mcp', isMultiline: false},
  {name: 'several lines', text: '{\n  "url": "https://example.com/mcp"\n}', isMultiline: true}
])('the $name control stays beside selectable text at phone width', async ({text, isMultiline}) => {
  await page.viewport(320, 640);
  onTestFinished(() => page.viewport(1280, 900));
  const screen = await render(<CopyBlock text={text} />);
  const pre = screen.container.querySelector('pre')!.getBoundingClientRect();
  const control = screen.getByRole('button', {name: 'Copy'}).element().getBoundingClientRect();
  expect(pre.right).toBeLessThanOrEqual(control.left);
  if (isMultiline) {
    expect(control.bottom).toBeLessThan(pre.bottom);
  } else {
    expect(control.top + control.height / 2).toBeCloseTo(pre.top + pre.height / 2, 0);
  }
  expect(screen.container.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

test('each copy is announced once and restarts its brief confirmation', async () => {
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    writeText.mockRestore();
    vi.useRealTimers();
  });
  const screen = await render(<CopyBlock text="https://example.com/mcp" label="Copy address" />);
  const status = screen.getByRole('status').element();
  const said = vi.fn();
  const observer = new MutationObserver(() => said(status.textContent));
  observer.observe(status, {childList: true, subtree: true, characterData: true});
  onTestFinished(() => observer.disconnect());
  const copy = screen.getByRole('button', {name: 'Copy address'});

  await copy.click();
  await expect.element(screen.getByRole('status')).toHaveTextContent('Copied.');
  await vi.advanceTimersByTimeAsync(CONFIRMATION_MS / 2);
  await copy.click();
  await expect.element(screen.getByRole('status')).toHaveTextContent('Copied.');
  expect(said.mock.calls.filter(([text]) => text === 'Copied.')).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(CONFIRMATION_MS - 1);
  expect(status.textContent).toBe('Copied.');
  await vi.advanceTimersByTimeAsync(1);
  await expect.poll(() => status.textContent).toBe('');
});
