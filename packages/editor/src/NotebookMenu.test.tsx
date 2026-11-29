import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {Button, Dialog} from '@typerionlabs/ui';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import type {SaveState} from '#/draftSaver.ts';
import {createMemoryHost, OTHER_ID, SAMPLE_ID} from '#/host.fixture.ts';
import {observeDeferredSpeech, recordLiveSpeech} from '#/liveSpeech.fixture.ts';
import {NotebookMenu} from '#/NotebookMenu.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {SaveStatus} from '#/SaveStatus.tsx';
import type {PageAction} from '#/types/chrome.ts';
import type {EditorHost, NotebookStore} from '#/types/host.ts';

/*
 * Types.
 */

type ClipboardProbe = {
  readonly isActive: boolean | undefined;
  readonly hasFocus: boolean;
  readonly isSecureContext: boolean;
  readonly clipboardError: string | undefined;
};

/*
 * Constants.
 */

const NOTEBOOK = {id: SAMPLE_ID, title: 'Circle', editedAt: 0};
const CLIPBOARD_PROBE_TEXT = 'Typerion menu clipboard guard';
const NARROW_RESULT_VIEWPORT = {width: 320, height: 844};
const LONG_ACTION_RESULT =
  'Saved text ready for a notebook with a deliberately long title that stays inside the bar.';
const SAVE_CASES: readonly {state: SaveState; confirmedAt: number | undefined}[] = [
  {state: {kind: 'saving'}, confirmedAt: 1},
  {state: {kind: 'saved'}, confirmedAt: undefined},
  {state: {kind: 'saved'}, confirmedAt: 1},
  {state: {kind: 'conflict', current: 'v2', problem: undefined}, confirmedAt: 1},
  {state: {kind: 'failed', message: 'Storage is full.', retry: 'later'}, confirmedAt: 1}
];

/*
 * Tests.
 */

test('a notebook menu contains only actions for that notebook', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(row(host, new QueryClient(), removeFrom(host.store)));
  await screen.getByRole('button', {name: 'More for Circle'}).click();
  await expect.element(screen.getByRole('menuitem', {name: 'Delete…'})).toBeVisible();
  await expect.element(screen.getByRole('menuitem', {name: 'Keyboard shortcuts'})).not.toBeInTheDocument();
});

test.each(['none', 'saved'] as const)(
  'a long title-menu result fits a narrow bar with %s status',
  async saveStatus => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    onTestFinished(() => page.viewport(previous.width, previous.height));
    await page.viewport(NARROW_RESULT_VIEWPORT.width, NARROW_RESULT_VIEWPORT.height);
    const host: EditorHost = {
      ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
      slots: {
        notebookMenuActions: () => [
          {id: 'read', label: 'Read saved text', onAction: () => LONG_ACTION_RESULT}
        ]
      }
    };
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <PageFrame
          title="Circle"
          titleMenu={
            <NotebookMenu
              notebook={NOTEBOOK}
              store={host.store}
              ownerKey={undefined}
              onRemove={removeFrom(host.store)}
              renderTrigger={title => <Button>{title}</Button>}
            />
          }
          status={
            saveStatus === 'saved' ? (
              <SaveStatus
                saveState={{kind: 'saved'}}
                notebookId={NOTEBOOK.id}
                store={host.store}
                confirmedAt={Date.now()}
              />
            ) : undefined
          }
        >
          <h1>Circle</h1>
        </PageFrame>
      </AppProvider>
    );
    const trigger = screen.getByRole('button', {name: 'Circle', exact: true});
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('menuitem', {name: 'Read saved text'}));
    const status = screen.getByRole('status');
    await expect.element(status).toHaveTextContent(LONG_ACTION_RESULT);
    await expect.element(status).toBeVisible();
    const bar = document.querySelector('[data-page-bar]')!.getBoundingClientRect();
    const target = trigger.element().getBoundingClientRect();
    const note = status.element().getBoundingClientRect();
    if (saveStatus === 'none') {
      expect(note.top).toBeGreaterThanOrEqual(target.bottom);
    } else {
      const controls = Array.from(document.querySelectorAll('[data-page-bar] button'));
      const endControl = controls.at(-1)!;
      expect(note.right).toBeLessThanOrEqual(endControl.getBoundingClientRect().left);
    }
    expect(note.left).toBeGreaterThanOrEqual(bar.left);
    expect(note.right).toBeLessThanOrEqual(bar.right);
    expect(note.height).toBeLessThanOrEqual(target.height);
    const text = status.element().firstElementChild!;
    expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
  }
);

