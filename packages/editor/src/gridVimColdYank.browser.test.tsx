import {parsePastedText} from '@typerionlabs/format/data';
import {TextInput} from '@typerionlabs/ui';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {renderColdGrid} from '#/gridVimCold.fixture.tsx';
import type * as Register from '#/vimRegister.ts';

// Vitest creates the load barrier before static imports, so its deferred helper loads inside that boundary.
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

test('cold yy retains captured bytes across movement and completes before its queued paste exactly once', async () => {
  onTestFinished(() => loading.gate.resolve());
  const source = 'name,count\ncopy-before-ready,73\nkeep-yank,9';
  const grid = await renderColdGrid('cold-yank', source);
  await expect.poll(() => loading.state.requested).toBe(true);
  await userEvent.click(grid.scope.getByRole('gridcell', {name: 'copy-before-ready', exact: true}));
  await userEvent.keyboard('yyjp');
  expect(grid.observed.changes).toHaveLength(0);
  await expect
    .poll(() => grid.scope.getByLabelText('Stored CSV for cold-yank').element().textContent)
    .toBe(source);
  const outside = await render(<TextInput aria-label="Continue typing" />);
  const input = outside.getByRole('textbox', {name: 'Continue typing'});
  await userEvent.click(input);
  await userEvent.keyboard('before');
  await expect.element(input).toHaveValue('before');
  loading.gate.resolve();
  const pasted = 'name,count\ncopy-before-ready,73\nkeep-yank,9\ncopy-before-ready,73';
  await expect
    .poll(() => grid.scope.getByLabelText('Stored CSV for cold-yank').element().textContent)
    .toBe(pasted);
  expect(grid.observed.changes).toHaveLength(1);
  const register = loading.state.actual?.readVimRegister();
  expect(register?.isLinewise).toBe(true);
  expect(parsePastedText(register?.text ?? '')).toEqual([['copy-before-ready', '73']]);
  await expect.element(input).toHaveFocus();
  await userEvent.keyboard('after');
  await expect.element(input).toHaveValue('beforeafter');
  await userEvent.click(grid.scope.getByRole('gridcell', {name: 'keep-yank', exact: true}));
  await userEvent.keyboard('u');
  await expect
    .poll(() => grid.scope.getByLabelText('Stored CSV for cold-yank').element().textContent)
    .toBe(source);
});
