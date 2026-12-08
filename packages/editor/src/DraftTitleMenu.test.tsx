import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {DraftTitleMenu} from '#/DraftTitleMenu.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';

/*
 * Constants.
 */

/** Narrower than the long title below, as a phone's page bar is. */
const NARROW_WIDTH = 160;
/** Far wider than the fitting title, as a desktop's page bar is. */
const WIDE_WIDTH = 800;

const FITTING_TITLE = 'A remembered notebook';

const LONG_TITLE = 'The orbits of every planet and its moons, measured over a year';

/*
 * Tests.
 */

test('an untitled draft has a named title menu and returns focus after cancelling deletion', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <DraftTitleMenu id={SAMPLE_ID} title="" store={host.store} download={undefined} access={undefined} />
    </AppProvider>
  );
  const trigger = page.getByRole('button');
  await expect.element(trigger).toHaveAccessibleName('Untitled');
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole('menuitem', {name: 'Delete…'}));
  await expect.element(page.getByRole('alertdialog', {name: 'Delete this notebook?'})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  expect(await host.store.open(SAMPLE_ID)).toBeDefined();
});

test('a fitting title starts at the button padding instead of centering in a wide bar', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(<TitleInBar host={host} title={FITTING_TITLE} width={WIDE_WIDTH} />);
  const trigger = screen.getByRole('button', {name: FITTING_TITLE}).element();
  const text = trigger.querySelector('span')!;
  const glyph = trigger.querySelector('svg')!;
  const style = getComputedStyle(trigger);
  const textStart =
    trigger.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);

  expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
  expect(text.getBoundingClientRect().left).toBeCloseTo(textStart, 0);
  expect(glyph.getBoundingClientRect().left - text.getBoundingClientRect().right).toBeCloseTo(
    parseFloat(style.columnGap),
    0
  );
});

test('a long title stays on one line in a narrow bar and ends in an ellipsis', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(<TitleInBar host={host} title="Orbits" width={NARROW_WIDTH} />);
  const oneLineHeight = screen.getByRole('button', {name: 'Orbits'}).element().getBoundingClientRect().height;

  await screen.rerender(<TitleInBar host={host} title={LONG_TITLE} width={NARROW_WIDTH} />);

  const trigger = screen.getByRole('button', {name: LONG_TITLE}).element();
  const text = trigger.querySelector('span');
  expect(trigger.getBoundingClientRect().width).toBeLessThanOrEqual(NARROW_WIDTH);
  expect(trigger.getBoundingClientRect().height).toBe(oneLineHeight);
  expect(text === null ? undefined : getComputedStyle(text).textOverflow).toBe('ellipsis');
  expect(text === null ? 0 : text.scrollWidth).toBeGreaterThan(text?.clientWidth ?? 0);
});

/*
 * Helpers.
 */

/** A draft's title menu in a bar with a fixed amount of room. */
function TitleInBar({
  host,
  title,
  width
}: {
  host: ReturnType<typeof createMemoryHost>;
  title: string;
  width: number;
}) {
  return (
    <AppProvider host={host} queryClient={new QueryClient()}>
      <div style={{display: 'flex', width: `${width}px`}}>
        <DraftTitleMenu
          id={SAMPLE_ID}
          title={title}
          store={host.store}
          download={undefined}
          access={undefined}
        />
      </div>
    </AppProvider>
  );
}
