import '#/index.css';
import {useState} from 'react';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {Dialog} from '#/Dialog.tsx';
import {tapFinger} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

const PHONE = {width: 414, height: 896};

/** WCAG 2.5.5's target size, which a coarse pointer's close button meets. */
const FINGER_TARGET = 44;

/*
 * Tests.
 */

test('a tap opens a named dialog without a keyboard ring or close tooltip', async () => {
  const {innerWidth, innerHeight} = window;
  await page.viewport(PHONE.width, PHONE.height);
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  const screen = await render(<DetailsDemo />);
  await tapFinger(screen.getByRole('button', {name: 'Details'}).element());
  await expect.element(screen.getByRole('dialog', {name: 'Details'})).toBeVisible();
  const close = screen.getByRole('button', {name: 'Close dialog'});
  await expect.element(close).toHaveFocus();
  expect(getComputedStyle(close.element()).outlineStyle).toBe('none');
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
  // Native touch hit testing needs a painted overlay, not just its focused DOM.
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  await tapFinger(close.element());
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

test('a finger-sized close button keeps equal insets and stays centered on its title', async () => {
  const {innerWidth, innerHeight} = window;
  await page.viewport(PHONE.width, PHONE.height);
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  const screen = await render(
    <Dialog title="Details" isOpen onOpenChange={() => undefined}>
      Notebook details.
    </Dialog>
  );
  const dialog = screen.getByRole('dialog').element();
  await new Promise(requestAnimationFrame);
  await Promise.all(dialog.parentElement!.getAnimations().map(animation => animation.finished));

  const frame = dialog.parentElement!.getBoundingClientRect();
  const close = screen.getByRole('button', {name: 'Close dialog'}).element().getBoundingClientRect();
  const title = screen.getByRole('heading', {name: 'Details'}).element().getBoundingClientRect();
  expect(close.height).toBeGreaterThanOrEqual(FINGER_TARGET);
  expect(close.top - frame.top).toBe(frame.right - close.right);
  expect(Math.abs(title.top + title.height / 2 - (close.top + close.height / 2))).toBeLessThanOrEqual(1);
});

/*
 * Helpers.
 */

function DetailsDemo() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Details</Button>
      <Dialog title="Details" isOpen={isOpen} onOpenChange={setIsOpen}>
        Notebook details.
      </Dialog>
    </>
  );
}
