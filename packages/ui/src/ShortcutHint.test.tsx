import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {ShortcutHint} from '#/ShortcutHint.tsx';

test('a visible key hint does not become part of its action name', async () => {
  const screen = await render(
    <button type="button" aria-keyshortcuts="F12">
      Go to definition
      <ShortcutHint shortcut="F12" />
    </button>
  );

  await expect.element(screen.getByText('F12', {exact: true})).toBeVisible();
  await expect
    .element(screen.getByRole('button', {name: 'Go to definition', exact: true}))
    .toHaveAttribute('aria-keyshortcuts', 'F12');
});
