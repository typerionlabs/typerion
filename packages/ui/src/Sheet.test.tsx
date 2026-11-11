import '#/index.css';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {closeGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {Sheet} from '#/Sheet.tsx';
import {useIsSidePanelSheet} from '#/SidePanel.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** How far out the sheet still is, as a share of its width, as the finger lands. */
const HALF_IN = 0.5;

const PHONE = {width: 390, height: 844};
const WIDE = {width: 1400, height: 800};

/*
 * Tests.
 */

test('a sheet takes focus as it starts to slide, so Escape closes it before it has arrived', async () => {
  const screen = await render(<DrawerDemo onEntered={undefined} />);

  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
  await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).toHaveFocus();
  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Notebooks'})).toHaveFocus();
});

test('a sheet says once it has slid in, flush with its edge', async () => {
  const onEntered = vi.fn();
  const screen = await render(<DrawerDemo onEntered={onEntered} />);

  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));

  await vi.waitFor(() => expect(onEntered).toHaveBeenCalledOnce());
  const box = screen.getByRole('dialog').element().getBoundingClientRect();
  expect(Math.abs(box.left)).toBeLessThan(1);
});

test('a tap that starts while the sheet slides in reaches the control it ends on', async () => {
  const screen = await render(<DrawerDemo onEntered={undefined} />);
  const opener = screen.getByRole('button', {name: 'Notebooks'});
  await userEvent.click(opener);
  const close = screen.getByRole('button', {name: 'Close notebooks'});
  await vi.waitFor(() => expect(checkIsFlush(screen.getByRole('dialog').element())).toBe(true));
  const rest = close.element().getBoundingClientRect();
  const finger = [{x: rest.left + rest.width / 2, y: rest.top + rest.height / 2}];
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();

  await userEvent.click(opener);
  // The finger lands where the button will rest while the sheet's edge is still short of it, and lifts
  // once the sheet has slid in under it.
  await vi.waitFor(() => expect(checkIsHalfIn(screen.getByRole('dialog').element())).toBe(true), {
    interval: 2
  });
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: finger});
  await vi.waitFor(() => expect(checkIsFlush(screen.getByRole('dialog').element())).toBe(true), {
    interval: 2
  });
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

test.each(['no-preference', 'reduce'] as const)(
  'a close reports removal once per opening with motion preference %s',
  async preference => {
    await cdp().send('Emulation.setEmulatedMedia', {
      features: [{name: 'prefers-reduced-motion', value: preference}]
    });
    onTestFinished(async () => {
      await cdp().send('Emulation.setEmulatedMedia', {features: []});
    });
    let content: Element | undefined;
    const connectedAtExit: (boolean | undefined)[] = [];
    const screen = await render(
      <DrawerDemo
        onEntered={undefined}
        onExited={() => {
          connectedAtExit.push(content?.isConnected);
        }}
      />
    );

    for (const expected of [[false], [false, false]]) {
      await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
      const dialog = screen.getByRole('dialog', {name: 'Your notebooks'});
      await expect.element(dialog).toHaveFocus();
      content = dialog.element();
      await userEvent.keyboard('{Escape}');
      await expect.element(dialog).not.toBeInTheDocument();
      expect(connectedAtExit).toEqual(expected);
    }
  }
);

test('unmounting an open sheet does not report a close', async () => {
  const onExited = vi.fn();
  const screen = await render(<DrawerDemo onEntered={undefined} onExited={onExited} />);
  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
  await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).toHaveFocus();

  await screen.unmount();

  expect(onExited).not.toHaveBeenCalled();
});

test('widening an open responsive sheet does not report a close', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(async () => {
    await page.viewport(previous.width, previous.height);
  });
  await page.viewport(PHONE.width, PHONE.height);
  const onExited = vi.fn();
  const screen = await render(<ResponsiveDrawerDemo onExited={onExited} />);
  await userEvent.click(screen.getByRole('button', {name: 'Notebooks'}));
  await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).toHaveFocus();

  await page.viewport(WIDE.width, WIDE.height);
  await expect.element(screen.getByText('Panel beside the page')).toBeInTheDocument();
  await screen.rerender(<ResponsiveDrawerDemo onExited={onExited} />);

  expect(onExited).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

function checkIsFlush(sheetContent: Element): boolean {
  return Math.abs(sheetContent.getBoundingClientRect().left) < 1;
}

/** Whether the sheet is part way in, its edge still well short of where its far side rests. */
function checkIsHalfIn(sheetContent: Element): boolean {
  const box = sheetContent.getBoundingClientRect();
  return box.left < -HALF_IN * box.width && box.left > -box.width;
}

function DrawerDemo({onEntered, onExited}: {onEntered: (() => void) | undefined; onExited?: () => void}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Notebooks</Button>
      <Sheet
        side="start"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        label={{text: 'Your notebooks'}}
        onEntered={onEntered}
        onExited={onExited}
      >
        {/* At the sheet's far edge, as a drawer's is, so the slide carries it furthest under a finger. */}
        <div className={css({display: 'flex', justifyContent: 'flex-end'})}>
          <IconButton glyph={closeGlyph} label="Close notebooks" slot="close" />
        </div>
      </Sheet>
    </>
  );
}

function ResponsiveDrawerDemo({onExited}: {onExited: () => void}) {
  const isSheet = useIsSidePanelSheet();
  return isSheet ? <DrawerDemo onEntered={undefined} onExited={onExited} /> : <p>Panel beside the page</p>;
}