test('a title-menu confirmation replaces the whole save line without moving the bar, then restores it', async () => {
  const host: EditorHost = {
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    slots: {
      notebookMenuActions: () => [{id: 'copy', label: 'Copy link', onAction: () => 'Link copied'}]
    }
  };
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <PageFrame
        title="Circle"
        titleMenu={
          <NotebookMenu
            notebook={NOTEBOOK}
            store={host.store}
            ownerKey={undefined}
            onRemove={removeFrom(host.store)}
            renderTrigger={title => <Button>{title}</Button>}
          />
        }
        status={
          <SaveStatus
            saveState={{kind: 'saved'}}
            notebookId={NOTEBOOK.id}
            store={host.store}
            confirmedAt={Date.now()}
          />
        }
      >
        <h1>Circle</h1>
      </PageFrame>
    </AppProvider>
  );
  const saved = screen.getByText('Saved', {exact: true});
  const edited = screen.getByText(/· edited/);
  await expect.element(saved).toBeVisible();
  await expect.element(edited).toBeVisible();
  const bar = document.querySelector('[data-page-bar]')!;
  const before = bar.getBoundingClientRect().toJSON();
  for (const _copy of [1, 2]) {
    await screen.getByRole('button', {name: 'Circle', exact: true}).click();
    await screen.getByRole('menuitem', {name: 'Copy link'}).click();
    await expect.element(screen.getByRole('status')).toHaveTextContent('Link copied');
    await expect.element(saved).not.toBeVisible();
    await expect.element(edited).not.toBeVisible();
    expect(bar.getBoundingClientRect().toJSON()).toEqual(before);
  }
  await expect.element(screen.getByRole('status')).toBeEmptyDOMElement();
  await expect.element(saved).toBeVisible();
  await expect.element(edited).toBeVisible();
  expect(bar.getBoundingClientRect().toJSON()).toEqual(before);
});

test.each([
  {width: 1280, theme: 'light'},
  {width: 1280, theme: 'dark'},
  {width: 390, theme: 'light'},
  {width: 390, theme: 'dark'}
])(
  'every save state and title confirmation share their text origin at $width px in $theme',
  async ({width, theme}) => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    const className = document.documentElement.className;
    onTestFinished(async () => {
      document.documentElement.className = className;
      await page.viewport(previous.width, previous.height);
    });
    await page.viewport(width, 844);
    document.documentElement.classList.remove('light', 'dark');
    document.documentElement.classList.add(theme);
    for (const {state, confirmedAt} of SAVE_CASES) {
      const host: EditorHost = {
        ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
        slots: {
          notebookMenuActions: () => [{id: 'copy', label: 'Copy link', onAction: () => 'Link copied'}]
        }
      };
      const screen = await render(
        <AppProvider host={host} queryClient={new QueryClient()}>
          <PageFrame
            title="Circle"
            titleMenu={
              <NotebookMenu
                notebook={NOTEBOOK}
                store={host.store}
                ownerKey={undefined}
                onRemove={removeFrom(host.store)}
                renderTrigger={title => <Button>{title}</Button>}
              />
            }
            status={
              <SaveStatus
                saveState={state}
                notebookId={NOTEBOOK.id}
                store={host.store}
                confirmedAt={confirmedAt}
              />
            }
          >
            <h1>Circle</h1>
          </PageFrame>
        </AppProvider>
      );
      const status = screen.container.querySelector('[data-save-state]')!;
      const shown = Array.from(status.querySelectorAll('span')).find(
        element =>
          (element.textContent ?? '').trim() !== '' &&
          element.children.length === 0 &&
          element.getBoundingClientRect().width > 0 &&
          getComputedStyle(element).visibility === 'visible'
      )!;
      const before = shown.getBoundingClientRect();
      const style = getComputedStyle(shown);
      if (state.kind === 'saved' && confirmedAt !== undefined) {
        const edited = screen
          .getByText(/· edited/)
          .element()
          .getBoundingClientRect();
        expect(edited.left - before.right).toBeGreaterThanOrEqual(0);
        expect(edited.left - before.right).toBeLessThanOrEqual(3);
        const reserved = status.querySelector('[data-word="Saving…"]')!.getBoundingClientRect();
        expect(before.right).toBe(reserved.right);
        expect(before.left).toBeGreaterThan(reserved.left);
      }
      const bar = screen.container.querySelector('[data-page-bar]')!;
      const controls = Array.from(bar.querySelectorAll('button')).filter(button => !status.contains(button));
      const controlBoxes = controls.map(control => control.getBoundingClientRect().toJSON());
      const barBox = bar.getBoundingClientRect().toJSON();
      const trigger = screen.getByRole('button', {name: 'Circle', exact: true});
      await userEvent.hover(trigger);
      expect(shown.getBoundingClientRect().left).toBe(before.left);
      await userEvent.click(trigger);
      await userEvent.click(screen.getByRole('menuitem', {name: 'Copy link'}));
      const result = screen.getByRole('status');
      await expect.element(result).toHaveTextContent('Link copied');
      const words = result.element().firstElementChild!;
      for (const target of [trigger, screen.getByRole('heading', {name: 'Circle'})]) {
        await userEvent.hover(target);
        const after = words.getBoundingClientRect();
        expect(Math.abs(after.left - before.left)).toBeLessThanOrEqual(1);
        expect(after.top).toBe(before.top);
        expect(after.height).toBe(before.height);
        expect(getComputedStyle(words).fontSize).toBe(style.fontSize);
        if (state.kind !== 'failed') {
          expect(getComputedStyle(words).color).toBe(style.color);
        }
        expect(bar.getBoundingClientRect().toJSON()).toEqual(barBox);
        expect(controls.map(control => control.getBoundingClientRect().toJSON())).toEqual(controlBoxes);
      }
      if (state.kind === 'saved' && confirmedAt !== undefined) {
        await expect.element(result).toBeEmptyDOMElement();
        await expect.element(shown).toBeVisible();
        expect(shown.getBoundingClientRect().toJSON()).toEqual(before.toJSON());
        expect(bar.getBoundingClientRect().toJSON()).toEqual(barBox);
        expect(controls.map(control => control.getBoundingClientRect().toJSON())).toEqual(controlBoxes);
      }
      await screen.unmount();
    }
  }
);

