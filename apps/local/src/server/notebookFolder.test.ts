import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterEach, beforeEach, expect, test} from 'vitest';

import {
  FolderRefusal,
  listRetitledNames,
  markRepeatedTitles,
  openNotebookFolder,
  readFrontMatterTitle
} from '#/server/notebookFolder.ts';
import type {NotebookFolder} from '#/server/notebookFolder.ts';

/*
 * Types.
 */

type Places = {readonly base: string; readonly root: string; readonly home: string};

/*
 * Constants.
 */

const STARS = "---\ntyperion: 1\ntitle: 'Stars'\n---\n\n```ts {#answer}\nexport const answer = 42;\n```\n";

const BRIGHT_STARS = STARS.replace("'Stars'", "'Bright stars'");

/** The same title as `STARS`, with another answer. */
const STARS_EDITED = STARS.replace('42', '43');

const UNTITLED = STARS.replace("title: 'Stars'\n", '');

/*
 * Tests.
 */

const opened: {places?: Places; folder?: NotebookFolder} = {};

beforeEach(() => {
  const base = mkdtempSync(join(tmpdir(), 'typerion-folder-'));
  const root = join(base, 'notebooks');
  mkdirSync(root);
  opened.places = {base, root, home: join(base, 'home')};
});

afterEach(() => {
  opened.folder?.close();
  opened.folder = undefined;
  rmSync(opened.places!.base, {recursive: true, force: true});
});

test('lists notebook files in subfolders by their front matter title or file name, skipping node_modules, dot-folders and links', async () => {
  const {root, base} = opened.places!;
  writeFileSync(join(root, 'stars.typerion.md'), STARS);
  mkdirSync(join(root, 'notes', 'deep'), {recursive: true});
  writeFileSync(join(root, 'notes', 'deep', 'garbage.typerion.md'), '\u0000 not a notebook');
  writeFileSync(join(root, 'notes', 'plain.md'), STARS);
  for (const skipped of ['node_modules', '.git']) {
    mkdirSync(join(root, skipped));
    writeFileSync(join(root, skipped, 'hidden.typerion.md'), STARS);
  }
  writeFileSync(join(base, 'outside.typerion.md'), STARS);
  symlinkSync(join(base, 'outside.typerion.md'), join(root, 'link.typerion.md'));

  const folder = await open();

  expect((await folder.list()).map(({id, title}) => ({id, title})).toSorted(byId)).toEqual([
    {id: 'notes/deep/garbage.typerion.md', title: 'garbage'},
    {id: 'stars.typerion.md', title: 'Stars'}
  ]);
});

test.each([
  ["---\ntitle: 'It''s here'\n---\n", "It's here"],
  ['---\ntitle: "Quoted \\"title\\""\n---\n', 'Quoted "title"'],
  ['---\ntyperion: 1\ntitle: Plain # a comment\n---\n', 'Plain'],
  ["---\ntitle: ''\n---\n", undefined],
  ["title: 'Not front matter'\n", undefined]
])('reads the title of %j from its front matter only', (head, title) => {
  expect(readFrontMatterTitle(head)).toBe(title);
});

test('hears a file added, renamed and removed on disk, naming the notebooks each touched', async () => {
  const {root} = opened.places!;
  const folder = await open();
  await folder.list();

  const added = hearAll(folder, ['stars.typerion.md']);
  writeFileSync(join(root, 'stars.typerion.md'), STARS);
  await added;
  expect((await folder.list()).map(({id}) => id)).toEqual(['stars.typerion.md']);

  const renamed = hearAll(folder, ['moved/stars.typerion.md', 'stars.typerion.md']);
  mkdirSync(join(root, 'moved'));
  writeFileSync(join(root, 'moved', 'stars.typerion.md'), STARS);
  rmSync(join(root, 'stars.typerion.md'));
  await renamed;
  expect((await folder.list()).map(({id}) => id)).toEqual(['moved/stars.typerion.md']);

  const removed = hearAll(folder, ['moved/stars.typerion.md']);
  rmSync(join(root, 'moved'), {recursive: true});
  await removed;
  expect(await folder.list()).toEqual([]);
});

test.each([
  '../outside.typerion.md',
  '/etc/outside.typerion.md',
  'notes/../../outside.typerion.md',
  '.git/x.typerion.md',
  'stars.md'
])('refuses %j, a path that leaves the folder or names no notebook', async id => {
  const folder = await open();
  await expect(folder.read(id)).rejects.toThrow(FolderRefusal);
  await expect(folder.create(STARS, id)).rejects.toThrow(FolderRefusal);
});

test('refuses a notebook reached through a linked folder that leads outside', async () => {
  const {root, base} = opened.places!;
  mkdirSync(join(base, 'elsewhere'));
  writeFileSync(join(base, 'elsewhere', 'secret.typerion.md'), STARS);
  symlinkSync(join(base, 'elsewhere'), join(root, 'linked'));
  const folder = await open();

  await expect(folder.read('linked/secret.typerion.md')).rejects.toThrow("isn't inside the folder");
  await expect(folder.save('linked/secret.typerion.md', 'x', 'any')).rejects.toThrow(FolderRefusal);
  expect(readFileSync(join(base, 'elsewhere', 'secret.typerion.md'), 'utf8')).toBe(STARS);
});

