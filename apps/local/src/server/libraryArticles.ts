import {createLibraryArticles, readBuiltArticle} from '#/server/libraryArticle.ts';

/*
 * Constants.
 */

/** The app's library articles, each read from the build the library keeps for it. */
export const libraryArticles = createLibraryArticles({prepare: readBuiltArticle});
