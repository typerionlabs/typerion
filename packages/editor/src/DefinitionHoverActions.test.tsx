import '#/index.css';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {DefinitionHoverActions} from '#/DefinitionHoverActions.tsx';

test('definition navigation names its binding without speaking the duplicate hint', async () => {
  const screen = await render(<DefinitionHoverActions onDefinition={vi.fn()} />);

  await expect
    .element(screen.getByRole('button', {name: 'Go to definition', exact: true}))
    .toHaveAttribute('aria-keyshortcuts', 'F12');
  await expect.element(screen.getByText('F12', {exact: true})).toBeVisible();
});