test('a real slot-action click keeps activation for clipboard writes', async () => {
  const direct = createDeferred<ClipboardProbe>();
  const fromMenu = createDeferred<ClipboardProbe>();
  const gesture = {isTrusted: false};
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...base,
    slots: {
      notebookMenuActions: () => [
        {
          id: 'copy',
          label: 'Copy from menu',
          onAction: () => void probeClipboard().then(fromMenu.resolve)
        }
      ]
    }
  };
  await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <div
        onClickCapture={event => {
          gesture.isTrusted = event.isTrusted;
        }}
      >
        <Button onPress={() => void probeClipboard().then(direct.resolve)}>Copy directly</Button>
        <NotebookMenu
          notebook={NOTEBOOK}
          store={host.store}
          ownerKey={undefined}
          onRemove={removeFrom(host.store)}
        />
      </div>
    </AppProvider>
  );
  await userEvent.click(page.getByRole('button', {name: 'Copy directly'}));
  const directAnswer = await direct.promise;
  await userEvent.click(page.getByRole('button', {name: 'More for Circle'}));
  await userEvent.click(page.getByRole('menuitem', {name: 'Copy from menu'}));
  const menuAnswer = await fromMenu.promise;
  expect(gesture.isTrusted).toBe(true);
  expect(directAnswer).toMatchObject({isActive: true, clipboardError: undefined});
  expect(menuAnswer).toMatchObject({isActive: true, clipboardError: undefined});
});

