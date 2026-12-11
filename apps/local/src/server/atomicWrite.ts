import {randomBytes} from 'node:crypto';
import {rename, unlink, writeFile} from 'node:fs/promises';
import {basename, dirname, join} from 'node:path';

/*
 * Constants.
 */

const TEMP_NAME_BYTES = 6;

/*
 * Helpers.
 */

/**
 * Writes `path` whole or not at all: to a hidden temporary file beside it, then renamed over it, so a
 * reader or a crash never meets half a file. The rename stays in one folder, so it can't cross disks.
 * `mode` gives the new file the permissions of the one it replaces.
 * @sideEffect Writes the file.
 */
export async function writeFileAtomic(path: string, text: string, mode?: number): Promise<void> {
  const temp = join(dirname(path), `.${basename(path)}.${randomBytes(TEMP_NAME_BYTES).toString('hex')}.tmp`);
  await writeFile(temp, text, {flag: 'wx', mode});
  try {
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}
