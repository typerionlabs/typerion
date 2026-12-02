import axe from 'axe-core';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {closeGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {readKeyboardPlatform} from '#/keyboardPlatform.ts';
import {SidePanel} from '#/SidePanel.tsx';
import {Tooltip} from '#/Tooltip.tsx';
import {TOOLTIP_DELAY_MS} from '#/tooltipLoad.ts';

/*
 * Constants.
 */

/** A 320 px phone, the narrowest window the page is laid out for. */
const PHONE_WIDTH_PX = 320;

const PHONE_HEIGHT_PX = 720;

const DESKTOP = {width: 1280, height: 800};

/** `Mod+W` as this computer writes it. */
const CLOSE_SHORTCUT_TEXT = readKeyboardPlatform() === 'mac' ? '⌘W' : 'Ctrl+W';

/*
 * Tests.
 */

test("an icon button's tooltip shows its shortcut, and the button names that key without describing itself", async () => {
  const screen = await render(<IconButton glyph={closeGlyph} label="Close" shortcut="Mod+W" />);
  const button = screen.getByRole('button', {name: 'Close'});

  await userEvent.keyboard('{Tab}');

  await expect
    .element(screen.getByRole('tooltip', {includeHidden: true}))
    .toHaveTextContent(`Close${CLOSE_SHORTCUT_TEXT}`);
  await expect
    .element(button)
    .toHaveAttribute('aria-keyshortcuts', readKeyboardPlatform() === 'mac' ? 'Meta+W' : 'Control+W');
  await expect.element(button).not.toHaveAttribute('aria-describedby');
});

test('a held-back tooltip stays closed on focus, and opens once it is let through', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const screen = await render(<HeldTooltip isDisabled />);
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'Run cell a'})).toHaveFocus();
  await vi.advanceTimersByTimeAsync(TOOLTIP_DELAY_MS * 2);
  expect(screen.getByRole('tooltip', {includeHidden: true}).query()).toBeNull();
  vi.useRealTimers();

  await screen.rerender(<HeldTooltip isDisabled={false} />);
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}{Tab}');

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toHaveTextContent('Run cell a');
});

test('a name too long for a phone wraps inside its window, even with no break of its own', async () => {
  const {innerWidth, innerHeight} = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(PHONE_WIDTH_PX, PHONE_HEIGHT_PX);
  const label = `Run cell ${'planets-and-their-moons-measured-over-a-year'.replaceAll('-', '')}`;
  const screen = await render(<IconButton glyph={closeGlyph} label={label} />);

  await userEvent.keyboard('{Tab}');

  const tip = screen.getByRole('tooltip', {includeHidden: true});
  await expect.element(tip).toBeInTheDocument();
  const box = tip.element().getBoundingClientRect();
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(PHONE_WIDTH_PX);
});

test('authored line breaks keep tooltip phrases on separate lines', async () => {
  const label = 'Capture time\nRetention state';
  const screen = await render(
    <Tooltip label={label}>
      <Button>Version</Button>
    </Tooltip>
  );
  await userEvent.keyboard('{Tab}');
  const tooltip = screen.getByRole('tooltip', {includeHidden: true});
  await expect.element(tooltip).toBeInTheDocument();
  const text = tooltip.element().firstChild!;
  const first = document.createRange();
  first.setStart(text, 0);
  first.setEnd(text, label.indexOf('\n'));
  const second = document.createRange();
  second.setStart(text, label.indexOf('\n') + 1);
  second.setEnd(text, label.length);
  expect(second.getBoundingClientRect().top).toBeGreaterThan(first.getBoundingClientRect().top);
});

test('a visible name tooltip keeps the named control and the whole page accessible', async () => {
  const screen = await render(
    <main>
      <IconButton glyph={closeGlyph} label="Close" />
    </main>
  );
  const button = screen.getByRole('button', {name: 'Close'});
  expect((await axe.run(document.body)).violations).toEqual([]);
  await userEvent.keyboard('{Tab}');
  await expect.element(button).toHaveFocus();
  await expect.element(screen.getByText('Close', {exact: true})).toBeVisible();
  await expect.element(screen.getByText('Close', {exact: true})).toHaveAttribute('aria-hidden', 'true');
  await expect.element(button).toBeVisible();
  expect((await axe.run(document.body)).violations).toEqual([]);
});

test('one Escape dismisses both the focused Close tooltip and its enclosing panel', async () => {
  const {innerWidth, innerHeight} = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(DESKTOP.width, DESKTOP.height);
  const screen = await render(<PanelWithTooltip />);
  await userEvent.keyboard('{Tab}{Enter}{Tab}');
  await expect.element(screen.getByRole('button', {name: 'Close panel'})).toHaveFocus();
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('region', {name: 'Tools'})).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Tools'})).toHaveFocus();
});

/*
 * Helpers.
 */

function HeldTooltip({isDisabled}: {isDisabled: boolean}) {
  return (
    <>
      <Tooltip label="Run cell a" isDisabled={isDisabled}>
        <Button aria-label="Run cell a">Run</Button>
      </Tooltip>
      <button type="button">After</button>
    </>
  );
}

function PanelWithTooltip() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Tools</Button>
      <SidePanel title="Tools" isOpen={isOpen} onClose={() => setIsOpen(false)}>
        <p>Notebook tools.</p>
      </SidePanel>
    </>
  );
}
