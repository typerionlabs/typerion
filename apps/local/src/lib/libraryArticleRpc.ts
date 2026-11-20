/*
 * A library address's page, read from the server, which alone prepares its article.
 */

import {createServerFn} from '@tanstack/react-start';
import {getRequest} from '@tanstack/react-start/server';
import type {LibraryPageArticle, LinkedDefinition} from '@typerionlabs/editor/app';
import type {PreviewMetaTag} from '@typerionlabs/library';
import * as v from 'valibot';

import {computeSandboxOrigin} from '#/lib/origins.ts';
import {definitionNameSchema} from '#/schemas/librarySearch.ts';

/*
 * Types.
 */

/**
 * A library address's page: its article, the sandbox its cells run in, the head tags a link to it
 * previews with, and where the article defines the name its address links to, when it links to one.
 */
export type ArticleAnswer = {
  readonly article: LibraryPageArticle;
  readonly sandboxOrigin: string;
  readonly previewMeta: readonly PreviewMetaTag[];
  readonly linked: Omit<LinkedDefinition, 'onShown'> | undefined;
};

/*
 * Schemas.
 */

const addressSchema = v.strictObject({
  workspace: v.pipe(v.string(), v.regex(/^[a-z0-9-]+$/)),
  name: v.pipe(v.string(), v.regex(/^[a-z0-9-]+$/)),
  definition: v.optional(definitionNameSchema)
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
    const appUrl = new URL(getRequest().url);
    const sandboxOrigin = computeSandboxOrigin(`${data.workspace}-${data.name}`, appUrl);
    const {computePreviewCardMeta, readLibraryPreviewCard} = await import('@typerionlabs/library');
    // The app's origin is the one the reader asked it by, which a link to the page is shared from.
    const previewMeta = computePreviewCardMeta(
      readLibraryPreviewCard({workspace: data.workspace, name: data.name, title: article.title}),
      appUrl.origin
    );
    return {article, sandboxOrigin, previewMeta, linked: await findLinked(article, data.definition)};
  });

/*
 * Helpers.
 */

/**
 * The page at `<workspace>/<name>`, or `undefined` for an address the library doesn't hold, with where
 * it defines `definition` when the address names one.
 * @throws When the library's notebook there can't be prepared, naming it.
 */
export function readLibraryArticle(address: {
  readonly workspace: string;
  readonly name: string;
  readonly definition: string | undefined;
}): Promise<ArticleAnswer | undefined> {
  return readArticle({data: address});
}

/**
 * Where a notebook article defines `name`, found here on the server, so a reader's page loads nothing
 * to find it. A constants set lists every constant at once, so it links to none.
 */
async function findLinked(
  article: LibraryPageArticle,
  name: string | undefined
): Promise<ArticleAnswer['linked']> {
  if (name === undefined || article.kind !== 'notebook') {
    return undefined;
  }
  const cells = article.reading.kind === 'read' ? article.reading.source.page.cells : [];
  const {findDefinitionPlace} = await import('@typerionlabs/editor/linked-definition');
  return {name, place: findDefinitionPlace(cells, name)};
}
