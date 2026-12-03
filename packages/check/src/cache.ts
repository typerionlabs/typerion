import {randomUUID} from 'node:crypto';
import {mkdir, readdir, rm, writeFile} from 'node:fs/promises';
import {join, posix, win32} from 'node:path';

/*
 * Constants.
 */

const WEBR_DIRECTORY = /^webr-.+$/s;

/*
 * Helpers.
 */

/** The OS's conventional cache folder, independent of environment variables. */
export function computeCacheRoot(platform: string, home: string): string {
  if (platform === 'win32') {
    return win32.join(home, 'AppData', 'Local', 'typerion-check', 'Cache');
  }
  if (platform === 'darwin') {
    return posix.join(home, 'Library', 'Caches', 'typerion-check');
  }
  return posix.join(home, '.cache', 'typerion-check');
}

/** @sideEffect Creates `root` and checks that it accepts a new file. */
export async function prepareCacheRoot(root: string): Promise<void> {
  const probe = join(root, `${randomUUID()}.part`);
  try {
    await mkdir(root, {recursive: true});
    await writeFile(probe, '', {flag: 'wx'});
  } catch (error) {
    throw new Error(`Couldn't write cache folder ${root}: ${String(error)}`);
  } finally {
    await rm(probe, {force: true}).catch(() => {});
  }
}

/** @sideEffect Removes only other `webr-*` directories. Cleanup failures leave them for a later run. */
export async function removeOldWebR(root: string, current: string): Promise<void> {
  const entries = await readdir(root, {withFileTypes: true}).catch(() => []);
  await Promise.all(
    entries
      .filter(entry => entry.isDirectory() && entry.name !== current && WEBR_DIRECTORY.test(entry.name))
      .map(entry => rm(join(root, entry.name), {recursive: true, force: true}).catch(() => {}))
  );
}