test('only the latest started action owns feedback, and a void action clears it', async () => {
  const older = createDeferred<string>();
  const newer = createDeferred<string>();
  const olderStarted = createDeferred<void>();
  const newerStarted = createDeferred<void>();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...base,
    slots: {
      notebookMenuActions: () => [
        {
          id: 'older',
          label: 'Read older text',
          onAction: () => {
            olderStarted.resolve();
            return older.promise;
          }
        },
        {
          id: 'newer',
          label: 'Read newer text',
          onAction: () => {
            newerStarted.resolve();
            return newer.promise;
          }
        },
        {
          id: 'edit',
          label: 'Keep editing',
          onAction: () => host.navigate(host.paths.edit(SAMPLE_ID))
        }
      ]
    }
  };
  const query = new QueryClient();
  const remove = removeFrom(host.store);
  const view = await render(row(host, query, remove));
  const trigger = page.getByRole('button', {name: 'More for Circle'});
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole('menuitem', {name: 'Read older text'}));
  await olderStarted.promise;
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole('menuitem', {name: 'Read newer text'}));
  await newerStarted.promise;
  newer.resolve('Newer text ready');
  await view.rerender(row(host, query, remove));
  const status = page.getByRole('status');
  await expect.element(status).toHaveTextContent('Newer text ready');
  older.resolve('Older text ready');
  await view.rerender(row(host, query, remove));
  expect(status.element().textContent).toBe('Newer text ready');
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole('menuitem', {name: 'Keep editing'}));
  await expect.element(status).toBeEmptyDOMElement();
});

test('a retired store cannot report a late result for the same notebook in its successor', async () => {
  const pending = createDeferred<string>();
  const started = createDeferred<void>();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const other = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...base,
    slots: {
      notebookMenuActions: (_notebook, store) => [
        {
          id: 'read',
          label: 'Read saved text',
          onAction: () => {
            if (store === base.store) {
              started.resolve();
              return pending.promise;
            }
            return 'Current text ready';
          }
        }
      ]
    }
  };
  const query = new QueryClient();
  const view = await render(titleMenu(host, base.store, query, 'Circle'));
  await userEvent.click(page.getByRole('button', {name: 'Circle', exact: true}));
  await userEvent.click(page.getByRole('menuitem', {name: 'Read saved text'}));
  await started.promise;
  await view.rerender(titleMenu(host, other.store, query, 'Circle'));
  pending.resolve('Retired text ready');
  await view.rerender(titleMenu(host, other.store, query, 'Circle'));
  await expect.element(page.getByRole('status')).toBeEmptyDOMElement();
  await userEvent.click(page.getByRole('button', {name: 'Circle', exact: true}));
  await userEvent.click(page.getByRole('menuitem', {name: 'Read saved text'}));
  await expect.element(page.getByRole('status')).toHaveTextContent('Current text ready');
});

test('a synchronous action result expires and the same action can report again', async () => {
  const host: EditorHost = {
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    slots: {
      notebookMenuActions: () => [
        {
          id: 'read',
          label: 'Read saved text',
          onAction: () => 'Saved text ready'
        }
      ]
    }
  };
  await render(row(host, new QueryClient(), removeFrom(host.store)));
  const trigger = page.getByRole('button', {name: 'More for Circle'});
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole('menuitem', {name: 'Read saved text'}));
  const status = page.getByRole('status');
  await expect.element(status).toHaveTextContent('Saved text ready');
  await expect.element(status).toBeEmptyDOMElement();
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole('menuitem', {name: 'Read saved text'}));
  await expect.element(status).toHaveTextContent('Saved text ready');
});

test.each(['Keep it', 'Escape', 'unarmed Escape'] as const)(
  '%s keeps the notebook without contradictory feedback and restores menu focus',
  async path => {
    const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    await render(row(host, new QueryClient(), removeFrom(host.store)));
    const original = await host.store.open(SAMPLE_ID);
    if (path === 'unarmed Escape') {
      await page.getByRole('button', {name: 'More for Circle'}).click();
    } else {
      await openDelete();
      await expect.element(page.getByText("You can't get it back.")).toBeVisible();
    }
    const speech = watchDeletionSpeech();
    if (path === 'Keep it') {
      await page.getByRole('button', {name: 'Keep it'}).click();
    } else {
      await userEvent.keyboard('{Escape}');
    }
    await observeDeferredSpeech();
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', {name: 'More for Circle'})).toHaveFocus();
    expect(await host.store.open(SAMPLE_ID)).toEqual(original);
    expect(speech.read()).not.toContain('Delete canceled.');
  }
);

test("a host's deletion consequence replaces the default sentence for the notebook it names", async () => {
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...memory,
    slots: {
      notebookDeletionConsequence: (notebook, store) =>
        notebook.id === NOTEBOOK.id && store === memory.store
          ? "Its link stops working for everyone, and you can't get it back."
          : undefined
    }
  };
  await render(row(host, new QueryClient(), removeFrom(host.store)));
  await openDelete();
  const dialog = page.getByRole('alertdialog', {name: 'Delete this notebook?'});
  await expect
    .element(
      dialog.getByText("Its link stops working for everyone, and you can't get it back.", {exact: true})
    )
    .toBeVisible();
  await expect.element(dialog.getByText("You can't get it back.", {exact: true})).not.toBeInTheDocument();
});

