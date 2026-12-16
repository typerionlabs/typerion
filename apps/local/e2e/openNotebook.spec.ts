import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

import type {Page} from '@playwright/test';
import type * as NotebookFormat from '@typerionlabs/format';

import {gotoHydrated, openSidebar} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type KeptDraft = {readonly id: string; readonly text: string};

/*
 * Constants.
 */

const FILE_NAME = 'orbits.typerion.md';

const EDIT_PATH = /\/drafts\/([a-z2-7]+)\/edit$/;

const EDITOR_LOAD_MS = 20_000;

const CELL_SOURCE = 'export const answer = 42;';

const EDITED_TITLE = 'Orbits in motion';

const EDITED_SUMMARY = 'The latest local observations, ready to share.';

const LIVE_SOURCE = 'export const answer = 84;';

const NOTEBOOK_TEXT = `---
typerion: 1
title: Orbits
summary: A notebook opened from a local file.
preview: answer
tags:
  - astronomy
---

<!-- cell intro -->
The imported introduction.

\`\`\`ts {#answer read=code width=wide}
${CELL_SOURCE}
\`\`\`

\`\`\`toml {.lock}
[npm]
axios = "1.20.0"

[resolved.cran]
cli = {version = "3.6.6", sha256 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}

[nodes]
stars = "2026-11-01"
\`\`\`
`;

const MALFORMED_TEXT = NOTEBOOK_TEXT.replace('{#answer read=code width=wide}', '{#1answer}');

const JUPYTER_FILE_NAME = 'orbits.ipynb';

const JUPYTER_TEXT = JSON.stringify({nbformat: 4, nbformat_minor: 5, metadata: {}, cells: []});

/*
 * Tests.
 */

test('the front page offers a dropped file only where a mouse can drag one, never on a touch screen', async ({
  page,
  isMobile
}) => {
  await gotoHydrated(page, '/');
  const hint = page.getByText('or drop a .typerion.md file anywhere on this page.');

  expect(await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)).toBe(isMobile);
  if (isMobile) {
    await expect(hint).toBeHidden();
  } else {
    await expect(hint).toBeVisible();
  }
  await expect(page.getByRole('main').getByText('Open…', {exact: true})).toBeVisible();
});

test('the picker offers Markdown, refuses ordinary prose, and still opens a notebook', async ({page}) => {
  await gotoHydrated(page, '/');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('main').getByText('Open…', {exact: true}).click();
  const picker = await choosing;
  const accepted = (await picker.element().getAttribute('accept'))?.split(',');
  expect(accepted).toEqual(expect.arrayContaining(['.md', '.ipynb', '.py']));
  await picker.setFiles({
    name: 'list.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('Just a shopping list.')
  });
  await expect(page.getByRole('alert')).toContainText(
    'A notebook file starts with front matter: a line of three dashes, then `typerion: 1`.'
  );
  await expect(page).toHaveURL('/');
  expect(await readDrafts(page)).toEqual([]);

  await chooseNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  await expectImportedEditor(page);
});

test('a chosen notebook opens a fresh draft and keeps all content and metadata through a reload', async ({
  page
}, testInfo) => {
  await gotoHydrated(page, '/');
  await chooseNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  const address = page.url();
  await expectImportedEditor(page);

  const [created] = await readDrafts(page);
  expect(created).toBeDefined();
  const notebooks = await readNotebooks(page, [created!.text, NOTEBOOK_TEXT]);
  expect(notebooks[0]).toEqual(notebooks[1]);
  await page.screenshot({path: testInfo.outputPath('imported.png'), fullPage: true});

  await page.reload();
  await expect(page).toHaveURL(address);
  await expectImportedEditor(page);
  expect(await readDrafts(page)).toEqual([created]);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.screenshot({path: testInfo.outputPath('imported-reloaded.png'), fullPage: true});
});

