import '#/index.css';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {SymbolHoverActions} from '#/SymbolHoverActions.tsx';

test('symbol commands name their bindings without speaking duplicate hints', async () => {
  const screen = await render(
    <SymbolHoverActions onDefinition={vi.fn()} onReferences={vi.fn()} onRename={vi.fn()} />
  );

  for (const [label, shortcut] of [
    ['Go to definition', 'F12'],
    ['Find references', 'Shift+F12'],
    ['Rename…', 'F2']
  ]) {
    await expect
      .element(screen.getByRole('button', {name: label, exact: true}))
      .toHaveAttribute('aria-keyshortcuts', shortcut);
  }
});