test("a host's deletion heading replaces the default heading for the notebook it names", async () => {
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...memory,
    slots: {
      notebookDeletionHeading: (notebook, store) =>
        notebook.id === NOTEBOOK.id && store === memory.store
          ? 'Delete this draft from this browser?'
          : undefined
    }
  };
  await render(row(host, new QueryClient(), removeFrom(host.store)));
  await openDelete('Delete this draft from this browser?');

  const dialog = page.getByRole('alertdialog', {name: 'Delete this draft from this browser?'});
  await expect.element(dialog.getByText("You can't get it back.", {exact: true})).toBeVisible();
});

test("a host's empty heading and consequence keep the default words, so the dialog keeps its name", async () => {
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...memory,
    slots: {notebookDeletionHeading: () => '', notebookDeletionConsequence: () => ''}
  };
  await render(row(host, new QueryClient(), removeFrom(host.store)));
  await openDelete();

  const dialog = page.getByRole('alertdialog', {name: 'Delete this notebook?'});
  await expect.element(dialog.getByText("You can't get it back.", {exact: true})).toBeVisible();
});

test('confirming closes the dialog before the removal finishes', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const gate = createDeferred<void>();
  onTestFinished(() => gate.resolve());
  await render(
    row(host, new QueryClient(), async id => {
      await gate.promise;
      await host.store.remove(id);
    })
  );
  await openDelete();
  const speech = watchDeletionSpeech();
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  expect(await host.store.open(SAMPLE_ID)).toBeDefined();
  gate.resolve();
  await expect.poll(() => host.store.open(SAMPLE_ID)).toBeUndefined();
  await observeDeferredSpeech();
  expect(speech.read()).not.toContain('Delete canceled.');
});

test('a failed deletion keeps the notebook and allows a retry', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const remove = vi.fn(removeFrom(host.store)).mockRejectedValueOnce(new Error('Storage is unavailable.'));
  const original = await host.store.open(SAMPLE_ID);
  await render(row(host, new QueryClient(), remove));
  await openDelete();
  const speech = watchDeletionSpeech();
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  await expect.element(page.getByRole('alert')).toHaveTextContent('Storage is unavailable.');
  expect(await host.store.open(SAMPLE_ID)).toEqual(original);
  await openDelete();
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  expect(await host.store.open(SAMPLE_ID)).toBeUndefined();
  await observeDeferredSpeech();
  expect(speech.read()).not.toContain('Delete canceled.');
});

test('a retired store finishing deletion cannot close its successor dialog', async () => {
  const original = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const successor = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const gate = createDeferred<void>();
  onTestFinished(() => gate.resolve());
  const query = new QueryClient();
  const kept = await successor.store.open(SAMPLE_ID);
  const screen = await render(
    row(original, query, async id => {
      await gate.promise;
      await original.store.remove(id);
    })
  );
  await openDelete();
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  await screen.rerender(row(successor, query, removeFrom(successor.store)));
  await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  await openDelete();
  gate.resolve();
  await vi.waitFor(async () => expect(await original.store.open(SAMPLE_ID)).toBeUndefined());
  await expect.element(page.getByRole('alertdialog', {name: 'Delete this notebook?'})).toBeVisible();
  expect(await successor.store.open(SAMPLE_ID)).toEqual(kept);
  await userEvent.click(page.getByRole('button', {name: 'Keep it'}));
});

test('a pending deletion from a previous owner cannot close the new owner dialog', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const gate = createDeferred<void>();
  onTestFinished(() => gate.resolve());
  const query = new QueryClient();
  const remove = async () => {
    await gate.promise;
  };
  const screen = await render(row(host, query, remove, 'first'));
  await openDelete();
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  await screen.rerender(row(host, query, remove, 'second'));
  await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  await openDelete();
  gate.resolve();
  await expect.element(page.getByRole('alertdialog', {name: 'Delete this notebook?'})).toBeVisible();
});