test('the sidebar opens a notebook file as a fresh draft without leaving the current editor first', async ({
  page
}) => {
  await gotoHydrated(page, '/');
  await chooseNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  await expectImportedEditor(page);
  const originalAddress = page.url();
  const [originalDraft] = await readDrafts(page);

  const sidebar = await openSidebar(page);
  const open = sidebar.getByText('Open notebook', {exact: true});
  const refusing = page.waitForEvent('filechooser');
  await open.click();
  const refusedPicker = await refusing;
  await refusedPicker.setFiles({
    name: FILE_NAME,
    mimeType: 'text/markdown',
    buffer: Buffer.from(MALFORMED_TEXT)
  });
  await expect(page.getByRole('alert')).toContainText('"1answer" is not a cell name');
  await expect(page).toHaveURL(originalAddress);
  expect(await readDrafts(page)).toEqual([originalDraft]);

  const choosing = page.waitForEvent('filechooser');
  await open.click();
  const picker = await choosing;
  await picker.setFiles({
    name: FILE_NAME,
    mimeType: 'text/markdown',
    buffer: Buffer.from(NOTEBOOK_TEXT)
  });

  await expect(page).toHaveURL(EDIT_PATH);
  await expect(page).not.toHaveURL(originalAddress);
  await expectImportedEditor(page);
  const drafts = await readDrafts(page);
  expect(drafts).toHaveLength(2);
  expect(drafts.find(draft => draft.id === originalDraft!.id)).toEqual(originalDraft);
});

test('the sidebar can import twice across draft route changes while preserving both earlier drafts', async ({
  page
}) => {
  await gotoHydrated(page, '/');
  await chooseNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  await expectImportedEditor(page);
  const firstAddress = page.url();
  const [firstDraft] = await readDrafts(page);

  await chooseSidebarNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  await expect(page).not.toHaveURL(firstAddress);
  await expectImportedEditor(page);
  const secondAddress = page.url();
  const originals = await readDrafts(page);
  expect(originals).toHaveLength(2);
  expect(originals).toContainEqual(firstDraft);

  await chooseSidebarNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  await expect(page).not.toHaveURL(firstAddress);
  await expect(page).not.toHaveURL(secondAddress);
  await expectImportedEditor(page);
  const drafts = await readDrafts(page);
  expect(drafts).toHaveLength(3);
  for (const original of originals) {
    expect(drafts).toContainEqual(original);
  }
});

