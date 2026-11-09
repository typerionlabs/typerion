import {Vim} from '@replit/codemirror-vim';
import {TextInput} from '@typerionlabs/ui';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {renderColdGrid} from '#/gridVimCold.fixture.tsx';
import type * as Register from '#/vimRegister.ts';

const loading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  const state: {requested: boolean; actual: typeof Register | undefined} = {
    requested: false,
    actual: undefined
  };
  return {gate: createDeferred<void>(), state};
});

vi.mock('#/vimRegister.ts', async original => {
  loading.state.requested = true;
  await loading.gate.promise;
  const actual = await original<typeof Register>();
  loading.state.actual = actual;
  return actual;
});

test('a cold characterwise paste keeps a newer outside typing focus', async () => {
  onTestFinished(() => loading.gate.resolve());
  const source = 'name,count\nleft,1\nright,2';
  const grid = await renderColdGrid('cold-characterwise', source);
  await expect.poll(() => loading.state.requested).toBe(true);
  const CHARACTERWISE = false;
  Vim.getRegisterController().pushText(undefined, 'yank', 'paste-value', CHARACTERWISE);
  await userEvent.click(grid.scope.getByRole('gridcell', {name: 'left', exact: true}));
  await userEvent.keyboard('p');
  expect(grid.observed.changes).toHaveLength(0);
  const outside = await render(<TextInput aria-label="Continue typing" />);
  const input = outside.getByRole('textbox', {name: 'Continue typing'});
  await userEvent.click(input);
  await userEvent.keyboard('before');
  await expect.element(input).toHaveValue('before');
  loading.gate.resolve();
  await expect
    .poll(() => grid.scope.getByLabelText('Stored CSV for cold-characterwise').element().textContent)
    .toBe('name,count\npaste-value,1\nright,2');
  expect(loading.state.actual?.readVimRegister()).toEqual({text: 'paste-value', isLinewise: false});
  await expect.element(input).toHaveFocus();
  await userEvent.keyboard('after');
  await expect.element(input).toHaveValue('beforeafter');
});
