import {existsSync, readFileSync} from 'node:fs';

import {readReaderBuild} from '@typerionlabs/editor/schemas';
import {LIBRARY_NODES} from '@typerionlabs/library';
import {readLibraryBuild} from '@typerionlabs/library/builds';
import {expect, test} from 'vite-plus/test';

/*
 * Constants.
 */

const REWRITE = 'Run `bun run builds:write` in tools/library-builds, with the network.';

/*
 * Tests.
 */

test.each(LIBRARY_NODES.filter(node => node.kind === 'notebook'))(
  "the library's $workspace/$name has a build that reads against its current text",
  async ({workspace, name}) => {
    const build = await readLibraryBuild(workspace, name).catch((error: unknown) => {
      throw new Error(`${workspace}/${name} has no build. ${REWRITE}`, {cause: error});
    });
    if (build === undefined) {
      throw new Error(`${workspace}/${name} isn't a library notebook the library can read.`);
    }
    const reading = readReaderBuild(build.stored, build.text);
    expect(reading.kind, `${workspace}/${name}'s build is out of date. ${REWRITE}`).toBe('read');
  }
);

test.each(LIBRARY_NODES.filter(node => node.kind === 'notebook'))(
  "the library's $workspace/$name has a preview card in each theme, as the picture it claims to be",
  ({workspace, name}) => {
    for (const theme of ['light', 'dark']) {
      const card = new URL(
        `../../../packages/library/src/cards/${workspace}/${name}.${theme}.webp`,
        import.meta.url
      );
      const reshoot = `${workspace}/${name} has no ${theme} card. Run \`bun run cards:write\` against a served app.`;
      expect(existsSync(card), reshoot).toBe(true);
      // A WebP file opens with `RIFF`, its size, then `WEBP`.
      expect(readFileSync(card).subarray(8, 12).toString('latin1')).toBe('WEBP');
    }
  }
);