test('offline Download captures live edits and all metadata, then its native file reopens as a fresh draft', async ({
  page,
  context
}, testInfo) => {
  await gotoHydrated(page, '/');
  await chooseNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  await expectImportedEditor(page);
  // The dev server loads result components separately from the editor.
  await expect(page.getByRole('treegrid', {name: 'Exports of cell answer'})).toContainText('42');
  const originalAddress = page.url();
  const originalId = EDIT_PATH.exec(originalAddress)![1];
  const [opening] = await readNotebooks(page, [NOTEBOOK_TEXT]);
  const expected = withLiveEdits(opening!);

  const offlineEvent = await page.evaluateHandle(() => {
    return {
      observed: new Promise<boolean>(resolve => {
        window.addEventListener('offline', () => resolve(navigator.onLine), {once: true});
      })
    };
  });
  const downloadPath = testInfo.outputPath('orbits-in-motion.typerion.md');
  try {
    await context.setOffline(true);
    expect(await page.evaluate(event => event.observed, offlineEvent)).toBe(false);
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await editImportedNotebook(page);
    const downloading = page.waitForEvent('download');
    // Download must read the live editor, without waiting for a save, check or run.
    await clickDownload(page);
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('orbits-in-motion.typerion.md');
    await download.saveAs(downloadPath);
  } finally {
    await context.setOffline(false);
    await offlineEvent.dispose();
  }
  const downloadedText = await readFile(downloadPath, 'utf8');
  expect(await readNotebooks(page, [downloadedText])).toEqual([expected]);

  const sidebar = await openSidebar(page);
  await sidebar.getByRole('link', {name: 'Typerion', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Typerion', level: 1})).toBeVisible();
  await expect
    .poll(async () => {
      const drafts = await readDrafts(page);
      return readNotebooks(
        page,
        drafts.map(draft => draft.text)
      );
    })
    .toEqual([expected]);
  const [originalDraft] = await readDrafts(page);
  expect(originalDraft!.id).toBe(originalId);

  await notebookPicker(page).setInputFiles(downloadPath);
  await expect(page).toHaveURL(EDIT_PATH);
  expect(page.url()).not.toBe(originalAddress);
  await expect(page.locator('.cm-content[aria-label="Source of cell answer"]')).toHaveText(LIVE_SOURCE, {
    timeout: EDITOR_LOAD_MS
  });
  await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue(EDITED_TITLE);
  await expect(page.getByRole('textbox', {name: 'Description', exact: true})).toHaveValue(EDITED_SUMMARY);
  const reopenedId = EDIT_PATH.exec(page.url())![1];
  const drafts = await readDrafts(page);
  expect(drafts).toHaveLength(2);
  expect(drafts.find(draft => draft.id === originalId)).toEqual(originalDraft);
  const reopened = drafts.find(draft => draft.id === reopenedId);
  expect(reopened).toBeDefined();
  expect(await readNotebooks(page, [reopened!.text])).toEqual([expected]);

  await page.goto(originalAddress);
  await expect(page.locator('.cm-content[aria-label="Source of cell answer"]')).toHaveText(LIVE_SOURCE, {
    timeout: EDITOR_LOAD_MS
  });
  await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue(EDITED_TITLE);
  await expect(page.getByRole('textbox', {name: 'Description', exact: true})).toHaveValue(EDITED_SUMMARY);
});

test('a native download failure is readable, keeps the edited draft, and permits a successful retry', async ({
  page
}, testInfo) => {
  await gotoHydrated(page, '/');
  await chooseNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  await expectImportedEditor(page);
  const originalAddress = page.url();
  const originalId = EDIT_PATH.exec(originalAddress)![1];
  const [opening] = await readNotebooks(page, [NOTEBOOK_TEXT]);
  const expected = withLiveEdits(opening!);
  const message = 'This browser refused to create the notebook download.';
  const original = await page.evaluateHandle(() => Object.getOwnPropertyDescriptor(URL, 'createObjectURL'));
  try {
    await page.evaluate(message => {
      const createObjectURL = URL.createObjectURL.bind(URL);
      URL.createObjectURL = object => {
        if (object instanceof Blob && object.type === 'text/markdown') {
          throw new Error(message);
        }
        return createObjectURL(object);
      };
    }, message);
    await editImportedNotebook(page);
    await clickDownload(page);
    const problem = page.getByRole('dialog');
    await expect(problem).toBeVisible();
    await expect(problem).toContainText(message);
    await expect(page).toHaveURL(originalAddress);
    await problem.getByRole('button', {name: 'Close dialog', exact: true}).click();
    await expect(problem).not.toBeVisible();
  } finally {
    await page.evaluate(descriptor => {
      if (descriptor === undefined) {
        Reflect.deleteProperty(URL, 'createObjectURL');
      } else {
        Object.defineProperty(URL, 'createObjectURL', descriptor);
      }
    }, original);
    await original.dispose();
  }

  await expect(page.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue(EDITED_TITLE);
  await expect(page.getByRole('textbox', {name: 'Description', exact: true})).toHaveValue(EDITED_SUMMARY);
  await expect(page.locator('.cm-content[aria-label="Source of cell answer"]')).toHaveText(LIVE_SOURCE);
  const downloading = page.waitForEvent('download');
  await clickDownload(page);
  const download = await downloading;
  const downloadPath = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(downloadPath);
  expect(await readNotebooks(page, [await readFile(downloadPath, 'utf8')])).toEqual([expected]);
  await expect(page).toHaveURL(originalAddress);
  await expect
    .poll(async () => {
      const drafts = await readDrafts(page);
      return {
        ids: drafts.map(draft => draft.id),
        notebooks: await readNotebooks(
          page,
          drafts.map(draft => draft.text)
        )
      };
    })
    .toEqual({ids: [originalId], notebooks: [expected]});
});

test('a Jupyter notebook chosen on the front page says how to convert it, and opens no draft', async ({
  page
}) => {
  await gotoHydrated(page, '/');
  const before = await readDrafts(page);

  await notebookPicker(page).setInputFiles({
    name: JUPYTER_FILE_NAME,
    mimeType: 'application/x-ipynb+json',
    buffer: Buffer.from(JUPYTER_TEXT)
  });

  const note = page.getByRole('group', {name: `Convert ${JUPYTER_FILE_NAME}`});
  await expect(note).toContainText(`${JUPYTER_FILE_NAME} is a Jupyter notebook.`);
  const guideAddress = `${new URL(page.url()).origin}/guide/converting.md`;
  await expect(note).toContainText(`Read ${guideAddress} first and follow it.`);
  await expect(note.getByRole('button', {name: 'Copy prompt', exact: true})).toBeVisible();
  await expect(page).toHaveURL('/');
  expect(await readDrafts(page)).toEqual(before);
  // The prompt sends an agent to this address, so it must answer with the guide's Markdown.
  const guide = await page.request.get(guideAddress);
  expect(guide.status()).toBe(200);
  expect(await guide.text()).toMatch(/^# Converting a notebook\n/);

  // Reading the drafts above never made the database, so the app still makes its own on its first draft.
  await page.getByRole('main').getByRole('button', {name: 'New notebook', exact: true}).click();
  await expect.poll(() => readDrafts(page)).toHaveLength(1);
});

test('a malformed drop reports its file and line, leaves an existing draft intact, and can be replaced', async ({
  page
}, testInfo) => {
  await gotoHydrated(page, '/');
  await chooseNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  await expectImportedEditor(page);
  const originalAddress = page.url();
  const originalDrafts = await readDrafts(page);

  const sidebar = await openSidebar(page);
  await sidebar.getByRole('link', {name: 'Typerion', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Typerion', level: 1})).toBeVisible();
  await dropNotebook(page, MALFORMED_TEXT);

  const problem = page.getByRole('alert');
  await expect(problem).toContainText(FILE_NAME);
  await expect(problem).toContainText('line 13:');
  await expect(problem).toContainText('"1answer" is not a cell name');
  await expect(page).toHaveURL('/');
  expect(await readDrafts(page)).toEqual(originalDrafts);
  await page.screenshot({path: testInfo.outputPath('refused-import.png'), fullPage: true});

  // The picker clears its native value, so the same name can be tried again after fixing the file.
  await chooseNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  expect(page.url()).not.toBe(originalAddress);
  await expectImportedEditor(page);
  const drafts = await readDrafts(page);
  expect(drafts).toHaveLength(2);
  expect(drafts.find(draft => draft.id === originalDrafts[0]!.id)).toEqual(originalDrafts[0]);
});

for (const failure of [
  {kind: 'read', message: 'The file is no longer available.', shown: 'The file is no longer available.'},
  // A full disk reads as one sentence of the store's own, never the browser's quota words.
  {
    kind: 'storage',
    message: 'There is no room left in this browser’s storage.',
    shown: 'This browser’s storage is full.'
  }
] as const) {
  test(`a ${failure.kind} failure names the file, preserves existing drafts, and permits retry`, async ({
    page
  }) => {
    await gotoHydrated(page, '/');
    await chooseNotebook(page, NOTEBOOK_TEXT);
    await expect(page).toHaveURL(EDIT_PATH);
    await expectImportedEditor(page);
    const originalDrafts = await readDrafts(page);
    const sidebar = await openSidebar(page);
    await sidebar.getByRole('link', {name: 'Typerion', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Typerion', level: 1})).toBeVisible();

    const originals = await page.evaluateHandle(() => ({
      readText: Object.getOwnPropertyDescriptor(File.prototype, 'text'),
      add: Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'add')
    }));
    try {
      await page.evaluate(({kind, message}) => {
        if (kind === 'read') {
          File.prototype.text = () => Promise.reject(new DOMException(message, 'NotReadableError'));
          return;
        }
        IDBObjectStore.prototype.add = () => {
          throw new DOMException(message, 'QuotaExceededError');
        };
      }, failure);
      await chooseNotebook(page, NOTEBOOK_TEXT);
      await expect(page.getByRole('alert')).toHaveText(`Couldn’t open ${FILE_NAME}: ${failure.shown}`);
      await expect(page).toHaveURL('/');
      expect(await readDrafts(page)).toEqual(originalDrafts);
    } finally {
      await page.evaluate(original => {
        if (original.readText === undefined) {
          Reflect.deleteProperty(File.prototype, 'text');
        } else {
          Object.defineProperty(File.prototype, 'text', original.readText);
        }
        if (original.add === undefined) {
          Reflect.deleteProperty(IDBObjectStore.prototype, 'add');
        } else {
          Object.defineProperty(IDBObjectStore.prototype, 'add', original.add);
        }
      }, originals);
      await originals.dispose();
    }

    await chooseNotebook(page, NOTEBOOK_TEXT);
    await expect(page).toHaveURL(EDIT_PATH);
    await expectImportedEditor(page);
    const drafts = await readDrafts(page);
    expect(drafts).toHaveLength(2);
    expect(drafts.find(draft => draft.id === originalDrafts[0]!.id)).toEqual(originalDrafts[0]);
  });
}

test('a repeated choice while the file is being read creates only one draft', async ({page}) => {
  await page.addInitScript(name => {
    File.prototype.text = async function () {
      const text = await Blob.prototype.text.call(this);
      if (this.name === name) {
        await new Promise<void>(resolve => {
          document.addEventListener('release-notebook-file', () => resolve(), {once: true});
        });
      }
      return text;
    };
  }, FILE_NAME);
  // Chosen as soon as the server's markup draws the picker, before the page hydrates.
  await page.goto('/', {waitUntil: 'commit'});
  await chooseNotebook(page, NOTEBOOK_TEXT);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(`Opening ${FILE_NAME}…`);
  await expect(notebookPicker(page)).toBeDisabled();
  expect(await readDrafts(page)).toEqual([]);

  await chooseNotebook(page, NOTEBOOK_TEXT);
  await dropNotebook(page, NOTEBOOK_TEXT);
  await page.evaluate(() => document.dispatchEvent(new Event('release-notebook-file')));
  await expect(page).toHaveURL(EDIT_PATH);
  await expectImportedEditor(page);
  expect(await readDrafts(page)).toHaveLength(1);
});

test('navigation stays busy until it settles, and a rejected navigation permits a same-file retry', async ({
  page
}) => {
  await gotoHydrated(page, '/');
  const navigation = await page.evaluateHandle(() => {
    const router = (
      window as Window & {
        __TSR_ROUTER__: {navigate: (...args: unknown[]) => Promise<void>};
      }
    ).__TSR_ROUTER__;
    const original = router.navigate;
    router.navigate = () => {
      return new Promise<void>((_resolve, reject) => {
        document.addEventListener(
          'reject-notebook-navigation',
          () => reject(new Error('Navigation was refused.')),
          {once: true}
        );
      });
    };
    return {router, original};
  });
  try {
    await chooseNotebook(page, NOTEBOOK_TEXT);
    await expect(page.getByRole('main').getByRole('status')).toHaveText(`Opening ${FILE_NAME}…`);
    await expect.poll(() => readDrafts(page)).toHaveLength(1);
    await expect(notebookPicker(page)).toBeDisabled();
    const created = await readDrafts(page);
    await chooseNotebook(page, NOTEBOOK_TEXT);
    await dropNotebook(page, NOTEBOOK_TEXT);
    expect(await readDrafts(page)).toEqual(created);

    await page.evaluate(() => document.dispatchEvent(new Event('reject-notebook-navigation')));
    await expect(page.getByRole('alert')).toHaveText('Navigation was refused.');
    await expect(notebookPicker(page)).toBeEnabled();
    expect(await readDrafts(page)).toEqual(created);
  } finally {
    await page.evaluate(({router, original}) => {
      router.navigate = original;
    }, navigation);
    await navigation.dispose();
  }
  await chooseNotebook(page, NOTEBOOK_TEXT);
  await expect(page).toHaveURL(EDIT_PATH);
  await expectImportedEditor(page);
  expect(await readDrafts(page)).toHaveLength(2);
});

test('a file picked before hydration is opened once when the page takes over', async ({page}) => {
  const gate: {resume?: () => void} = {};
  const scripts = new Promise<void>(resolve => {
    gate.resume = resolve;
  });
  await page.route('**/*', async route => {
    if (route.request().resourceType() === 'script') {
      await scripts;
    }
    await route.fallback();
  });
  await page.goto('/', {waitUntil: 'commit'});
  await chooseNotebook(page, NOTEBOOK_TEXT);
  gate.resume?.();

  await expect(page).toHaveURL(EDIT_PATH);
  await expectImportedEditor(page);
  expect(await readDrafts(page)).toHaveLength(1);
});

/*
 * Helpers.
 */

function notebookPicker(page: Page) {
  return page.getByRole('main').getByLabel('Open…', {exact: true});
}

async function chooseNotebook(page: Page, text: string): Promise<void> {
  await notebookPicker(page).setInputFiles({
    name: FILE_NAME,
    mimeType: 'text/markdown',
    buffer: Buffer.from(text)
  });
}

async function chooseSidebarNotebook(page: Page, text: string): Promise<void> {
  const sidebar = await openSidebar(page);
  const open = sidebar.getByText('Open notebook', {exact: true});
  await expect(sidebar.getByRole('button', {name: 'Open notebook', exact: true})).toBeEnabled();
  const choosing = page.waitForEvent('filechooser');
  await open.click();
  const picker = await choosing;
  await picker.setFiles({
    name: FILE_NAME,
    mimeType: 'text/markdown',
    buffer: Buffer.from(text)
  });
}

/** @sideEffect Downloads the live draft through its title menu. */
async function clickDownload(page: Page): Promise<void> {
  const title = await page.getByRole('textbox', {name: 'Title', exact: true}).inputValue();
  await page.getByRole('button', {name: title, exact: true}).click();
  await page.getByRole('menuitem', {name: 'Download .typerion.md', exact: true}).click();
}

async function editImportedNotebook(page: Page): Promise<void> {
  await page.getByRole('textbox', {name: 'Title', exact: true}).fill(EDITED_TITLE);
  await page.getByRole('textbox', {name: 'Description', exact: true}).fill(EDITED_SUMMARY);
  await page.locator('.cm-content[aria-label="Source of cell answer"]').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(LIVE_SOURCE);
}

function withLiveEdits(notebook: NotebookFormat.Notebook): NotebookFormat.Notebook {
  return {
    ...notebook,
    title: EDITED_TITLE,
    summary: EDITED_SUMMARY,
    cells: notebook.cells.map(cell => (cell.name === 'answer' ? {...cell, source: LIVE_SOURCE} : cell))
  };
}

/** Imports in the browser so Vite, not the Node runner, resolves the public module's workspace aliases. */
async function readNotebooks(
  page: Page,
  texts: readonly string[]
): Promise<readonly NotebookFormat.Notebook[]> {
  return page.evaluate(
    async ({moduleUrl, texts}) => {
      const {readNotebookFile} = (await import(moduleUrl)) as typeof NotebookFormat;
      return texts.map(text => {
        const read = readNotebookFile(text);
        if (read.notebook === undefined) {
          throw new Error(read.problems.map(problem => problem.message).join('\n'));
        }
        return read.notebook;
      });
    },
    {
      moduleUrl: `/@fs${fileURLToPath(import.meta.resolve('@typerionlabs/format'))}`,
      texts
    }
  );
}

/**
 * A script-created file has no file-system entry in Chromium, unlike a file manager's drag.
 * @sideEffect Temporarily supplies drag items' entries and dispatches drag events at the page.
 */
async function dropNotebook(page: Page, text: string): Promise<void> {
  const originalEntry = await page.evaluateHandle(() =>
    Object.getOwnPropertyDescriptor(DataTransferItem.prototype, 'webkitGetAsEntry')
  );
  const transfer = await page.evaluateHandle(
    ({name, text}) => {
      const data = new DataTransfer();
      data.items.add(new File([text], name, {type: 'text/markdown'}));
      return data;
    },
    {name: FILE_NAME, text}
  );
  try {
    await page.evaluate(() => {
      DataTransferItem.prototype.webkitGetAsEntry = () =>
        ({isFile: true, isDirectory: false}) as FileSystemEntry;
    });
    // The whole page takes a dropped notebook, so it lands in the middle of the page's content.
    const target = page.getByRole('main');
    const box = await target.boundingBox();
    if (box === null) {
      throw new Error('The notebook file drop target is not visible.');
    }
    const at = {clientX: box.x + box.width / 2, clientY: box.y + box.height / 2};
    for (const type of ['dragenter', 'dragover', 'drop']) {
      await target.dispatchEvent(type, {dataTransfer: transfer, ...at});
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
  } finally {
    await page.evaluate(original => {
      if (original === undefined) {
        Reflect.deleteProperty(DataTransferItem.prototype, 'webkitGetAsEntry');
      } else {
        Object.defineProperty(DataTransferItem.prototype, 'webkitGetAsEntry', original);
      }
    }, originalEntry);
    await originalEntry.dispose();
    await transfer.dispose();
  }
}

async function expectImportedEditor(page: Page): Promise<void> {
  await expect(page.getByRole('heading', {name: 'Orbits', exact: true})).toBeVisible();
  await expect(page.locator('.cm-content[aria-label="Source of cell answer"]')).toHaveText(CELL_SOURCE, {
    timeout: EDITOR_LOAD_MS
  });
}

/** Reads the actual committed records, including metadata the editor does not display. */
async function readDrafts(page: Page): Promise<readonly KeptDraft[]> {
  return page.evaluate(async () => {
    // A page that has kept nothing yet has no database. Opening it here would create an empty one ahead of
    // the app's own upgrade, so an open that would create it is abandoned and reads as no drafts.
    const database = await new Promise<IDBDatabase | undefined>((resolve, reject) => {
      const opening = indexedDB.open('typerion');
      opening.addEventListener('upgradeneeded', () => opening.transaction?.abort());
      opening.addEventListener('success', () => resolve(opening.result));
      opening.addEventListener('error', () =>
        opening.error?.name === 'AbortError' ? resolve(undefined) : reject(opening.error)
      );
    });
    if (database === undefined) {
      return [];
    }
    if (!database.objectStoreNames.contains('drafts')) {
      database.close();
      return [];
    }
    try {
      return await new Promise<KeptDraft[]>((resolve, reject) => {
        const transaction = database.transaction('drafts', 'readonly');
        const request = transaction.objectStore('drafts').getAll();
        request.addEventListener('success', () => resolve(request.result));
        request.addEventListener('error', () => reject(request.error));
      });
    } finally {
      database.close();
    }
  });
}