test('saves whole, over the version it read, leaving no temporary file and keeping the text it replaced', async () => {
  const {root} = opened.places!;
  writeFileSync(join(root, 'stars.typerion.md'), STARS);
  const folder = await open();
  const read = await folder.read('stars.typerion.md');

  const saved = await folder.save('stars.typerion.md', STARS_EDITED, read!.version);

  expect(saved).toMatchObject({kind: 'saved'});
  expect(readFileSync(join(root, 'stars.typerion.md'), 'utf8')).toBe(STARS_EDITED);
  expect(readdirSync(root)).toEqual(['stars.typerion.md']);
  expect((await folder.read('stars.typerion.md'))?.version).toBe(saved.kind === 'saved' ? saved.version : '');
  const versions = await folder.versions.list('stars.typerion.md');
  expect(versions.kind === 'ok' ? versions.value.length : 0).toBe(1);
  expect(await folder.versions.read('stars.typerion.md', '1')).toEqual({kind: 'ok', value: STARS});
});

test('meets a conflict when the file changed on disk since it was read, and writes nothing', async () => {
  const {root} = opened.places!;
  writeFileSync(join(root, 'stars.typerion.md'), STARS);
  const folder = await open();
  const read = await folder.read('stars.typerion.md');
  const outside = STARS.replace('42', '43');
  writeFileSync(join(root, 'stars.typerion.md'), outside);

  const saved = await folder.save('stars.typerion.md', BRIGHT_STARS, read!.version);

  expect(saved).toEqual({kind: 'conflict', current: expect.any(String)});
  expect(saved.kind === 'conflict' && saved.current).not.toBe(read!.version);
  expect(readFileSync(join(root, 'stars.typerion.md'), 'utf8')).toBe(outside);
});

test('keeps the text a change on disk replaced as a version from another writer', async () => {
  const {root} = opened.places!;
  writeFileSync(join(root, 'stars.typerion.md'), STARS);
  const folder = await open();
  const read = await folder.read('stars.typerion.md');
  await folder.save('stars.typerion.md', STARS_EDITED, read!.version);

  const changed = hearAll(folder, ['stars.typerion.md']);
  writeFileSync(join(root, 'stars.typerion.md'), STARS.replace('42', '44'));
  await changed;

  const versions = await folder.versions.list('stars.typerion.md');
  expect(versions.kind === 'ok' ? versions.value.at(-1) : undefined).toMatchObject({
    reason: 'other-writer',
    isOwnWork: true
  });
  const last = versions.kind === 'ok' ? versions.value.at(-1)!.id : '';
  expect(await folder.versions.read('stars.typerion.md', last)).toEqual({kind: 'ok', value: STARS_EDITED});
});

test('names a new notebook from its title, never over another file', async () => {
  const {root} = opened.places!;
  writeFileSync(join(root, 'bright-stars.typerion.md'), 'kept');
  const folder = await open();

  const created = await folder.create(BRIGHT_STARS);

  expect(created.id).toBe('bright-stars-2.typerion.md');
  expect(readFileSync(join(root, 'bright-stars.typerion.md'), 'utf8')).toBe('kept');
  await expect(folder.create(STARS, 'bright-stars.typerion.md')).rejects.toThrow('already exists');
});

test.each([
  {case: 'untitled to titled', id: 'untitled.typerion.md', before: undefined, after: 'Stars', first: 'stars'},
  {
    case: 'a numbered untitled',
    id: 'untitled-4.typerion.md',
    before: undefined,
    after: 'Stars',
    first: 'stars'
  },
  {
    case: 'titled to retitled',
    id: 'stars-3.typerion.md',
    before: 'Stars',
    after: 'Bright stars',
    first: 'bright-stars'
  },
  {case: 'retitled to none', id: 'stars.typerion.md', before: 'Stars', after: undefined, first: 'untitled'},
  {
    case: 'kept in its subfolder',
    id: 'notes/sky/stars.typerion.md',
    before: 'Stars',
    after: 'Moon',
    first: 'notes/sky/moon'
  }
])('renames a file the app named when its title changes: $case', ({id, before, after, first}) => {
  const names = listRetitledNames(id, before, after);
  expect(names[0]).toBe(`${first}.typerion.md`);
  expect(names[1]).toBe(`${first}-2.typerion.md`);
});

test.each([
  {case: 'the title is the same', id: 'stars-3.typerion.md', before: 'Stars', after: 'Stars'},
  {case: 'the person named the file', id: 'my-notes.typerion.md', before: 'Stars', after: 'Moon'},
  {case: 'a number the app never gives', id: 'stars-1.typerion.md', before: 'Stars', after: 'Moon'},
  {case: 'the name already suits the title', id: 'stars-2.typerion.md', before: 'Stars!', after: 'Stars'}
])('keeps the file’s name when $case', ({id, before, after}) => {
  expect(listRetitledNames(id, before, after)).toEqual([]);
});

