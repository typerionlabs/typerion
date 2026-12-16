import {stat} from 'node:fs/promises';

/*
 * Helpers.
 */

/** Whether `path` is an existing folder. A missing path or a file is not. */
export async function checkIsFolder(path: string): Promise<boolean> {
  const found = await stat(path).catch(() => undefined);
  return found?.isDirectory() === true;
}

/** The single line said when the folder a person named isn't there. */
export function computeMissingFolderMessage(path: string): string {
  return `Folder not found: ${path}`;
}
