import '#/index.css';
import {EditorView} from '@codemirror/view';
import {Button, Dialog, IconButton, Menu, MenuItem, MenuTrigger, TextField} from '@typerionlabs/ui';
import {renderToString} from 'react-dom/server';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {applyRuntimeLoad} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';
import {pressRunAll, renderRunnablePage} from '#/runtimePage.fixture.tsx';
import type {NotebookMode} from '#/types/chrome.ts';
import {useRunAllAction} from '#/useRunAllAction.ts';

/*
 * Constants.
 */

const NOTEBOOK = `---
typerion: 1
title: 'Speeds'
summary: ''
---

\`\`\`ts {#config}
export const speed = 3;
\`\`\`

\`\`\`ts {#use}
import {speed} from 'cell:config';

export const doubled = speed * 2;
\`\`\`
`;

/** The first check waits for the checker's worker, and the first run for the sandbox's frame. */
const FIRST_RUN_TIMEOUT_MS = 30_000;

const TEST_TIMEOUT_MS = 60_000;

/*
 * Tests.
 */

test('Run all is unavailable before hydration', () => {
  const html = renderToString(<RunAction onRunAll={vi.fn()} runs={createReadyRuns()} />);
  expect(html).toMatch(/<button[^>]*disabled/);
});

test('Run all and its key wait for the runtime, and say they are loading meanwhile', async () => {
  const onRunAll = vi.fn();
  const runs = createRunStore();
  const screen = await render(<RunAction onRunAll={onRunAll} runs={runs} />);
  const loading = screen.getByRole('button', {name: 'Run all, loading'});

  await expect.element(loading).toBeDisabled();
  await userEvent.keyboard('{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}');
  expect(onRunAll).not.toHaveBeenCalled();
  runs.update(run => applyRuntimeLoad(run, 'ready'));

  await expect.element(screen.getByRole('button', {name: 'Run all'})).toBeEnabled();
  await userEvent.keyboard('{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}');
  expect(onRunAll).toHaveBeenCalledOnce();
});

test('Preview disables the edit-mode run shortcut and restores it on returning to Edit', async () => {
  const onRunAll = vi.fn();
  const runs = createReadyRuns();
  const screen = await render(<RunAction onRunAll={onRunAll} runs={runs} mode="read" />);
  await userEvent.keyboard('{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}');
  expect(onRunAll).not.toHaveBeenCalled();
  await screen.rerender(<RunAction onRunAll={onRunAll} runs={runs} mode="edit" />);
  await userEvent.keyboard('{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}');
  expect(onRunAll).toHaveBeenCalledOnce();
});

test('Run all takes modified Enter before a focused Publish button, but leaves text fields alone', async () => {
  const onRunAll = vi.fn();
  const onPublish = vi.fn();
  const screen = await render(
    <>
      <RunAction onRunAll={onRunAll} runs={createReadyRuns()} />
      <Button onPress={onPublish}>Publish</Button>
      <TextField label="Title" value="" onChange={() => undefined} autoComplete="off" />
    </>
  );
  const publish = screen.getByRole('button', {name: 'Publish', exact: true});
  publish.element().focus();
  await userEvent.keyboard('{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}');
  expect(onRunAll).toHaveBeenCalledOnce();
  expect(onPublish).not.toHaveBeenCalled();
  await expect.element(publish).toHaveFocus();
  screen.getByRole('textbox', {name: 'Title'}).element().focus();
  await userEvent.keyboard('{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}');
  expect(onRunAll).toHaveBeenCalledOnce();
});

test('Run all works in a notebook menu but not behind a covering dialog', async () => {
  const onRunAll = vi.fn();
  const onPublish = vi.fn();
  const runs = createReadyRuns();
  const action = <RunAction onRunAll={onRunAll} runs={runs} />;
  const screen = await render(
    <main>
      {action}
      <MenuTrigger>
        <Button>More actions</Button>
        <Menu aria-label="Notebook actions">
          <MenuItem id="publish" onAction={onPublish}>
            Publish
          </MenuItem>
        </Menu>
      </MenuTrigger>
    </main>
  );
  await screen.getByRole('button', {name: 'More actions'}).click();
  screen.getByRole('menuitem', {name: 'Publish', exact: true}).element().focus();
  await userEvent.keyboard('{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}');
  expect(onRunAll).toHaveBeenCalledOnce();
  expect(onPublish).not.toHaveBeenCalled();
  await userEvent.keyboard('{Escape}');
  await screen.rerender(
    <>
      <main>{action}</main>
      <Dialog title="Settings" isOpen isBusy={false} onOpenChange={() => undefined}>
        <MenuTrigger>
          <Button>Dialog actions</Button>
          <Menu aria-label="Dialog actions">
            <MenuItem id="publish" onAction={onPublish}>
              Publish
            </MenuItem>
          </Menu>
        </MenuTrigger>
      </Dialog>
    </>
  );
  await expect.element(screen.getByRole('dialog', {name: 'Settings'})).toBeVisible();
  screen.getByRole('button', {name: 'Close dialog'}).element().focus();
  await userEvent.keyboard('{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}');
  expect(onRunAll).toHaveBeenCalledOnce();
  await screen.getByRole('button', {name: 'Dialog actions'}).click();
  screen.getByRole('menuitem', {name: 'Publish', exact: true}).element().focus();
  await userEvent.keyboard('{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}');
  expect(onRunAll).toHaveBeenCalledOnce();
});

