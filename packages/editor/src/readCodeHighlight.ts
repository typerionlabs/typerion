import type {GrammarState, HighlighterCore, RegexEngine, ThemeRegistration, ThemedToken} from '@shikijs/core';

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

/**
 * Each grammar comes precompiled, so tokenizing builds no regular expressions, which for TypeScript took a
 * phone's main thread for a third of a second. Its patterns use the `v` flag, so a browser without it
 * compiles the plain grammar instead.
 */
const LANGUAGES = {
  ts: {
    name: 'typescript',
    load: () => import('@shikijs/langs-precompiled/typescript'),
    loadPlain: () => import('@shikijs/langs/typescript')
  },
  py: {
    name: 'python',
    load: () => import('@shikijs/langs-precompiled/python'),
    loadPlain: () => import('@shikijs/langs/python')
  },
  r: {
    name: 'r',
    load: () => import('@shikijs/langs-precompiled/r'),
    loadPlain: () => import('@shikijs/langs/r')
  },
  sql: {
    name: 'sql',
    load: () => import('@shikijs/langs-precompiled/sql'),
    loadPlain: () => import('@shikijs/langs/sql')
  },
  md: {
    name: 'markdown',
    load: () => import('@shikijs/langs-precompiled/markdown'),
    loadPlain: () => import('@shikijs/langs/markdown')
  },
  data: {
    name: 'csv',
    load: () => import('@shikijs/langs-precompiled/csv'),
    loadPlain: () => import('@shikijs/langs/csv')
  },
  html: {
    name: 'html',
    load: () => import('@shikijs/langs-precompiled/html'),
    loadPlain: () => import('@shikijs/langs/html')
  },
  css: {
    name: 'css',
    load: () => import('@shikijs/langs-precompiled/css'),
    loadPlain: () => import('@shikijs/langs/css')
  }
} as const;

/**
 * How long one task tokenizes before it hands the main thread back, so a long block, or several reaching
 * the screen at once, never holds a phone's input for long. A line is the smallest step.
 */
const TASK_BUDGET_MS = 8;

/** Shiki's own line separator, which its tokens omit. */
const LINE_SEPARATOR = /\r?\n/g;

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
  cache.languages[language] ??= highlighter.loadLanguage(
    checkCanReadPrecompiled() ? grammar.load() : grammar.loadPlain()
  );
  await cache.languages[language];
  return tokenizeInTasks(highlighter, source, grammar.name, signal);
}

/*
 * Helpers.
 */

function loadHighlighter(): Promise<HighlighterCore> {
  // Static imports would put the engine on the reader's initial path instead of its near-screen boundary.
  cache.highlighter ??= Promise.all([import('@shikijs/core'), loadEngine()]).then(
    ([{createHighlighterCore}, engine]) => createHighlighterCore({engine, themes: [THEME], langs: []})
  );
  return cache.highlighter;
}

/**
 * Tokenizes line by line within a time budget per task, each line carrying on from the grammar state the
 * last one ended in, so the whole reads as one pass would.
 */
async function tokenizeInTasks(
  highlighter: HighlighterCore,
  source: string,
  lang: string,
  signal: AbortSignal
): Promise<ThemedToken[][] | undefined> {
  const lineStarts = [
    0,
    ...Array.from(source.matchAll(LINE_SEPARATOR), match => match.index + match[0].length)
  ];
  const lines: ThemedToken[][] = [];
  let grammarState: GrammarState | undefined;
  while (lines.length < lineStarts.length) {
    await yieldToMainThread();
    if (signal.aborted) {
      return undefined;
    }
    const taskStart = performance.now();
    do {
      const start = lineStarts[lines.length]!;
      const text = readLine(source, start);
      const tokenized = highlighter.codeToTokensBase(text, {lang, theme: THEME_NAME, grammarState});
      grammarState = highlighter.getLastGrammarState(tokenized);
      lines.push((tokenized[0] ?? []).map(entry => ({...entry, offset: entry.offset + start})));
    } while (lines.length < lineStarts.length && performance.now() - taskStart < TASK_BUDGET_MS);
  }
  return lines;
}

/** The line from `start`, without its separator. */
function readLine(source: string, start: number): string {
  const newline = source.indexOf('\n', start);
  if (newline === -1) {
    return source.slice(start);
  }
  return source.slice(start, source[newline - 1] === '\r' ? newline - 1 : newline);
}

/**
 * Hands the main thread back for one task. Not a timer, which a browser clamps once nested and throttles
 * to about one a second in a hidden tab, so an article opened in the background would color slowly.
 */
function yieldToMainThread(): Promise<void> {
  const {scheduler} = globalThis as {scheduler?: {yield?: () => Promise<void>}};
  if (scheduler?.yield !== undefined) {
    return scheduler.yield();
  }
  // Server-side preparation also runs in Workers, which have timers but no message channels.
  if (typeof MessageChannel === 'undefined') {
    return new Promise(resolve => {
      setTimeout(resolve);
    });
  }
  return new Promise(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(undefined);
  });
}

async function loadEngine(): Promise<RegexEngine> {
  if (checkCanReadPrecompiled()) {
    const {createJavaScriptRawEngine} = await import('@shikijs/engine-javascript/raw');
    return createJavaScriptRawEngine();
  }
  const {createJavaScriptRegexEngine} = await import('@shikijs/engine-javascript');
  return createJavaScriptRegexEngine();
}

/** Whether this browser parses the `v` flag the precompiled grammars' patterns carry. */
function checkCanReadPrecompiled(): boolean {
  try {
    void new RegExp('', 'v');
    return true;
  } catch {
    return false;
  }
}
