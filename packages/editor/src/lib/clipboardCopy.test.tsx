import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {useClipboardCopy} from '#/lib/clipboardCopy.ts';

/*
 * Constants.
 */

const TEXT = 'Copy me.';

/** How long a copy says it's done, `COPIED_MS`. */
const COPIED_MS = 2000;

/*
 * Tests.
 */

test('a copy writes the text and says so for a moment', async () => {
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  onTestFinished(() => writeText.mockRestore());
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const screen = await render(<CopyHarness />);

  await userEvent.click(screen.getByRole('button', {name: 'Copy'}));

  expect(writeText).toHaveBeenCalledExactlyOnceWith(TEXT);
  await expect.element(screen.getByRole('status')).toHaveTextContent('Copied');
  await vi.advanceTimersByTimeAsync(COPIED_MS);
  await expect.element(screen.getByRole('status')).toBeEmptyDOMElement();
});

test('a refused clipboard leaves the control as it was', async () => {
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Denied.'));
  onTestFinished(() => writeText.mockRestore());
  const screen = await render(<CopyHarness />);

  await userEvent.click(screen.getByRole('button', {name: 'Copy'}));

  await expect.poll(() => writeText.mock.settledResults.length).toBe(1);
  await expect.element(screen.getByRole('status')).toBeEmptyDOMElement();
});

/*
 * Helpers.
 */

function CopyHarness() {
  const {isCopied, copy} = useClipboardCopy(TEXT);
  return (
    <>
      <button type="button" onClick={copy}>
        Copy
      </button>
      <span role="status">{isCopied ? 'Copied' : ''}</span>
    </>
  );
}
