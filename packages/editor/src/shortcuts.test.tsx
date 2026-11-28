import '#/index.css';
import {closeBracketsKeymap, completionKeymap} from '@codemirror/autocomplete';
import {EditorView, keymap} from '@codemirror/view';
import {getHotkeyManager} from '@tanstack/react-hotkeys';
import {QueryClient} from '@tanstack/react-query';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createCellEditorView} from '#/cellEditorView.ts';
import {listStandardShortcuts, STANDARD_EDITOR_KEYMAP} from '#/editorKeymap.ts';
import {createMemoryHost} from '#/host.fixture.ts';
import {ModeSwitch} from '#/ModeSwitch.tsx';
import {applyRuntimeLoad} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';
import {computeEditorKey, SHORTCUTS, UNNAMED_EDITOR_KEYS} from '#/shortcuts.ts';
import type {CellLanguageService} from '#/types/language.ts';
import {useRunAllAction} from '#/useRunAllAction.ts';

/*
 * Tests.
 */

test('every named live registration has one description and every description has a registration', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <AppShell currentId={undefined}>
        <main>
          <ModeSwitch mode="edit" onModeChange={vi.fn()} />
          <RunAll />
          <div data-editor-host />
        </main>
      </AppShell>
    </AppProvider>
  );
  const parent = screen.container.querySelector<HTMLElement>('[data-editor-host]')!;
  const service: CellLanguageService = {
    hover: async () => undefined,
    complete: async () => undefined,
    resolve: async () => undefined,
    signatureHelp: async () => undefined,
    goToDefinition: async () => undefined,
    rename: async () => undefined,
    findReferences: async () => 'No references.',
    revealReference: vi.fn(),
    revealCell: vi.fn(),
    cancel: vi.fn(),
    readImportableSpecifiers: () => [],
    searchImportableNodes: async () => []
  };
  const editor = createCellEditorView({
    parent,
    source: 'const value = 1;',
    label: 'Code',
    language: 'ts',
    keyBindings: [],
    languageService: service,
    onSourceChange: vi.fn(),
    onRun: vi.fn(),
    onRunAndAdvance: vi.fn()
  });
  onTestFinished(editor.destroy);
  const view = EditorView.findFromDOM(parent.querySelector('.cm-editor')!)!;
  const installed = view.state.facet(keymap).flat();
  const unnamed = new Set<string>(['Escape', ...Object.values(UNNAMED_EDITOR_KEYS)]);
  const editorKeys = installed
    .filter(
      binding =>
        !STANDARD_EDITOR_KEYMAP.includes(binding) &&
        !closeBracketsKeymap.includes(binding) &&
        !completionKeymap.some(
          completion => completion.key === binding.key && completion.run === binding.run
        ) &&
        binding.key !== undefined &&
        !unnamed.has(binding.key)
    )
    .map(binding => normalizeKey(binding.key!));
  const appKeys = [...getHotkeyManager().registrations.state.values()].map(registration => {
    expect(registration.kind).toBe('chord');
    return normalizeKey(String(registration.hotkey).replaceAll('+', '-'));
  });
  const described = Object.values(SHORTCUTS).map(shortcut => normalizeKey(computeEditorKey(shortcut)));
  expect([...new Set([...editorKeys, ...appKeys])].toSorted()).toEqual(described.toSorted());
  for (const shortcut of listStandardShortcuts()) {
    expect(
      installed.some(
        binding =>
          normalizeKey(binding.mac ?? binding.key ?? '') === normalizeKey(computeEditorKey(shortcut)) ||
          normalizeKey(binding.key ?? '') === normalizeKey(computeEditorKey(shortcut))
      )
    ).toBe(true);
  }
  screen.getByRole('radio', {name: 'Edit', exact: true}).element().focus();
  await userEvent.keyboard('?');
  const dialog = screen.getByRole('dialog', {name: 'Keyboard shortcuts', exact: true});
  await expect.element(dialog).toBeVisible();
  const listed = [...Object.values(SHORTCUTS), ...listStandardShortcuts()];
  expect(dialog.getByRole('listitem').elements()).toHaveLength(listed.length);
  for (const shortcut of listed) {
    await expect.element(dialog.getByText(shortcut.label, {exact: true}).last()).toBeVisible();
  }
});

/*
 * Helpers.
 */

function RunAll() {
  const runs = createRunStore();
  runs.update(run => applyRuntimeLoad(run, 'ready'));
  useRunAllAction(vi.fn(), runs, 'edit');
  return undefined;
}

function normalizeKey(key: string): string {
  return key.toLowerCase().split('-').toSorted().join('-');
}