test(
  'a notebook runs as it opens, with no press of Run',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);

    await expect
      .poll(() => readExports(screen.getByRole('article', {name: 'Cell use'}).element()), {
        timeout: FIRST_RUN_TIMEOUT_MS
      })
      .toContain('doubled6');
  },
  TEST_TIMEOUT_MS
);

test(
  'Run all runs an edit, from its ▶ or by its key from inside a cell, and says on the line why it can’t',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    const use = screen.getByRole('article', {name: 'Cell use'});
    await expect
      .poll(() => readExports(use.element()), {timeout: FIRST_RUN_TIMEOUT_MS})
      .toContain('doubled6');

    await replaceSource('config', 'export const speed = 5;');
    await pressRunAll();
    await expect
      .poll(() => readExports(use.element()), {timeout: FIRST_RUN_TIMEOUT_MS})
      .toContain('doubled10');

    await replaceSource('config', 'export const speed = 7;');
    await userEvent.keyboard('{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}');
    await expect
      .poll(() => readExports(use.element()), {timeout: FIRST_RUN_TIMEOUT_MS})
      .toContain('doubled14');

    await replaceSource('config', "export const speed: number = 'fast';");
    await pressRunAll();
    await expect
      .poll(() => document.body.textContent, {timeout: FIRST_RUN_TIMEOUT_MS})
      .toContain('Fix type errors in 1 cell to run');
  },
  TEST_TIMEOUT_MS
);

test(
  'Retry preserves reader values by authored control label after source reorders declarations',
  async () => {
    const initialSource = [
      "import {text} from 'typerion:input';",
      "export const first = text({value: 'one', label: 'First'});",
      "export const second = text({value: 'two', label: 'Second'});"
    ].join('\n');
    const screen = await renderRunnablePage(`---
typerion: 1
title: 'Retained controls'
summary: ''
---

\`\`\`ts {#controls}
${initialSource}
\`\`\`

\`\`\`ts {#reader}
import {first, second} from 'cell:controls';
export const combined = first.get() + '/' + second.get();
\`\`\`

\`\`\`ts {#failure}
throw new Error('Retry this run.');
\`\`\`
`);
    const reader = screen.getByRole('article', {name: 'Cell reader'});
    await expect
      .poll(() => readExports(reader.element()), {timeout: FIRST_RUN_TIMEOUT_MS})
      .toContain('one/two');
    const controls = screen.getByRole('list', {name: 'Controls of cell controls'});
    await userEvent.fill(controls.getByRole('textbox', {name: 'First', exact: true}), 'left');
    await userEvent.fill(controls.getByRole('textbox', {name: 'Second', exact: true}), 'right');
    await userEvent.click(screen.getByRole('button', {name: 'Run cell reader'}));
    await expect
      .poll(() => readExports(reader.element()), {timeout: FIRST_RUN_TIMEOUT_MS})
      .toContain('left/right');
    await replaceSource(
      'controls',
      [
        "import {text} from 'typerion:input';",
        "export const second = text({value: 'two', label: 'Second'});",
        "export const first = text({value: 'one', label: 'First'});"
      ].join('\n')
    );
    await replaceSource(
      'reader',
      [
        "import {first, second} from 'cell:controls';",
        "export const combined = 'new:' + first.get() + '/' + second.get();"
      ].join('\n')
    );

    await userEvent.click(screen.getByRole('button', {name: 'Retry runtime'}));

    await expect
      .poll(() => readExports(reader.element()), {timeout: FIRST_RUN_TIMEOUT_MS})
      .toContain('new:left/right');
    await expect.element(controls.getByRole('textbox', {name: 'First', exact: true})).toHaveValue('left');
    await expect.element(controls.getByRole('textbox', {name: 'Second', exact: true})).toHaveValue('right');
  },
  TEST_TIMEOUT_MS
);

/*
 * Helpers.
 */

function RunAction({
  onRunAll,
  runs,
  mode = 'edit'
}: {
  onRunAll: () => void;
  runs: RunStore;
  mode?: NotebookMode;
}) {
  const action = useRunAllAction(onRunAll, runs, mode);
  return (
    <IconButton
      glyph={action.glyph!}
      label={action.label}
      shortcut={action.shortcut}
      isDisabled={action.isDisabled}
      onPress={() => action.onAction(document.body)}
    />
  );
}

/** A run store whose runtime has said it's ready. */
function createReadyRuns(): RunStore {
  const runs = createRunStore();
  runs.update(run => applyRuntimeLoad(run, 'ready'));
  return runs;
}

/** Each export as its name and value run together, as the list's text reads. */
function readExports(cell: Element): string {
  const exports = cell.querySelector('[role="group"][aria-label="Exports"]');
  return [...(exports?.querySelectorAll('[role="row"], [role="listitem"]') ?? [])]
    .map(row => row.textContent)
    .join('\n');
}

async function findEditor(cellName: string): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(`.cm-content[aria-label="Source of cell ${cellName}"]`);
    if (found === null) {
      throw new Error(`Cell ${cellName}’s editor hasn’t loaded.`);
    }
    return found;
  });
}

/** @sideEffect Replaces a cell's whole source, leaving the focus in its editor. */
async function replaceSource(cellName: string, source: string): Promise<void> {
  const content = await findEditor(cellName);
  await userEvent.click(content);
  const view = EditorView.findFromDOM(content);
  expect(view).not.toBeNull();
  view!.dispatch({changes: {from: 0, to: view!.state.doc.length, insert: source}});
}
