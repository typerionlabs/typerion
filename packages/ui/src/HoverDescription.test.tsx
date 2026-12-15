import '#/index.css';
import {flushSync} from 'react-dom';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {HoverDescription} from '#/HoverDescription.tsx';
import {hoverMouse, moveMouse} from '#/pointer.fixture.ts';
import {TOOLTIP_DELAY_MS} from '#/tooltipLoad.ts';

/*
 * Constants.
 */

const PATH = '~/notes/notebooks';

/*
 * Tests.
 */

test('the text is described by its description without taking a tab stop', async () => {
  const screen = await render(
    <>
      <button type="button">Before</button>
      <HoverDescription description={PATH}>
        {describedBy => <h2 aria-describedby={describedBy}>notebooks</h2>}
      </HoverDescription>
      <button type="button">After</button>
    </>
  );
  await expect.element(screen.getByRole('heading', {name: 'notebooks'})).toHaveAccessibleDescription(PATH);
  screen.getByRole('button', {name: 'Before'}).element().focus();
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'After'})).toHaveFocus();
});

test('a resting mouse shows the description after the delay, leaving hides it, and Escape dismisses it', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const screen = await render(
    <HoverDescription description={PATH}>
      {describedBy => <h2 aria-describedby={describedBy}>notebooks</h2>}
    </HoverDescription>
  );
  const tooltip = screen.getByRole('tooltip', {includeHidden: true});
  await hoverMouse(screen.getByRole('heading', {name: 'notebooks'}).element());
  flushSync(() => vi.advanceTimersByTime(TOOLTIP_DELAY_MS - 1));
  expect(tooltip.query()).toBeNull();
  flushSync(() => vi.advanceTimersByTime(1));
  await expect.element(tooltip).toHaveTextContent(PATH);
  await userEvent.keyboard('{Escape}');
  await expect.element(tooltip).not.toBeInTheDocument();
  await moveMouse({x: 0, y: 700});
  await hoverMouse(screen.getByRole('heading', {name: 'notebooks'}).element());
  flushSync(() => vi.advanceTimersByTime(TOOLTIP_DELAY_MS));
  await expect.element(tooltip).toHaveTextContent(PATH);
  await moveMouse({x: 0, y: 700});
  await expect.element(tooltip).not.toBeInTheDocument();
});