test('renames the file when a save changes its title, to the next free name, with its history', async () => {
  const {root} = opened.places!;
  writeFileSync(join(root, 'untitled.typerion.md'), UNTITLED);
  writeFileSync(join(root, 'stars.typerion.md'), 'taken');
  const folder = await open();
  const read = await folder.read('untitled.typerion.md');
  const heard = hearAll(folder, ['untitled.typerion.md', 'stars-2.typerion.md']);

  const saved = await folder.save('untitled.typerion.md', STARS, read!.version, {reason: 'conflict'});

  expect(saved).toMatchObject({kind: 'saved', id: 'stars-2.typerion.md'});
  await heard;
  expect(readdirSync(root).toSorted()).toEqual(['stars-2.typerion.md', 'stars.typerion.md']);
  expect(readFileSync(join(root, 'stars.typerion.md'), 'utf8')).toBe('taken');
  expect(readFileSync(join(root, 'stars-2.typerion.md'), 'utf8')).toBe(STARS);
  expect((await folder.list()).map(({id}) => id).toSorted()).toEqual([
    'stars-2.typerion.md',
    'stars.typerion.md'
  ]);
  expect(await folder.versions.read('stars-2.typerion.md', '1')).toEqual({kind: 'ok', value: UNTITLED});
});

test('keeps a numbered name on a save that leaves the title as it was', async () => {
  const {root} = opened.places!;
  writeFileSync(join(root, 'stars-3.typerion.md'), STARS);
  const folder = await open();
  const read = await folder.read('stars-3.typerion.md');

  const saved = await folder.save('stars-3.typerion.md', STARS_EDITED, read!.version);

  expect(saved).toEqual({kind: 'saved', version: expect.any(String)});
  expect(readdirSync(root)).toEqual(['stars-3.typerion.md']);
});

test('reaches a renamed notebook by its old path, where a save keeps the conflict rules', async () => {
  const {root} = opened.places!;
  writeFileSync(join(root, 'untitled.typerion.md'), UNTITLED);
  const folder = await open();
  const read = await folder.read('untitled.typerion.md');
  const saved = await folder.save('untitled.typerion.md', STARS, read!.version);
  const version = saved.kind === 'saved' ? saved.version : '';

  expect(await folder.read('untitled.typerion.md')).toEqual({text: STARS, version});
  expect(await folder.save('untitled.typerion.md', STARS_EDITED, read!.version)).toMatchObject({
    kind: 'conflict'
  });
  expect(await folder.save('untitled.typerion.md', STARS_EDITED, version)).toMatchObject({
    kind: 'saved',
    id: 'stars.typerion.md'
  });
  expect(readFileSync(join(root, 'stars.typerion.md'), 'utf8')).toBe(STARS_EDITED);
});

test('marks only rows whose titles repeat with their paths', () => {
  const rows = [
    {id: 'stars.typerion.md', title: 'Stars', editedAt: 3},
    {id: 'moon.typerion.md', title: 'Moon', editedAt: 2},
    {id: 'notes/stars.typerion.md', title: 'Stars ', editedAt: 1}
  ];

  expect(markRepeatedTitles(rows)).toEqual([
    {...rows[0], detail: 'stars.typerion.md'},
    rows[1],
    {...rows[2], detail: 'notes/stars.typerion.md'}
  ]);
});

test('removes a notebook to the trash, unless it changed since the version the removal names', async () => {
  const {root, home} = opened.places!;
  writeFileSync(join(root, 'stars.typerion.md'), STARS);
  const folder = await open();

  expect(await folder.remove('stars.typerion.md', {over: 'an older version'})).toMatchObject({
    kind: 'changed'
  });
  expect(existsSync(join(root, 'stars.typerion.md'))).toBe(true);

  expect(await folder.remove('stars.typerion.md', {})).toEqual({kind: 'removed'});
  expect(existsSync(join(root, 'stars.typerion.md'))).toBe(false);
  expect(readFileSync(join(home, 'trash', 'Trash', 'files', 'stars.typerion.md'), 'utf8')).toBe(STARS);
});

/*
 * Helpers.
 */

/** @sideEffect Opens the test's folder, closed after the test. */
async function open(): Promise<NotebookFolder> {
  const {root, home} = opened.places!;
  opened.folder = await openNotebookFolder({
    root,
    historyRoot: join(home, 'history'),
    trash: {platform: 'linux', home, env: {XDG_DATA_HOME: join(home, 'trash')}}
  });
  return opened.folder;
}

/** Settles once the folder's changes have named every id in `expected`, however they're batched. */
function hearAll(folder: NotebookFolder, expected: readonly string[]): Promise<void> {
  const heard = new Set<string>();
  return new Promise(resolve => {
    const stop = folder.subscribe(ids => {
      for (const id of ids) {
        heard.add(id);
      }
      if (expected.every(id => heard.has(id))) {
        stop();
        resolve();
      }
    });
  });
}

function byId(first: {readonly id: string}, second: {readonly id: string}): number {
  return first.id.localeCompare(second.id);
}
