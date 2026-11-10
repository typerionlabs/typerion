import type {HighlighterCore, ThemeRegistration, ThemedToken} from '@shikijs/core';

import type {ReadCodeLanguage} from '#/types/readCode.ts';
import {token} from '#styled-system/tokens/index.js';

/*
 * Constants.
 */

const THEME_NAME = 'typerion-read-code';
const THEME: ThemeRegistration = {
  name: THEME_NAME,
  fg: token.var('colors.code.text'),
  bg: token.var('colors.code.bg'),
  settings: [
    {scope: ['keyword', 'storage'], settings: {foreground: token.var('colors.syntax.keyword')}},
    {scope: ['string', 'markup.inline'], settings: {foreground: token.var('colors.syntax.string')}},
    {
      scope: ['constant.numeric', 'constant.language'],
      settings: {foreground: token.var('colors.syntax.number')}
    },
    {scope: ['comment'], settings: {foreground: token.var('colors.syntax.comment')}},
    {
      scope: [
        'entity.name.type',
        'entity.name.class',
        'entity.name.namespace',
        'support.type',
        'support.class'
      ],
      settings: {foreground: token.var('colors.syntax.type')}
    },
    {
      scope: ['entity.name.function', 'support.function'],
      settings: {foreground: token.var('colors.syntax.function')}
    },
    {
      scope: ['punctuation', 'keyword.operator'],
      settings: {foreground: token.var('colors.syntax.punctuation')}
    }
  ]
};

const LANGUAGES = {
  ts: {name: 'typescript', load: () => import('@shikijs/langs/typescript')},
  py: {name: 'python', load: () => import('@shikijs/langs/python')},
  r: {name: 'r', load: () => import('@shikijs/langs/r')},
  sql: {name: 'sql', load: () => import('@shikijs/langs/sql')},
  md: {name: 'markdown', load: () => import('@shikijs/langs/markdown')},
  data: {name: 'csv', load: () => import('@shikijs/langs/csv')},
  html: {name: 'html', load: () => import('@shikijs/langs/html')},
  css: {name: 'css', load: () => import('@shikijs/langs/css')}
} as const;

// One engine, one theme and this finite set of grammars. No cells or tokenized source stay in the cache.
const cache: {
  highlighter?: Promise<HighlighterCore>;
  languages: Partial<Record<ReadCodeLanguage, Promise<void>>>;
} = {languages: {}};

/*
 * Functions.
 */

/** Tokenizes source only after the caller's near-screen request, unless that request has retired. */
export async function highlightReadCode(
  source: string,
  language: ReadCodeLanguage,
  signal: AbortSignal
): Promise<ThemedToken[][] | undefined> {
  if (signal.aborted) {
    return undefined;
  }
  const highlighter = await loadHighlighter();
  if (signal.aborted) {
    return undefined;
  }
  const grammar = LANGUAGES[language];
  cache.languages[language] ??= highlighter.loadLanguage(grammar.load());
  await cache.languages[language];
  if (signal.aborted) {
    return undefined;
  }
  return highlighter.codeToTokensBase(source, {lang: grammar.name, theme: THEME_NAME});
}

/*
 * Helpers.
 */

function loadHighlighter(): Promise<HighlighterCore> {
  // Static imports would put the engine on the reader's initial path instead of its near-screen boundary.
  cache.highlighter ??= Promise.all([import('@shikijs/core'), import('@shikijs/engine-javascript')]).then(
    ([{createHighlighterCore}, {createJavaScriptRegexEngine}]) =>
      createHighlighterCore({engine: createJavaScriptRegexEngine(), themes: [THEME], langs: []})
  );
  return cache.highlighter;
}
