import {realpathSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

import {expect, test} from 'vitest';

import {decodeArticleAnswer, encodeArticleAnswer} from '#/lib/articleAnswer.ts';
import type {ArticleAnswer} from '#/lib/articleAnswer.ts';
import {createLibraryArticles, prepareWithCompiler} from '#/server/libraryArticle.ts';

/*
 * Constants.
 */

/** Loading the compile tools and building a notebook, on a cold machine. */
const PREPARE_TIMEOUT_MS = 60_000;

const SANDBOX_ORIGIN = 'http://examples-stars.sandbox.localhost:5381';

/*
 * Tests.
 */

test(
  "a library article crosses as text and arrives as it left, maps and front matter's dates included",
  async () => {
    const article = await createLibraryArticles({prepare: prepareWithCompiler}).read('examples', 'stars');
    if (article?.kind !== 'notebook') {
      throw new Error('The library must hold examples/stars as a notebook.');
    }
    // The format keeps a date as its text, but a value front matter holds may still be a date.
    const {notebook} = article.source;
    const frontMatter = {
      ...notebook.frontMatter,
      published: new Date(Date.UTC(2026, 10, 11)),
      tags: ['stars']
    };
    const answer: ArticleAnswer = {
      article: {...article, source: {...article.source, notebook: {...notebook, frontMatter}}},
      sandboxOrigin: SANDBOX_ORIGIN
    };

    const arrived = decodeArticleAnswer(await encodeArticleAnswer(answer));

    expect(arrived).toEqual(answer);
    expect(
      arrived.article.kind === 'notebook' && arrived.article.source.program.moduleUrlByPackage
    ).toBeInstanceOf(Map);
  },
  PREPARE_TIMEOUT_MS
);

test('the app writes its answers with the very copy of the serializer Start reads them with', () => {
  const fromApp = realpathSync(fileURLToPath(import.meta.resolve('seroval/package.json')));
  const start = createRequire(fileURLToPath(import.meta.resolve('@tanstack/react-start/package.json')));
  const startClient = createRequire(start.resolve('@tanstack/start-client-core/package.json'));
  const fromStart = realpathSync(startClient.resolve('seroval/package.json'));

  expect(fromApp).toBe(fromStart);
});
