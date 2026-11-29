import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {KeyboardShortcut} from '#/KeyboardShortcut.tsx';

/*
 * Tests.
 */

test.each([
  {platform: 'MacIntel', userAgent: 'Macintosh', expected: '⌘↵'},
  {platform: 'Win32', userAgent: 'Windows NT 10.0', expected: 'Ctrl+Enter'},
  {platform: 'Linux x86_64', userAgent: 'Macintosh; Intel Mac OS X 10_15_7', expected: 'Ctrl+Enter'}
])(
  'names the binding on $platform despite user agent $userAgent',
  async ({platform, userAgent, expected}) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    vi.spyOn(navigator, 'maxTouchPoints', 'get').mockReturnValue(0);
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const screen = await render(<KeyboardShortcut shortcut="Mod+Enter" />);
    await expect.element(screen.getByText(expected, {exact: true})).toBeVisible();
    expect(screen.getByText(expected, {exact: true}).element().closest('[aria-hidden="true"]')).toBeNull();
    expect((await axe.run(screen.container)).violations).toEqual([]);
  }
);
