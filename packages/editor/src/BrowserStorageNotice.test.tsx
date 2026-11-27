import '#/index.css';
import axe from 'axe-core';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {BrowserStorageNotice} from '#/BrowserStorageNotice.tsx';

/*
 * Tests.
 */

test('refused session storage still explains the lifetime once and remembers dismissal while editing', async () => {
  const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage is unavailable', 'SecurityError');
  });
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage is unavailable', 'SecurityError');
  });
  try {
    const screen = await render(<BrowserStorageNotice />);
    await expect.element(screen.getByRole('status')).toBeVisible();
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole('button', {name: 'Got it'}));
    await expect.element(screen.getByRole('status')).not.toBeInTheDocument();
    await screen.unmount();
    const reopened = await render(<BrowserStorageNotice />);
    await expect.element(reopened.getByRole('status')).not.toBeInTheDocument();
  } finally {
    get.mockRestore();
    set.mockRestore();
  }
});
