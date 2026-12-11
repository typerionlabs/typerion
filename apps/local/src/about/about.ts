import {readReaderBuild} from '@typerionlabs/editor/schemas';

import browserBuild from '#/about/about.build.json';
import folderBuild from '#/about/about.folder.build.json';
import folderText from '#/about/about.folder.typerion.md?raw';
import browserText from '#/about/about.typerion.md?raw';

/*
 * Types.
 */

/** Where the app keeps notebooks, which its Privacy paragraph must say truly. */
export type AboutStorage = 'browser' | 'folder';

/*
 * Helpers.
 */

/**
 * Reads the prose notebook's checked build before the page paints. The two notebooks differ only in the
 * Privacy paragraph, since a folder's notebooks are files and its settings alone stay in the browser.
 */
export function readAbout(storage: AboutStorage) {
  const reading =
    storage === 'folder'
      ? readReaderBuild(folderBuild, folderText)
      : readReaderBuild(browserBuild, browserText);
  if (reading.kind !== 'read') {
    throw new Error(`The About notebook needs rebuilding: ${reading.message}`);
  }
  return reading.source;
}
