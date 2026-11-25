import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {Button} from '#/Button.tsx';
import {tapFinger} from '#/pointer.fixture.ts';
import {Toggletip} from '#/Toggletip.tsx';

/*
 * Constants.
 */

/** Past the moment React Aria presses a control itself when the pointer lifts with no click. */
const PRESS_FALLBACK_MS = 150;

const TIP = 'You have 100 notebooks, the most an account holds. Delete one to make room.';

/*
 * Tests.
 */

test('a tap opens a toggletip, and the tap outside that closes it does nothing else', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const onPressBehind = vi.fn();
  const screen = await render(
    <>
      <Button onPress={onPressBehind}>Run</Button>
      <Toggletip tip={TIP}>
        <Button aria-disabled>New notebook</Button>
      </Toggletip>
    </>
  );
  await tapFinger(screen.getByRole('button', {name: 'New notebook'}).element());
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toBeVisible();

  await tapFinger(screen.getByRole('button', {name: 'Run'}).element());

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
  await vi.advanceTimersByTimeAsync(PRESS_FALLBACK_MS);
  expect(onPressBehind).not.toHaveBeenCalled();
});
