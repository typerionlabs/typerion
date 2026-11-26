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

test('Tab reveals the nearest edge of code entirely outside its scroll viewport', async () => {
  const screen = await render(
    <div style={{height: 250, overflow: 'auto'}}>
      <Button>Before distant code</Button>
      <div style={{height: '200vh'}} />
      <pre ref={trackCodeFocus} tabIndex={0} style={{height: 1000}}>
        Distant code.
      </pre>
      <div style={{height: 350}} />
      <Button>After distant code</Button>
    </div>
  );
  const scroller = screen.container.firstElementChild!;
  const code = screen.container.querySelector('pre')!;
  code.focus({preventScroll: true});
  expect(scroller.scrollTop).toBe(0);
  await screen.getByRole('button', {name: 'Before distant code'}).click();
  await userEvent.keyboard('{Tab}');
  await expect.element(code).toHaveFocus();
  const viewport = scroller.getBoundingClientRect();
  const codeTop = code.getBoundingClientRect().top;
  expect(codeTop).toBeGreaterThanOrEqual(viewport.top);
  expect(codeTop).toBeLessThan(viewport.bottom);
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'After distant code'})).toHaveFocus();
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
  await expect.element(code).toHaveFocus();
  const codeBottom = code.getBoundingClientRect().bottom;
  expect(codeBottom).toBeGreaterThan(viewport.top);
  expect(codeBottom).toBeLessThanOrEqual(viewport.bottom);
});