test.each(['owner', 'store'] as const)('an open menu retires when its %s changes', async change => {
  const original = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const successor = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const query = new QueryClient();
  const originalRemove = vi.fn(async () => undefined);
  const successorRemove = vi.fn(async () => undefined);
  const next = {
    owner: {host: original, ownerKey: 'second'},
    store: {host: successor, ownerKey: 'first'}
  }[change];
  const screen = await render(row(original, query, originalRemove, 'first'));
  await userEvent.click(page.getByRole('button', {name: 'More for Circle'}));
  await expect.element(page.getByRole('menu')).toBeVisible();

  await screen.rerender(row(next.host, query, successorRemove, next.ownerKey));

  await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  expect(originalRemove).not.toHaveBeenCalled();
  expect(successorRemove).not.toHaveBeenCalled();
  await openDelete();
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  expect(successorRemove).toHaveBeenCalledExactlyOnceWith(NOTEBOOK.id);
});

test('a title menu keeps host actions distinct from core actions and uses the selected store', async () => {
  const primary = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const selected = createMemoryHost({
    sandboxOrigin: 'http://sandbox.localhost:1',
    notebooks: {extra: 'extra'}
  });
  const host: EditorHost = {
    ...primary,
    slots: {
      notebookMenuNote: (notebook, store) =>
        `${notebook.id}: ${notebook.title} <em>${store === selected.store ? 'selected' : 'primary'}</em>`,
      notebookMenuActions: (notebook, store) => [
        {id: 'delete', label: `Archive ${notebook.title}`, onAction: () => void store.remove(OTHER_ID)},
        {id: 'download', label: 'Discard', tone: 'danger', onAction: () => void store.remove(SAMPLE_ID)}
      ]
    }
  };
  const download: PageAction = {
    id: 'delete',
    label: 'Download',
    onAction: () => void selected.store.remove('extra')
  };
  const query = new QueryClient();
  const screen = await render(titleMenu(host, selected.store, query, 'First', download));
  await screen.rerender(titleMenu(host, selected.store, query, 'Latest', download));
  await userEvent.click(page.getByRole('button', {name: 'Latest'}));
  await expect.element(page.getByText(`${SAMPLE_ID}: Latest <em>selected</em>`, {exact: true})).toBeVisible();
  expect(page.getByRole('menu').element().querySelector('em')).toBeNull();
  await userEvent.click(page.getByRole('menuitem', {name: 'Archive Latest'}));
  await vi.waitFor(async () => expect(await selected.store.open(OTHER_ID)).toBeUndefined());
  expect(await primary.store.open(OTHER_ID)).toBeDefined();
  expect(await selected.store.open(SAMPLE_ID)).toBeDefined();
  await userEvent.click(page.getByRole('button', {name: 'Latest'}));
  await userEvent.click(page.getByRole('menuitem', {name: 'Download .typerion.md'}));
  await vi.waitFor(async () => expect(await selected.store.open('extra')).toBeUndefined());
  expect(await selected.store.open(SAMPLE_ID)).toBeDefined();
  await userEvent.click(page.getByRole('button', {name: 'Latest'}));
  await userEvent.click(page.getByRole('menuitem', {name: 'Delete…'}));
  await expect.element(page.getByRole('alertdialog', {name: 'Delete this notebook?'})).toBeVisible();
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  await vi.waitFor(async () => expect(await selected.store.open(SAMPLE_ID)).toBeUndefined());
  expect(await primary.store.open(SAMPLE_ID)).toBeDefined();
});

test('the menu note updates with its notebook and disappears for a new store', async () => {
  const primary = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const selected = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...primary,
    slots: {
      notebookMenuNote: (notebook, store) =>
        store === primary.store ? `Note for ${notebook.title}` : undefined
    }
  };
  const query = new QueryClient();
  const screen = await render(titleMenu(host, primary.store, query, 'First'));
  await userEvent.click(page.getByRole('button', {name: 'First'}));
  await expect.element(page.getByText('Note for First', {exact: true})).toBeVisible();

  await screen.rerender(titleMenu(host, primary.store, query, 'Latest'));
  await expect.element(page.getByText('Note for Latest', {exact: true})).toBeVisible();
  await expect.element(page.getByText('Note for First', {exact: true})).not.toBeInTheDocument();

  await screen.rerender(titleMenu(host, selected.store, query, 'Latest'));
  await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  await userEvent.click(page.getByRole('button', {name: 'Latest'}));
  await expect.element(page.getByText('Note for Latest', {exact: true})).not.toBeInTheDocument();
  await expect.element(page.getByRole('menuitem', {name: 'Delete…'})).toBeVisible();
});

