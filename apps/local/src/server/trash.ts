/*
 * Moves a file to the system's trash, so deleting a notebook from the app can be undone where people
 * already look for a deleted file: the Trash on macOS, the desktop trash on Linux, and the Recycle Bin on
 * Windows.
 */

import {spawn} from 'node:child_process';
import {copyFile, mkdir, rename, unlink, writeFile} from 'node:fs/promises';
import {basename, extname, join} from 'node:path';

import {NOTEBOOK_FILE_SUFFIX} from '#/schemas/notebookFolder.ts';

/*
 * Types.
 */

/** Where a platform's trash sits, from its home folder and environment. */
export type TrashPlace = {
  readonly platform: NodeJS.Platform;
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
};

/*
 * Constants.
 */

/** Names a file already in the trash takes the next free number after, as file managers do. */
const MAX_NAME_ATTEMPTS = 1000;

/** Windows' own recycle, with the path in the environment so no file name is ever read as a command. */
const RECYCLE_SCRIPT =
  'Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:TYPERION_TRASH_PATH, "OnlyErrorDialogs", "SendToRecycleBin")';

/*
 * Helpers.
 */

/**
 * Moves the file at `path` to the trash.
 * @sideEffect Moves the file, and on Linux writes its trash record.
 * @throws When the trash can't take it, leaving the file where it was.
 */
export async function moveToTrash(path: string, place: TrashPlace): Promise<void> {
  if (place.platform === 'win32') {
    await recycle(path);
    return;
  }
  if (place.platform === 'darwin') {
    await moveInto(path, join(place.home, '.Trash'));
    return;
  }
  await moveToDesktopTrash(path, place);
}

/**
 * The freedesktop.org trash, where a record beside each file says where it came from, so a file manager
 * can put it back.
 * @sideEffect Writes the record, then moves the file.
 */
async function moveToDesktopTrash(path: string, place: TrashPlace): Promise<void> {
  const dataHome = place.env['XDG_DATA_HOME'] ?? join(place.home, '.local', 'share');
  const trash = join(dataHome, 'Trash');
  await mkdir(join(trash, 'files'), {recursive: true});
  await mkdir(join(trash, 'info'), {recursive: true});
  const name = await reserveInfo(path, join(trash, 'info'));
  try {
    await moveFile(path, join(trash, 'files', name));
  } catch (error) {
    await unlink(join(trash, 'info', `${name}.trashinfo`)).catch(() => undefined);
    throw error;
  }
}

/**
 * The first free name in the trash, held by writing its record exclusively, so two deletions never
 * take one name.
 * @sideEffect Writes the record.
 */
async function reserveInfo(path: string, infoDir: string): Promise<string> {
  const record = `[Trash Info]\nPath=${encodeTrashPath(path)}\nDeletionDate=${formatDeletionDate(new Date())}\n`;
  for (const name of listCandidateNames(basename(path))) {
    try {
      await writeFile(join(infoDir, `${name}.trashinfo`), record, {flag: 'wx'});
      return name;
    } catch (error) {
      if (!checkIsExists(error)) {
        throw error;
      }
    }
  }
  throw new Error(`The trash has no free name for ${basename(path)}.`);
}

/** @sideEffect Moves the file into `dir` under its first free name. */
async function moveInto(path: string, dir: string): Promise<void> {
  await mkdir(dir, {recursive: true});
  for (const name of listCandidateNames(basename(path))) {
    const target = join(dir, name);
    try {
      await writeFile(target, '', {flag: 'wx'});
    } catch (error) {
      if (checkIsExists(error)) {
        continue;
      }
      throw error;
    }
    try {
      await moveFile(path, target);
      return;
    } catch (error) {
      await unlink(target).catch(() => undefined);
      throw error;
    }
  }
  throw new Error(`The trash has no free name for ${basename(path)}.`);
}

/**
 * Renames, or copies then removes when the trash is on another disk, which a rename can't cross.
 * @sideEffect Moves the file.
 */
async function moveFile(from: string, to: string): Promise<void> {
  try {
    await rename(from, to);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EXDEV')) {
      throw error;
    }
    await copyFile(from, to);
    await unlink(from);
  }
}

/** @sideEffect Starts PowerShell. */
function recycle(path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', RECYCLE_SCRIPT], {
      stdio: 'ignore',
      env: {...process.env, TYPERION_TRASH_PATH: path}
    });
    child.on('error', reject);
    child.on('exit', code => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`The Recycle Bin didn't take ${basename(path)}.`));
    });
  });
}

/** `name`, then `name 2`, `name 3` and on, keeping the notebook suffix last. */
function listCandidateNames(name: string): readonly string[] {
  const suffix = name.endsWith(NOTEBOOK_FILE_SUFFIX) ? NOTEBOOK_FILE_SUFFIX : extname(name);
  const stem = name.slice(0, name.length - suffix.length);
  return Array.from({length: MAX_NAME_ATTEMPTS}, (_, index) =>
    index === 0 ? name : `${stem} ${index + 1}${suffix}`
  );
}

function encodeTrashPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

/** The record's local time, as `YYYY-MM-DDThh:mm:ss`. */
function formatDeletionDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function checkIsExists(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST';
}
