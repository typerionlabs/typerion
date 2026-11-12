import '#/index.css';
import axe from 'axe-core';
import {afterEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {Notice} from '#/Notice.tsx';

/*
 * Constants.
 */

const TEXT = 'This notebook was changed somewhere else since you opened it.';

const WIDE_SCREEN = {width: 1280, height: 720};

const PHONE_SCREEN = {width: 320, height: 640};

/*
 * Tests.
 */

afterEach(async () => {
  await page.viewport(WIDE_SCREEN.width, WIDE_SCREEN.height);
});

test('a notice speaks as the role its caller gives it, and has no actions element without actions', async () => {
  const screen = await render(
    <>
      <Notice role="status">
        <p>The edits made here are kept in this copy.</p>
      </Notice>
      <Notice role="alert" actions={<Button onPress={() => undefined}>Try again</Button>}>
        <p>{TEXT}</p>
      </Notice>
    </>
  );
  const status = screen.getByRole('status');
  await expect.element(status).toHaveTextContent('The edits made here are kept in this copy.');
  expect(status.element().childElementCount).toBe(1);
  const alert = screen.getByRole('alert');
  await expect.element(alert.getByRole('button', {name: 'Try again'})).toBeVisible();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test.each([
  {screenName: 'wide', size: WIDE_SCREEN, placement: 'beside'},
  {screenName: 'phone', size: PHONE_SCREEN, placement: 'under'}
] as const)('on a $screenName screen the actions sit $placement the text', async ({size, placement}) => {
  await page.viewport(size.width, size.height);
  const screen = await render(
    <Notice
      role="alert"
      actions={
        <>
          <Button variant="primary" onPress={() => undefined}>
            Keep mine
          </Button>
          <Button onPress={() => undefined}>Take theirs</Button>
        </>
      }
    >
      <p>{TEXT}</p>
    </Notice>
  );
  const text = screen.getByText(TEXT).element().getBoundingClientRect();
  const action = screen.getByRole('button', {name: 'Keep mine'}).element().getBoundingClientRect();
  if (placement === 'beside') {
    const middle = action.top + action.height / 2;
    expect(action.left).toBeGreaterThan(text.right);
    expect(middle).toBeGreaterThan(text.top);
    expect(middle).toBeLessThan(text.bottom);
    return;
  }
  expect(action.top).toBeGreaterThanOrEqual(text.bottom);
});
