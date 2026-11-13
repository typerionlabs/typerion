import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {Button, readThemeChoice, restoreThemeChoice} from '@typerionlabs/ui';
import {StrictMode} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider, useApp} from '#/AppProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';

/*
 * Constants.
 */

const STORAGE_KEY = 'typerion:key-bindings';
const PHONE = {width: 320, height: 900};

/*
 * Tests.
 */

test('a replaced page keeps restored choices when persistent writes fail', async () => {
  const viewport = {width: window.innerWidth, height: window.innerHeight};
  await page.viewport(PHONE.width, PHONE.height);
  onTestFinished(() => page.viewport(viewport.width, viewport.height));
  const previousKey = localStorage.getItem(STORAGE_KEY);
  const previousTheme = readThemeChoice();
  localStorage.removeItem(STORAGE_KEY);
  const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage is full', 'QuotaExceededError');
  });
  onTestFinished(() => {
    writes.mockRestore();
    if (previousKey === null) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, previousKey);
    }
    restoreThemeChoice(previousTheme);
  });
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const query = new QueryClient();
  const changes = vi.fn();
  const tree = (generation: string) => (
    <StrictMode>
      <AppProvider key={generation} host={host} queryClient={query} onPreferenceChange={changes}>
        <ChoiceControls />
      </AppProvider>
    </StrictMode>
  );
  const screen = await render(tree('initial'));
  await userEvent.click(screen.getByRole('button', {name: 'Apply choices', exact: true}));
  await screen.rerender(tree('replacement'));
  await userEvent.click(screen.getByRole('button', {name: 'Show settings', exact: true}));

  await expect.element(screen.getByRole('switch', {name: 'Vim key bindings', exact: true})).toBeChecked();
  expect(readThemeChoice()).toBe('dark');
  expect(changes).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

function ChoiceControls() {
  const {restorePreferences, openSettings} = useApp();
  return (
    <>
      <Button onPress={() => restorePreferences({theme: 'dark', keyBindings: 'vim'})}>Apply choices</Button>
      <Button onPress={openSettings}>Show settings</Button>
    </>
  );
}
