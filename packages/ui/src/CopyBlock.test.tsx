import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {CopyBlock} from '#/CopyBlock.tsx';

/*
 * Tests.
 */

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
    const before = screen.container.getBoundingClientRect();
    await userEvent.click(screen.getByRole('button', {name: 'Copy address'}));
    const status = screen.getByRole('status');
    await expect.element(status).toHaveTextContent('Could not copy. Select the text and copy it.');
    expect(screen.container.getBoundingClientRect().height).toBe(before.height);
    expect(screen.container.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    expect(getComputedStyle(screen.container.querySelector('pre')!).userSelect).toBe('text');
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole('button', {name: 'Copy address'}));
    await expect.element(status).toHaveTextContent('Copied.');
    expect(screen.container.getBoundingClientRect().height).toBe(before.height);
  });
}