test('host menu actions and notes follow store changes without replacing the notebook', async () => {
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const listeners = new Set<() => void>();
  const publication = {isLive: false};
  const store: NotebookStore = {
    ...base.store,
    subscribe: listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
  const host: EditorHost = {
    ...base,
    store,
    slots: {
      notebookMenuNote: () => (publication.isLive ? 'Published' : undefined),
      notebookMenuActions: () =>
        publication.isLive ? [{id: 'unpublish', label: 'Unpublish…', onAction: () => undefined}] : []
    }
  };
  const screen = await render(titleMenu(host, store, new QueryClient(), 'Orbits'));
  await screen.getByRole('button', {name: 'Orbits'}).click();
  await expect.element(screen.getByRole('menuitem', {name: 'Unpublish…'})).not.toBeInTheDocument();
  publication.isLive = true;
  for (const listener of listeners) {
    listener();
  }
  await expect.element(screen.getByRole('menuitem', {name: 'Unpublish…'})).toBeVisible();
  await expect.element(screen.getByText('Published', {exact: true})).toBeVisible();
  publication.isLive = false;
  for (const listener of listeners) {
    listener();
  }
  await expect.element(screen.getByRole('menuitem', {name: 'Unpublish…'})).not.toBeInTheDocument();
  await expect.element(screen.getByText('Published', {exact: true})).not.toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  publication.isLive = true;
  await screen.getByRole('button', {name: 'Orbits'}).click();
  await expect.element(screen.getByRole('menuitem', {name: 'Unpublish…'})).toBeVisible();
  await expect.element(screen.getByText('Published', {exact: true})).toBeVisible();
  await userEvent.keyboard('{Escape}');
});

test('a host dialog opens after menu focus returns and restores focus to the title', async () => {
  await render(<HostDialogMenu />);
  const trigger = page.getByRole('button', {name: 'Circle'});
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole('menuitem', {name: 'Details'}));
  await expect.element(page.getByRole('dialog', {name: 'Notebook details'})).toBeVisible();
  await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  await userEvent.click(page.getByRole('button', {name: 'Close dialog'}));
  await expect.element(trigger).toHaveFocus();
});

test('a queued host action cannot cross to a successor host with the same store', async () => {
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...base,
    slots: {
      notebookMenuActions: (_, store) => [
        {id: 'archive', label: 'Archive', onAction: () => void store.remove(OTHER_ID)}
      ]
    }
  };
  const successor: EditorHost = {...host};
  const query = new QueryClient();
  const screen = await render(titleMenu(host, base.store, query, 'Circle'));
  await userEvent.click(page.getByRole('button', {name: 'Circle'}));
  holdMenuAction(page.getByRole('menuitem', {name: 'Archive'}).element());
  await screen.rerender(titleMenu(successor, base.store, query, 'Circle'));
  vi.runAllTimers();
  expect(await base.store.open(OTHER_ID)).toBeDefined();
});

test('a download receives its menu trigger as its anchor, wherever focus has gone', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const onAction = vi.fn<(anchor: HTMLElement) => void>();
  const download: PageAction = {id: 'download', label: 'Download', onAction};
  const elsewhere = document.createElement('input');
  elsewhere.setAttribute('aria-label', 'Elsewhere');
  document.body.append(elsewhere);
  onTestFinished(() => elsewhere.remove());
  await render(titleMenu(host, host.store, new QueryClient(), 'Circle', download));
  const trigger = page.getByRole('button', {name: 'Circle'});
  await userEvent.click(trigger);
  holdMenuAction(page.getByRole('menuitem', {name: 'Download .typerion.md'}).element());
  elsewhere.focus();
  vi.runAllTimers();
  expect(onAction).toHaveBeenCalledExactlyOnceWith(trigger.element());
});

