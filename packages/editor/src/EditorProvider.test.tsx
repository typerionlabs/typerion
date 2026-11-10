import {QueryClient} from '@tanstack/react-query';
import type {NotebookChecker} from '@typerionlabs/compiler/browser';
import {useEffect} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {AppProvider} from '#/AppProvider.tsx';
import {EditorProvider, useEditor} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {useAppDispatch, useAppSelector} from '#/state/app.ts';
import {selectCheck} from '#/state/check.ts';
import {keyBindingsChanged, selectKeyBindings} from '#/state/preferences.ts';
import {useEditorSelector} from '#/state/store.ts';

const STORAGE_KEY = 'typerion:key-bindings';

test('author navigation keeps its checker, ending the session disposes it, and app preferences survive', async () => {
  const previous = localStorage.getItem(STORAGE_KEY);
  localStorage.removeItem(STORAGE_KEY);
  onTestFinished(() => {
    if (previous === null) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, previous);
    }
  });
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const queryClient = new QueryClient();
  const captured: {checkers: readonly NotebookChecker[]} = {checkers: []};
  const capture = (checker: NotebookChecker): void => {
    captured.checkers = [...captured.checkers, checker];
  };
  const tree = (notebook: string | undefined) => (
    <AppProvider host={host} queryClient={queryClient}>
      <Preferences />
      {notebook !== undefined && (
        <EditorProvider>
          <Author notebook={notebook} onChecker={capture} />
        </EditorProvider>
      )}
    </AppProvider>
  );
  const screen = await render(tree('first'));
  await expect.element(screen.getByText('first: checking', {exact: true})).toBeVisible();
  const checker = captured.checkers[0]!;
  const dispose = vi.spyOn(checker, 'dispose');
  onTestFinished(() => dispose.mockRestore());
  await screen.getByRole('button', {name: 'Use Vim'}).click();
  await expect.element(screen.getByText('Keys: vim', {exact: true})).toBeVisible();

  await screen.rerender(tree('second'));
  await expect.element(screen.getByText('second: checking', {exact: true})).toBeVisible();
  expect(captured.checkers).toEqual([checker]);
  expect(dispose).not.toHaveBeenCalled();

  await screen.rerender(tree(undefined));
  expect(dispose).toHaveBeenCalledTimes(1);
  await expect.element(screen.getByText('Keys: vim', {exact: true})).toBeVisible();

  await screen.rerender(tree('third'));
  await expect.element(screen.getByText('third: checking', {exact: true})).toBeVisible();
  expect(captured.checkers).toHaveLength(2);
  expect(captured.checkers[1]).not.toBe(checker);
  await expect.element(screen.getByText('Keys: vim', {exact: true})).toBeVisible();
});

test('independent pages do not share live preference state', async () => {
  const previous = localStorage.getItem(STORAGE_KEY);
  localStorage.removeItem(STORAGE_KEY);
  onTestFinished(() => {
    if (previous === null) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, previous);
    }
  });
  const screen = await render(
    <>
      <section aria-label="First page">
        <AppProvider
          host={createMemoryHost({sandboxOrigin: 'http://first.localhost:1'})}
          queryClient={new QueryClient()}
        >
          <Preferences />
        </AppProvider>
      </section>
      <section aria-label="Second page">
        <AppProvider
          host={createMemoryHost({sandboxOrigin: 'http://second.localhost:1'})}
          queryClient={new QueryClient()}
        >
          <Preferences />
        </AppProvider>
      </section>
    </>
  );
  const first = screen.getByRole('region', {name: 'First page'});
  const second = screen.getByRole('region', {name: 'Second page'});
  await first.getByRole('button', {name: 'Use Vim'}).click();
  await expect.element(first.getByText('Keys: vim', {exact: true})).toBeVisible();
  await expect.element(second.getByText('Keys: standard', {exact: true})).toBeVisible();
});

function Preferences() {
  const keyBindings = useAppSelector(selectKeyBindings);
  const dispatch = useAppDispatch();
  return (
    <>
      <p>Keys: {keyBindings}</p>
      <button type="button" onClick={() => dispatch(keyBindingsChanged('vim'))}>
        Use Vim
      </button>
    </>
  );
}

function Author({notebook, onChecker}: {notebook: string; onChecker: (checker: NotebookChecker) => void}) {
  const {checker} = useEditor();
  const check = useEditorSelector(selectCheck);
  useEffect(() => onChecker(checker), [checker, onChecker]);
  return (
    <p>
      {notebook}: {check.kind}
    </p>
  );
}
