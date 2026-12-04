import {readReaderBuild} from '@typerionlabs/editor/schemas';

import build from '#/about/about.build.json';
import text from '#/about/about.typerion.md?raw';

/** Reads the prose notebook's checked build before the page paints. */
export function readAbout() {
  const reading = readReaderBuild(build, text);
  if (reading.kind !== 'read') {
    throw new Error(`The About notebook needs rebuilding: ${reading.message}`);
  }
  return reading.source;
}