test('a queued host action respects its latest disabled state', async () => {
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...base,
    slots: {
      notebookMenuActions: (notebook, store) => [
        {
          id: 'archive',
          label: 'Archive',
          isDisabled: notebook.title === 'Disabled',
          onAction: () => void store.remove(OTHER_ID)
        }
      ]
    }
  };
  const query = new QueryClient();
  const screen = await render(titleMenu(host, base.store, query, 'Circle'));
  await userEvent.click(page.getByRole('button', {name: 'Circle'}));
  holdMenuAction(page.getByRole('menuitem', {name: 'Archive'}).element());
  await screen.rerender(titleMenu(host, base.store, query, 'Disabled'));
  vi.runAllTimers();
  expect(await base.store.open(OTHER_ID)).toBeDefined();
});

test('a queued host action uses the latest action for the same owner', async () => {
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...base,
    slots: {
      notebookMenuActions: (notebook, store) => [
        {
          id: 'archive',
          label: 'Archive',
          onAction: () => void store.remove(notebook.title === 'Latest' ? OTHER_ID : SAMPLE_ID)
        }
      ]
    }
  };
  const query = new QueryClient();
  const screen = await render(titleMenu(host, base.store, query, 'Circle'));
  await userEvent.click(page.getByRole('button', {name: 'Circle'}));
  holdMenuAction(page.getByRole('menuitem', {name: 'Archive'}).element());
  await screen.rerender(titleMenu(host, base.store, query, 'Latest'));
  vi.runAllTimers();
  expect(await base.store.open(OTHER_ID)).toBeUndefined();
  expect(await base.store.open(SAMPLE_ID)).toBeDefined();
});

/*
 * Helpers.
 */

/** @sideEffect Writes the browser's clipboard. */
async function probeClipboard(): Promise<ClipboardProbe> {
  const isActive = navigator.userActivation?.isActive;
  const hasFocus = document.hasFocus();
  const isSecure = isSecureContext;
  let clipboardError: string | undefined;
  try {
    await navigator.clipboard.writeText(CLIPBOARD_PROBE_TEXT);
  } catch (error) {
    clipboardError = String(error);
  }
  return {isActive, hasFocus, isSecureContext: isSecure, clipboardError};
}

function row(
  host: EditorHost,
  query: QueryClient,
  onRemove: (id: string) => Promise<void>,
  ownerKey?: string
) {
  return (
    <AppProvider host={host} queryClient={query}>
      <NotebookMenu notebook={NOTEBOOK} store={host.store} ownerKey={ownerKey} onRemove={onRemove} />
    </AppProvider>
  );
}

function titleMenu(
  host: EditorHost,
  store: NotebookStore,
  query: QueryClient,
  title: string,
  download?: PageAction
) {
  return (
    <AppProvider host={host} queryClient={query}>
      <NotebookMenu
        notebook={{id: SAMPLE_ID, title}}
        store={store}
        ownerKey="selected"
        onRemove={removeFrom(store)}
        renderTrigger={displayTitle => <Button>{displayTitle}</Button>}
        download={download}
      />
    </AppProvider>
  );
}

function HostDialogMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const [host] = useState<EditorHost>(() => ({
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    slots: {notebookMenuActions: () => [{id: 'details', label: 'Details', onAction: () => setIsOpen(true)}]}
  }));
  const [query] = useState(() => new QueryClient());
  return (
    <>
      {titleMenu(host, host.store, query, 'Circle')}
      <Dialog title="Notebook details" isOpen={isOpen} onOpenChange={setIsOpen}>
        Details about this notebook.
      </Dialog>
    </>
  );
}

/** @sideEffect Holds the menu operation until the focus-restoration frames run. */
function holdMenuAction(element: Element): void {
  vi.useFakeTimers({toFake: ['requestAnimationFrame', 'cancelAnimationFrame']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  element.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true}));
}

/** @sideEffect Opens the real menu and its deletion confirmation. */
async function openDelete(heading = 'Delete this notebook?'): Promise<void> {
  await userEvent.click(page.getByRole('button', {name: 'More for Circle'}));
  await userEvent.click(page.getByRole('menuitem', {name: 'Delete…'}));
  await expect.element(page.getByRole('alertdialog', {name: heading})).toBeVisible();
}

/** A menu's removal, which waits for the store and keeps none of its answer. */
function removeFrom(store: NotebookStore): (id: string) => Promise<void> {
  return async id => {
    await store.remove(id);
  };
}

/** @sideEffect Records deletion feedback and controls its deferred announcements until test cleanup. */
function watchDeletionSpeech() {
  const speech = recordLiveSpeech();
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    speech.stop();
    vi.useRealTimers();
  });
  return speech;
}
