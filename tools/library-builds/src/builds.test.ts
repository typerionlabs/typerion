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
