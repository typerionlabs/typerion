import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {AlertNotice} from '#/AlertNotice.tsx';
import {Button} from '#/Button.tsx';

/*
 * Tests.
 */

test('announces an urgent message with its available action', async () => {
  const screen = await render(
    <AlertNotice actions={<Button onPress={() => undefined}>Try again</Button>}>
      <p>Your edits stay on this page.</p>
    </AlertNotice>
  );
  const alert = screen.getByRole('alert');
  await expect.element(alert.getByText('Your edits stay on this page.')).toBeVisible();
  await expect.element(alert.getByRole('button', {name: 'Try again'})).toBeVisible();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
