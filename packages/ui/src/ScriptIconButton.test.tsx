import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {sidebarShowGlyph} from '#/glyphs.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {ScriptIconButton} from '#/ScriptIconButton.tsx';

/*
 * Tests.
 */

test('a script-owned early press is not replayed into the hydrated handler', async () => {
  const earlyPress = vi.fn();
  const onPress = vi.fn();
  const server = renderOnServer(
    <ScriptIconButton glyph={sidebarShowGlyph} label="Show sidebar" onPress={onPress} />
  );
  const button = page.getByRole('button', {name: 'Show sidebar'}).element();
  button.addEventListener('click', earlyPress);
  onTestFinished(() => button.removeEventListener('click', earlyPress));
  await userEvent.click(page.elementLocator(button));
  expect(earlyPress).toHaveBeenCalledTimes(1);
  await server.hydrate();
  expect(onPress).not.toHaveBeenCalled();
  await userEvent.click(page.elementLocator(button));
  expect(onPress).toHaveBeenCalledTimes(1);
});
