import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {Dialog} from '#/Dialog.tsx';
import {computePointAlong, pressMouse, releaseMouse} from '#/pointer.fixture.ts';
import {useDialogPresence} from '#/useDialogPresence.ts';

/*
 * Tests.
 */

test.each(['Escape', 'close button'] as const)(
  'a dialog fades and scales on entry and %s exit without holding the next click',
  async closeWith => {
    const screen = await render(<MotionDemo />);
    const opener = screen.getByRole('button', {name: 'Settings'}).element();
    const next = screen.getByRole('button', {name: 'Next action'}).element();
    await clickMouse(opener);
    const dialog = screen.getByRole('dialog', {name: 'Settings'});
    await expect.element(dialog).toBeInTheDocument();
    const modal = dialog.element().parentElement!;
    const backdrop = modal.parentElement!;
    expect(getComputedStyle(modal).transitionDuration).toBe('0.2s, 0.2s');
    expect(getComputedStyle(modal).transitionTimingFunction).toBe(
      'cubic-bezier(0.1, 1.18, 0, 1), cubic-bezier(0.165, 0.84, 0.44, 1)'
    );
    expect(getComputedStyle(backdrop).transitionDuration).toBe('0.2s');
    expect(getComputedStyle(backdrop).transitionTimingFunction).toBe('cubic-bezier(0.165, 0.84, 0.44, 1)');
    await expect.element(screen.getByRole('button', {name: 'Close dialog'})).toHaveFocus();
    await finishMotion(backdrop);
    if (closeWith === 'Escape') {
      await userEvent.keyboard('{Escape}');
    } else {
      await clickMouse(screen.getByRole('button', {name: 'Close dialog'}).element());
    }
    expect(backdrop).toHaveAttribute('data-exiting');
    const animations = backdrop.getAnimations({subtree: true});
    for (const animation of animations) {
      animation.pause();
    }
    expect(animations.some(animation => animation.effect?.getTiming().duration === 200)).toBe(true);
    expect(getComputedStyle(modal).transitionDuration).toBe('0.2s, 0.2s');
    expect(getComputedStyle(modal).transitionTimingFunction).toBe('cubic-bezier(0.165, 0.84, 0.44, 1)');
    expect(getComputedStyle(backdrop).pointerEvents).toBe('none');
    expect(modal).toHaveAttribute('inert');
    const point = computePointAlong(next, 0.5);
    expect(document.elementFromPoint(point.x, point.y)?.closest('button')).toBe(next);
    await clickMouse(next);
    await expect.element(screen.getByText('Next action taken')).toBeInTheDocument();
    for (const animation of animations) {
      animation.finish();
    }
    await expect.element(dialog).not.toBeInTheDocument();
    // A click during exit owns focus. Without that click, the original trigger regains it.
    await expect.element(next).toHaveFocus();
    await clickMouse(opener);
    await expect.element(dialog).toBeInTheDocument();
    await finishMotion(dialog.element().parentElement!.parentElement!);
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
  }
);

test('the same opener can reopen a conditional dialog during its exit', async () => {
  const screen = await render(<ConditionalDemo />);
  const opener = screen.getByRole('button', {name: 'Details'}).element();
  await clickMouse(opener);
  await expect.element(screen.getByRole('dialog')).toBeInTheDocument();
  const overlay = document.querySelector('.ty-dialog__overlay')!;
  await finishMotion(overlay);
  await userEvent.keyboard('{Escape}');
  for (const animation of overlay.getAnimations({subtree: true})) {
    animation.pause();
  }
  await clickMouse(opener);
  expect(document.querySelector('.ty-dialog__overlay')).not.toHaveAttribute('data-exiting');
  await expect.element(screen.getByRole('button', {name: 'Close dialog'})).toHaveFocus();
});

test('a conditional dialog waits for its surfaces, not an ongoing animation in its content', async () => {
  const onClose = vi.fn();
  const screen = await render(<ConditionalDemo onExited={onClose} />);
  await clickMouse(screen.getByRole('button', {name: 'Details'}).element());
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeInTheDocument();
  await finishMotion(dialog.element().parentElement!.parentElement!);
  const contentAnimation = screen
    .getByText('Notebook details.')
    .element()
    .animate([{opacity: 0.5}, {opacity: 1}], {duration: 1000, iterations: Infinity});
  onTestFinished(() => contentAnimation.cancel());
  await userEvent.keyboard('{Escape}');
  const backdrop = document.querySelector('.ty-dialog__overlay')!;
  const modal = dialog.element().parentElement!;
  const animations = [...backdrop.getAnimations(), ...modal.getAnimations()];
  for (const animation of animations) {
    animation.pause();
  }
  expect(onClose).not.toHaveBeenCalled();
  expect(backdrop).toHaveAttribute('data-exiting');
  for (const animation of animations) {
    animation.finish();
  }
  await expect.poll(() => onClose.mock.calls.length).toBe(1);
  await expect.element(dialog).not.toBeInTheDocument();
});

test('reduced motion removes dialog and backdrop transitions and keeps scale at one', async () => {
  await cdp().send('Emulation.setEmulatedMedia', {
    features: [{name: 'prefers-reduced-motion', value: 'reduce'}]
  });
  onTestFinished(async () => {
    await cdp().send('Emulation.setEmulatedMedia', {features: []});
  });
  const screen = await render(<MotionDemo />);
  await clickMouse(screen.getByRole('button', {name: 'Settings'}).element());
  const dialog = screen.getByRole('dialog');
  await expect.element(dialog).toBeInTheDocument();
  const modal = dialog.element().parentElement!;
  const backdrop = modal.parentElement!;
  expect(getComputedStyle(modal).transitionProperty).toBe('none');
  expect(getComputedStyle(backdrop).transitionProperty).toBe('none');
  expect(getComputedStyle(modal).transform).toBe('matrix(1, 0, 0, 1, 0, 0)');
  await userEvent.keyboard('{Escape}');
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Settings'})).toHaveFocus();
});

/*
 * Helpers.
 */

function MotionDemo() {
  const [isOpen, setIsOpen] = useState(false);
  const [hasActed, setHasActed] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Settings</Button>
      <Button onPress={() => setHasActed(true)}>Next action</Button>
      {hasActed && <p>Next action taken</p>}
      <Dialog title="Settings" isOpen={isOpen} onOpenChange={setIsOpen}>
        Notebook settings.
      </Dialog>
    </>
  );
}

function ConditionalDemo({onExited}: {onExited?: () => void}) {
  const [isOpen, setIsOpen] = useState(false);
  const presence = useDialogPresence(isOpen ? 'details' : undefined);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Details</Button>
      {presence.request !== undefined && (
        <Dialog
          key={presence.key}
          title="Details"
          isOpen={presence.isOpen}
          onOpenChange={setIsOpen}
          onExited={() => {
            presence.onExited();
            onExited?.();
          }}
        >
          <span>Notebook details.</span>
        </Dialog>
      )}
    </>
  );
}

/** @sideEffect Dispatches a native click without waiting for the surface to stop moving. */
async function clickMouse(element: Element): Promise<void> {
  const point = computePointAlong(element, 0.5);
  await pressMouse(point);
  await releaseMouse(point);
}

/** @sideEffect Waits for the surface's current transitions to finish. */
async function finishMotion(element: Element): Promise<void> {
  await new Promise(requestAnimationFrame);
  await Promise.all(element.getAnimations({subtree: true}).map(animation => animation.finished));
}
