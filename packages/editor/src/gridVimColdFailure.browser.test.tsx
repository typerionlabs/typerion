import {expect, onTestFinished, test, vi} from 'vitest';
import {userEvent} from 'vitest/browser';

import {renderColdGrid} from '#/gridVimCold.fixture.tsx';

// This test must reject the loading boundary before a register module exists, not fake a register.
const loading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  return {gate: createDeferred<void>(), state: {requested: false}};
});

vi.mock('#/vimRegister.ts', async () => {
  loading.state.requested = true;
  await loading.gate.promise;
  throw new Error('The shared Vim register module could not load.');
});

test('a failed shared-register load refuses a waiting deletion without losing source', async () => {
  onTestFinished(() => loading.gate.resolve());
  const source = 'name,count\nkeep-on-load-failure,17\nsecond,23';
  const grid = await renderColdGrid('failed-register', source);
  await expect.poll(() => loading.state.requested).toBe(true);
  await userEvent.click(grid.scope.getByRole('gridcell', {name: 'keep-on-load-failure', exact: true}));
  await userEvent.keyboard('dd');
  expect(grid.observed.changes).toHaveLength(0);
  loading.gate.resolve();
  await expect.element(grid.scope.getByRole('alert')).toBeVisible();
  await expect
    .poll(() => grid.scope.getByLabelText('Stored CSV for failed-register').element().textContent)
    .toBe(source);
  expect(grid.observed.changes).toHaveLength(0);
  await grid.screen.unmount();
  expect(grid.observed.view).toBeUndefined();
});
