import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {HoverDescription} from '#/HoverDescription.tsx';
import {tapFinger} from '#/pointer.fixture.ts';
import {TOOLTIP_DELAY_MS} from '#/tooltipLoad.ts';

/*
 * Tests.
 */

test('a tap on the text opens no tooltip', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const screen = await render(
    <HoverDescription description="~/notes/notebooks">
      {describedBy => <h2 aria-describedby={describedBy}>notebooks</h2>}
    </HoverDescription>
  );
  await tapFinger(screen.getByRole('heading', {name: 'notebooks'}).element());
  await vi.advanceTimersByTimeAsync(TOOLTIP_DELAY_MS * 2);
  expect(screen.getByRole('tooltip', {includeHidden: true}).query()).toBeNull();
});
