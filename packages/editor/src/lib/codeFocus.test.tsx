import '#/index.css';
import {Button} from '@typerionlabs/ui';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {trackCodeFocus} from '#/lib/codeFocus.ts';

/*
 * Tests.
 */

test('Tab preserves a nested reader position while arrows still scroll its code', async () => {
  const screen = await render(
    <div style={{height: 250, overflow: 'auto'}}>
      <Button>Before code</Button>
      <pre ref={trackCodeFocus} tabIndex={0} style={{height: 1000}}>
        A long code block.
      </pre>
      <Button>After code</Button>
    </div>
  );
  const scroller = screen.container.firstElementChild!;
  await screen.getByRole('button', {name: 'Before code'}).click();
  const before = scroller.scrollTop;
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.container.querySelector('pre')!).toHaveFocus();
  expect(scroller.scrollTop).toBe(before);
  await userEvent.keyboard('{ArrowDown}');
  await expect.poll(() => scroller.scrollTop).toBeGreaterThan(before);
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'After code'})).toHaveFocus();
  const after = scroller.scrollTop;
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
  await expect.element(screen.container.querySelector('pre')!).toHaveFocus();
  expect(scroller.scrollTop).toBe(after);
});

test('Tab still reveals code that was entirely outside its scroll viewport', async () => {
  const screen = await render(
    <div style={{height: 250, overflow: 'auto'}}>
      <Button>Before distant code</Button>
      <div style={{height: 350}} />
      <pre ref={trackCodeFocus} tabIndex={0}>
        Distant code.
      </pre>
    </div>
  );
  const scroller = screen.container.firstElementChild!;
  await screen.getByRole('button', {name: 'Before distant code'}).click();
  await userEvent.keyboard('{Tab}');
  const code = screen.container.querySelector('pre')!;
  await expect.element(code).toHaveFocus();
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(code.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
});
