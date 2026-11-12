/*
 * A library address's page as it crosses from the server: its article, written as text by the serializer
 * Start uses for its own answers. It exists because the format types front matter as `unknown`, which
 * Start's type check refuses, and goes once front matter is typed as the plain values it holds.
 */

import {fromCrossJSON, toCrossJSONAsync} from 'seroval';

import type {LibraryArticle} from '#/server/libraryArticle.ts';

/*
 * Types.
 */

/** A library address's page: its article, and the sandbox its cells run in. */
export type ArticleAnswer = {readonly article: LibraryArticle; readonly sandboxOrigin: string};

/*
 * Helpers.
 */

/**
 * An answer as text, written by the serializer Start uses for its own answers, which carries a reader's
 * maps and its front matter's dates. Start's type check can't follow a reader's unions, so the article
 * crosses as this text instead.
 */
export async function encodeArticleAnswer(answer: ArticleAnswer): Promise<string> {
  return JSON.stringify(await toCrossJSONAsync(answer, {refs: new Map()}));
}

/** The answer `encodeArticleAnswer` wrote. */
export function decodeArticleAnswer(encoded: string): ArticleAnswer {
  // Written by `encodeArticleAnswer` on this app's own server, never by a reader.
  return fromCrossJSON(JSON.parse(encoded), {refs: new Map()}) as ArticleAnswer;
}
