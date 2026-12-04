import {homedir} from 'node:os';

import {checkNotebook} from '@typerionlabs/compiler/check';
import type {ImportResolver, RParserOutcome} from '@typerionlabs/compiler/check';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {createLibraryResolver} from '@typerionlabs/library';
import {GUIDE_TOPICS, readGuideTopic} from '@typerionlabs/library/guide';
import {describe, expect, it} from 'vite-plus/test';

import {computeCacheRoot} from '#/cache.ts';
import {computeWebRCacheDir, loadRParser} from '#/rParser.ts';

/*
 * Constants.
 */

/** A whole notebook file a topic shows, in a four-backtick `markdown` fence of its own. */
const EXAMPLE_FENCE = /^````markdown\n([\s\S]*?)\n````$/gm;

const NOTEBOOK_START = '---\ntyperion: 1\n';

/** A notebook's version line, which only a whole example holds on a line of its own. */
const VERSION_LINE = /^typerion: 1$/gm;

/**
 * R's parser downloads webR the first time, about 21 MB, so it parses R only with `TYPERION_CHECK_WEBR=1`.
 */
const IS_WEBR_RUN = process.env.TYPERION_CHECK_WEBR === '1';

const resolveLibrary = createLibraryResolver();

const tools = await loadCompileTools({fetch: refuseFetch});

/*
 * Tests.
 */

describe("the guide's examples", () => {
  const examples = GUIDE_TOPICS.flatMap(topic =>
    [...(readGuideTopic(topic.id) ?? '').matchAll(EXAMPLE_FENCE)].map((match, index) => ({
      name: `${topic.id} #${index + 1}`,
      source: `${match[1]}\n`
    }))
  );

  it('finds every whole notebook a topic shows, so none goes unchecked', () => {
    for (const topic of GUIDE_TOPICS) {
      const source = readGuideTopic(topic.id) ?? '';
      expect([...source.matchAll(EXAMPLE_FENCE)].length).toBe([...source.matchAll(VERSION_LINE)].length);
    }
  });

  it.each(examples)('$name is a whole notebook the checker finds nothing in', async ({source}) => {
    expect(source.startsWith(NOTEBOOK_START)).toBe(true);

    const {problems, notices} = await checkNotebook(tools, source, resolveImports, loadExampleRParser);

    expect(problems).toEqual([]);
    expect(notices).toEqual([]);
  });
});

/*
 * Helpers.
 */

/** An example imports only the library, which the checker reads in full, so nothing is left unchecked. */
async function resolveImports(specifier: string): ReturnType<ImportResolver> {
  const resolution = await resolveLibrary(specifier);
  if (resolution.kind === 'missing') {
    throw new Error(`A guide example imports ${specifier}, which the library doesn't have.`);
  }
  return resolution;
}

/**
 * @sideEffect Async I/O, with `TYPERION_CHECK_WEBR=1`:
 * may download webR into this user's cache, and starts R.
 */
async function loadExampleRParser(): Promise<RParserOutcome> {
  if (!IS_WEBR_RUN) {
    return {kind: 'skipped'};
  }
  return loadRParser({
    cacheDir: computeWebRCacheDir(computeCacheRoot(process.platform, homedir())),
    fetch,
    report: () => {}
  });
}

/** An example names no npm package, so a test never waits on the network. */
function refuseFetch(): Promise<Response> {
  return Promise.reject(
    new Error('A guide example reached for the network. Examples import no npm package.')
  );
}
