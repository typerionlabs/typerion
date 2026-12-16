import '#/index.css';
import axe from 'axe-core';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {CopyBlock, CopyLinkBlock} from '#/CopyBlock.tsx';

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
  test(`a refused clipboard shows a recovery message in the ${theme} phone layout`, async () => {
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
    await userEvent.click(screen.getByRole('button', {name: 'Copy address'}));
    const status = screen.getByRole('status');
    await expect.element(status).toHaveTextContent('Could not copy. Select the text and copy it.');
    await expect.element(status).toBeVisible();
    expect(screen.container.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    expect(getComputedStyle(screen.container.querySelector('pre')!).userSelect).toBe('text');
    const pre = screen.container.querySelector('pre')!.getBoundingClientRect();
    const control = screen.getByRole('button', {name: 'Copy address'}).element().getBoundingClientRect();
    expect(pre.right).toBeLessThanOrEqual(control.left);
    expect(control.top + control.height / 2).toBeLessThan(pre.top + pre.height / 2);
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole('button', {name: 'Copy address'}));
    await expect.element(status).toHaveTextContent('Copied.');
    expect(status.element().getBoundingClientRect().height).toBeLessThanOrEqual(1);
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
  const before = screen.container.getBoundingClientRect().toJSON();
  const root = screen.container.firstElementChild!;
  expect(root.getBoundingClientRect().height).toBe(root.firstElementChild!.getBoundingClientRect().height);

  await copy.click();
  await expect.element(screen.getByRole('status')).toHaveTextContent('Copied.');
  expect(screen.container.getBoundingClientRect().toJSON()).toEqual(before);
  expect(status.getAttribute('aria-live')).toBe('polite');
  expect(status.getBoundingClientRect().height).toBeLessThanOrEqual(1);
  expect(status.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  expect(getComputedStyle(status).position).toBe('absolute');
  await vi.advanceTimersByTimeAsync(CONFIRMATION_MS / 2);
  await copy.click();
  await expect.element(screen.getByRole('status')).toHaveTextContent('Copied.');
  expect(said.mock.calls.filter(([text]) => text === 'Copied.')).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(CONFIRMATION_MS - 1);
  expect(status.textContent).toBe('Copied.');
  await vi.advanceTimersByTimeAsync(1);
  await expect.poll(() => status.textContent).toBe('');
});

test('a long linked address wraps fully beside its top-aligned copy control', async () => {
  await page.viewport(320, 640);
  const url = `https://example.com/@milo/${'notebook-'.repeat(20)}`;
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  onTestFinished(async () => {
    writeText.mockRestore();
    await page.viewport(1280, 900);
  });
  const screen = await render(<CopyLinkBlock url={url} />);
  const link = screen.getByRole('link', {name: `${url} (opens in a new tab)`});
  await expect.element(link).toHaveAttribute('href', url);
  await expect.element(link).toHaveAttribute('target', '_blank');
  expect(link.element().querySelector('svg')).toBeNull();
  const range = document.createRange();
  range.selectNodeContents(link.element());
  expect(range.getClientRects().length).toBeGreaterThan(1);
  expect(link.element().scrollWidth).toBeLessThanOrEqual(link.element().clientWidth);
  expect(link.element().scrollHeight).toBeLessThanOrEqual(link.element().clientHeight);
  const control = screen.getByRole('button', {name: 'Copy', exact: true}).element().getBoundingClientRect();
  const address = link.element().getBoundingClientRect();
  expect(control.left).toBeGreaterThanOrEqual(address.right);
  expect(control.bottom).toBeLessThan(address.bottom);
  expect(screen.container.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  link.element().focus();
  await userEvent.keyboard('{Tab}');
  const copy = screen.getByRole('button', {name: 'Copy', exact: true});
  await expect.element(copy).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(writeText).toHaveBeenCalledWith(url);
  await expect.element(screen.getByRole('status')).toHaveTextContent('Copied.');
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
