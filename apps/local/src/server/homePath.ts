import {posix, win32} from 'node:path';

/*
 * Constants.
 */

const HOME_MARK = '~';

/*
 * Helpers.
 */

/**
 * `path` with the home folder written as `~`, so the page never learns the home folder's address, or
 * `path` as it is when it sits outside the home folder.
 */
export function computeHomePath(path: string, home: string, platform: NodeJS.Platform): string {
  const flavor = platform === 'win32' ? win32 : posix;
  const relative = flavor.relative(home, path);
  if (relative === '') {
    return HOME_MARK;
  }
  const isOutside = relative.startsWith('..') || flavor.isAbsolute(relative);
  return isOutside ? path : `${HOME_MARK}${flavor.sep}${relative}`;
}
