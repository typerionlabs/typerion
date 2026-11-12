import {createLibraryArticles, prepareWithCompiler} from '#/server/libraryArticle.ts';

/*
 * Constants.
 */

/** The app's library articles, compiled on this machine the first time each is read. */
export const libraryArticles = createLibraryArticles({prepare: prepareWithCompiler});
