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

test('cold dd writes the real register before deleting once and refuses stale or retired owners', async () => {
  onTestFinished(() => loading.gate.resolve());
  const source = 'name,count\ndelete-before-ready,61\nkeep-delete,2';
  const changes: {source: string; register: Register.VimRegisterText | undefined}[] = [];
  const active = await renderColdGrid('active-delete', source, next => {
    changes.push({source: next, register: loading.state.actual?.readVimRegister()});
  });
  const sourceChanged = await renderColdGrid('source-changed', 'name,count\nsource-first,3\nsource-second,4');
  const selectionChanged = await renderColdGrid(
    'selection-changed',
    'name,count\nselection-first,5\nselection-second,6'
  );
  const retired = await renderColdGrid('retired-delete', 'name,count\nretired-first,7\nretired-second,8');
  await expect.poll(() => loading.state.requested).toBe(true);

  await userEvent.click(sourceChanged.scope.getByRole('gridcell', {name: 'source-first', exact: true}));
  await userEvent.keyboard('dd');
  const oldSource = 'name,count\nsource-first,3\nsource-second,4';
  await expect
    .poll(() => sourceChanged.scope.getByLabelText('Stored CSV for source-changed').element().textContent)
    .toBe(oldSource);
  expect(sourceChanged.observed.changes).toHaveLength(0);
  const at = oldSource.lastIndexOf('4');
  sourceChanged.observed.view!.applyEdits([{from: at, to: at + 1, insert: '40'}]);
  await expect
    .poll(() => sourceChanged.scope.getByLabelText('Stored CSV for source-changed').element().textContent)
    .toBe('name,count\nsource-first,3\nsource-second,40');

  await userEvent.click(selectionChanged.scope.getByRole('gridcell', {name: 'selection-first', exact: true}));
  await userEvent.keyboard('dd');
  await userEvent.click(
    selectionChanged.scope.getByRole('gridcell', {name: 'selection-second', exact: true})
  );

  await userEvent.click(retired.scope.getByRole('gridcell', {name: 'retired-first', exact: true}));
  await userEvent.keyboard('dd');
  await retired.screen.unmount();
  expect(retired.observed.view).toBeUndefined();
  await userEvent.click(active.scope.getByRole('gridcell', {name: 'delete-before-ready', exact: true}));
  await userEvent.keyboard('dd');
  await expect
    .element(active.scope.getByLabelText('Stored CSV for active-delete'))
    .toHaveTextContent(source, {normalizeWhitespace: false});
  expect(changes).toHaveLength(0);
  const outside = await render(<TextInput aria-label="Continue typing" />);
  const input = outside.getByRole('textbox', {name: 'Continue typing'});
  await userEvent.click(input);
  await userEvent.keyboard('before');
  await expect.element(input).toHaveValue('before');

  loading.gate.resolve();

  await expect
    .poll(() => active.scope.getByLabelText('Stored CSV for active-delete').element().textContent)
    .toBe('name,count\nkeep-delete,2');
  expect(changes).toHaveLength(1);
  expect(changes[0]?.register?.isLinewise).toBe(true);
  expect(parsePastedText(changes[0]?.register?.text ?? '')).toEqual([['delete-before-ready', '61']]);
  await expect
    .poll(() => sourceChanged.scope.getByLabelText('Stored CSV for source-changed').element().textContent)
    .toBe('name,count\nsource-first,3\nsource-second,40');
  await expect
    .poll(
      () => selectionChanged.scope.getByLabelText('Stored CSV for selection-changed').element().textContent
    )
    .toBe('name,count\nselection-first,5\nselection-second,6');
  await expect.element(sourceChanged.scope.getByRole('alert')).toBeVisible();
  await expect.element(selectionChanged.scope.getByRole('alert')).toBeVisible();
  expect(retired.observed.changes).toHaveLength(0);
  await expect.element(input).toHaveFocus();
  await userEvent.keyboard('after');
  await expect.element(input).toHaveValue('beforeafter');

  await userEvent.click(active.scope.getByRole('gridcell', {name: 'keep-delete', exact: true}));
  await userEvent.keyboard('p');
  await expect
    .poll(() => active.scope.getByLabelText('Stored CSV for active-delete').element().textContent)
    .toBe('name,count\nkeep-delete,2\ndelete-before-ready,61');
  expect(changes).toHaveLength(2);
});
