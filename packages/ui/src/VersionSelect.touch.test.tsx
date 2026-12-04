import '#/index.css';
import {clearAnnouncer} from '@react-aria/live-announcer';
import axe from 'axe-core';
import {afterEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {readTouchReach, tapFinger} from '#/pointer.fixture.ts';
import {VersionFixture} from '#/VersionSelect.fixture.tsx';

const TOUCH_TARGET_PX = 44;
const PHONE_HEIGHT_PX = 640;

afterEach(() => clearAnnouncer('assertive'));

test.each([360, 390])(
  'at %s px a tap opens a comfortable scrollable menu with its pin visible and returns focus on dismissal',
  async width => {
    const {innerWidth, innerHeight} = window;
    await page.viewport(width, PHONE_HEIGHT_PX);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const props = {versions: undefined, error: undefined, onIntent: vi.fn(), onChange: vi.fn()};
    const screen = await render(
      <div style={{position: 'fixed', bottom: 0, right: 0}}>
        <VersionFixture {...props} />
      </div>
    );
    const trigger = screen.getByRole('button', {name: 'Versions of three, 1.0.0'});
    expect(readTouchReach(trigger.element()).height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    await tapFinger(trigger.element());
    const pinned = page.getByRole('menuitem', {name: '1.0.0, pinned'});
    await expect.element(pinned).toHaveFocus();
    const menu = page.getByRole('menu');
    const box = menu.element().parentElement!.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
    expect(box.bottom).toBeLessThanOrEqual(trigger.element().getBoundingClientRect().top);
    expect(pinned.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    await screen.rerender(
      <div style={{position: 'fixed', bottom: 0, right: 0}}>
        <VersionFixture {...props} versions={Array.from({length: 500}, (_, index) => `${500 - index}.0.0`)} />
      </div>
    );
    expect(menu.element().scrollTop).toBe(0);
    expect(getComputedStyle(menu.element()).overscrollBehaviorY).toBe('contain');
    expect((await axe.run(document.body)).violations).toEqual([]);
    await userEvent.keyboard('{Escape}');
    await expect.element(trigger).toHaveFocus();
    await tapFinger(trigger.element());
    await tapFinger(page.getByRole('menuitem', {name: '500.0.0', exact: true}).element());
    expect(props.onChange).toHaveBeenCalledExactlyOnceWith('500.0.0');
    await expect.element(trigger).toHaveFocus();
    const beforePending = trigger.element().getBoundingClientRect().toJSON();
    await screen.rerender(
      <div style={{position: 'fixed', bottom: 0, right: 0}}>
        <VersionFixture {...props} isPending versions={['500.0.0', '1.0.0']} />
      </div>
    );
    await expect.element(trigger).toHaveAttribute('aria-busy', 'true');
    expect(trigger.element().getBoundingClientRect().toJSON()).toEqual(beforePending);
    await tapFinger(trigger.element());
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
    expect(props.onChange).toHaveBeenCalledTimes(1);
    expect((await axe.run(document.body)).violations).toEqual([]);
    await screen.rerender(
      <div style={{position: 'fixed', bottom: 0, right: 0}}>
        <VersionFixture {...props} versions={['500.0.0', '1.0.0']} />
      </div>
    );
    await expect.element(trigger).not.toHaveAttribute('aria-busy', 'true');
  }
);
