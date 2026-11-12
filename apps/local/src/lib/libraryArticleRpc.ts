/*
 * A library address's page, read from the server, which alone prepares its article.
 */

import {createServerFn} from '@tanstack/react-start';
import {getRequest} from '@tanstack/react-start/server';
import type {LibraryPageArticle} from '@typerionlabs/editor/app';
import * as v from 'valibot';

import {computeSandboxOrigin} from '#/lib/origins.ts';

/*
 * Types.
 */

/** A library address's page: its article, and the sandbox its cells run in. */
export type ArticleAnswer = {readonly article: LibraryPageArticle; readonly sandboxOrigin: string};

/*
 * Schemas.
 */

const addressSchema = v.strictObject({
  workspace: v.pipe(v.string(), v.regex(/^[a-z0-9-]+$/)),
  name: v.pipe(v.string(), v.regex(/^[a-z0-9-]+$/))
});

/*
 * Constants.
 */

/**
 * The library's article at `<workspace>/<name>`, prepared on the server as plain data, or `undefined`
 * for an address the library doesn't hold. Its preparation is imported only
 * here, on the server, so none of it reaches a reader's page.
 */
const readArticle = createServerFn({method: 'GET'})
  // An address no library node could have is simply not one the library holds.
  .validator((input: unknown) => {
    const parsed = v.safeParse(addressSchema, input);
    return parsed.success ? parsed.output : undefined;
  })
  .handler(async ({data}): Promise<ArticleAnswer | undefined> => {
    if (data === undefined) {
      return undefined;
    }
    const {libraryArticles} = await import('#/server/libraryArticles.ts');
    const article = await libraryArticles.read(data.workspace, data.name);
    if (article === undefined) {
      return undefined;
    }
    const sandboxOrigin = computeSandboxOrigin(`${data.workspace}-${data.name}`, new URL(getRequest().url));
    return {article, sandboxOrigin};
  });

/*
 * Helpers.
 */

/**
 * The page at `<workspace>/<name>`, or `undefined` for an address the library doesn't hold.
 * @throws When the library's notebook there can't be prepared, naming it.
 */
export function readLibraryArticle(address: {
  readonly workspace: string;
  readonly name: string;
}): Promise<ArticleAnswer | undefined> {
  return readArticle({data: address});
}
