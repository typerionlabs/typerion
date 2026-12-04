import type * as precompiledTypeScriptGrammar from '@shikijs/langs-precompiled/typescript';
import type * as typeScriptGrammar from '@shikijs/langs/typescript';
import {LANGUAGES} from '@typerionlabs/format/languages';

import type {CellEditorLanguage} from '#/cellEditorView.ts';
import type {SymbolActions} from '#/languageFeatures.ts';
import type {CompletionSourceMode} from '#/types/language.ts';

/*
 * Types.
 */

type HighlightGrammar = {
  readonly name: string;
  readonly fenceTags: readonly string[];
  readonly load: () => Promise<typeof typeScriptGrammar>;
  /** Some grammars use backreferences that precompiled grammars erase. */
  readonly loadPrecompiled: (() => Promise<typeof precompiledTypeScriptGrammar>) | undefined;
};

type EditingLanguage = {
  readonly grammar:
    | 'typescript'
    | 'python'
    | 'lua'
    | 'r'
    | 'markdown'
    | 'bibtex'
    | 'html'
    | 'css'
    | undefined;
  readonly documentation:
    | {readonly grammar: 'typescript' | 'python' | 'lua' | 'r'; readonly fenceTags: readonly string[]}
    | undefined;
  readonly completion: CompletionSourceMode | 'sql' | 'bibtex' | undefined;
  readonly actions: SymbolActions;
  readonly starter: 'imports' | 'query' | 'data' | undefined;
  readonly prompt: string | undefined;
  readonly editorLabel: 'source' | 'sources' | 'html-shell' | 'css-shell';
  /** The example stays behind the live editor’s loading boundary. */
  readonly firstExample: 'typescript-slider' | 'python-slider' | 'lua-slider' | 'r-slider' | undefined;
  readonly canRunAndAdvance: true | undefined;
  readonly shouldDeferRecordedEngine: true | undefined;
  readonly canStopReader: true | undefined;
  readonly preloader: 'python' | undefined;
  readonly canAddView: true | undefined;
  readonly hasLineNumbers: boolean;
  readonly shouldWrap: boolean;
  readonly highlight: HighlightGrammar | undefined;
};

/*
 * Constants.
 */

/** Shared by the stand-in and live editor so loading keeps the same instruction. */
const CODE_PROMPT = 'Type code, then press Run.';

const JAVASCRIPT_FENCES = [...LANGUAGES.ts.fenceTags, 'js', 'javascript'];

/** Grammar identifiers keep CodeMirror behind the editor's existing on-demand boundary. */
export const EDITING_LANGUAGES = {
  ts: {
    editorLabel: 'source',
    firstExample: 'typescript-slider',
    shouldDeferRecordedEngine: undefined,
    canStopReader: undefined,
    preloader: undefined,
    canAddView: true,
    grammar: 'typescript',
    documentation: {grammar: 'typescript', fenceTags: ['', ...JAVASCRIPT_FENCES]},
    completion: 'typescript',
    actions: 'symbols',
    starter: 'imports',
    prompt: CODE_PROMPT,
    canRunAndAdvance: true,
    hasLineNumbers: true,
    shouldWrap: false,
    highlight: {
      name: 'typescript',
      fenceTags: JAVASCRIPT_FENCES,
      load: () => import('@shikijs/langs/typescript'),
      loadPrecompiled: () => import('@shikijs/langs-precompiled/typescript')
    }
  },
  py: {
    editorLabel: 'source',
    firstExample: 'python-slider',
    shouldDeferRecordedEngine: true,
    canStopReader: true,
    preloader: 'python',
    canAddView: undefined,
    grammar: 'python',
    documentation: {grammar: 'python', fenceTags: LANGUAGES.py.fenceTags},
    completion: 'python',
    actions: 'symbols',
    starter: 'imports',
    prompt: CODE_PROMPT,
    canRunAndAdvance: true,
    hasLineNumbers: true,
    shouldWrap: false,
    highlight: {
      name: 'python',
      fenceTags: LANGUAGES.py.fenceTags,
      load: () => import('@shikijs/langs/python'),
      loadPrecompiled: undefined
    }
  },
  lua: {
    editorLabel: 'source',
    firstExample: 'lua-slider',
    shouldDeferRecordedEngine: true,
    canStopReader: true,
    preloader: undefined,
    canAddView: undefined,
    grammar: 'lua',
    documentation: {grammar: 'lua', fenceTags: LANGUAGES.lua.fenceTags},
    completion: 'lua',
    actions: 'symbols',
    starter: 'imports',
    prompt: CODE_PROMPT,
    canRunAndAdvance: true,
    hasLineNumbers: true,
    shouldWrap: false,
    highlight: {
      name: 'lua',
      fenceTags: LANGUAGES.lua.fenceTags,
      load: () => import('@shikijs/langs/lua'),
      loadPrecompiled: undefined
    }
  },
  r: {
    editorLabel: 'source',
    firstExample: 'r-slider',
    shouldDeferRecordedEngine: undefined,
    canStopReader: undefined,
    preloader: undefined,
    canAddView: undefined,
    grammar: 'r',
    documentation: {grammar: 'r', fenceTags: LANGUAGES.r.fenceTags},
    completion: 'r',
    actions: 'definition',
    starter: undefined,
    prompt: CODE_PROMPT,
    canRunAndAdvance: true,
    hasLineNumbers: true,
    shouldWrap: false,
    highlight: {
      name: 'r',
      fenceTags: LANGUAGES.r.fenceTags,
      load: () => import('@shikijs/langs/r'),
      loadPrecompiled: () => import('@shikijs/langs-precompiled/r')
    }
  },
  sql: {
    editorLabel: 'source',
    firstExample: undefined,
    shouldDeferRecordedEngine: true,
    canStopReader: undefined,
    preloader: undefined,
    canAddView: undefined,
    grammar: undefined,
    documentation: undefined,
    completion: 'sql',
    actions: 'symbols',
    starter: 'query',
    prompt: CODE_PROMPT,
    canRunAndAdvance: true,
    hasLineNumbers: true,
    shouldWrap: false,
    highlight: {
      name: 'sql',
      fenceTags: LANGUAGES.sql.fenceTags,
      load: () => import('@shikijs/langs/sql'),
      loadPrecompiled: () => import('@shikijs/langs-precompiled/sql')
    }
  },
  md: {
    editorLabel: 'source',
    firstExample: undefined,
    shouldDeferRecordedEngine: undefined,
    canStopReader: undefined,
    preloader: undefined,
    canAddView: undefined,
    grammar: 'markdown',
    documentation: undefined,
    completion: 'markdown',
    actions: 'symbols',
    starter: undefined,
    prompt: undefined,
    canRunAndAdvance: undefined,
    hasLineNumbers: false,
    shouldWrap: true,
    highlight: {
      name: 'markdown',
      fenceTags: ['md', 'markdown'],
      load: () => import('@shikijs/langs/markdown'),
      loadPrecompiled: undefined
    }
  },
  data: {
    editorLabel: 'source',
    firstExample: undefined,
    shouldDeferRecordedEngine: undefined,
    canStopReader: undefined,
    preloader: undefined,
    canAddView: undefined,
    grammar: undefined,
    documentation: undefined,
    completion: undefined,
    actions: 'docs-only',
    starter: 'data',
    prompt: undefined,
    canRunAndAdvance: undefined,
    hasLineNumbers: true,
    shouldWrap: false,
    highlight: {
      name: 'csv',
      fenceTags: LANGUAGES.data.fenceTags,
      load: () => import('@shikijs/langs/csv'),
      loadPrecompiled: () => import('@shikijs/langs-precompiled/csv')
    }
  },
  bibtex: {
    editorLabel: 'sources',
    firstExample: undefined,
    shouldDeferRecordedEngine: undefined,
    canStopReader: undefined,
    preloader: undefined,
    canAddView: undefined,
    grammar: 'bibtex',
    documentation: undefined,
    completion: 'bibtex',
    actions: 'docs-only',
    starter: undefined,
    prompt: undefined,
    canRunAndAdvance: undefined,
    hasLineNumbers: true,
    shouldWrap: true,
    highlight: undefined
  },
  html: {
    editorLabel: 'html-shell',
    firstExample: undefined,
    shouldDeferRecordedEngine: undefined,
    canStopReader: undefined,
    preloader: undefined,
    canAddView: undefined,
    grammar: 'html',
    documentation: undefined,
    completion: undefined,
    actions: 'docs-only',
    starter: undefined,
    prompt: undefined,
    canRunAndAdvance: undefined,
    hasLineNumbers: true,
    shouldWrap: false,
    highlight: {
      name: 'html',
      fenceTags: ['html'],
      load: () => import('@shikijs/langs/html'),
      loadPrecompiled: () => import('@shikijs/langs-precompiled/html')
    }
  },
  css: {
    editorLabel: 'css-shell',
    firstExample: undefined,
    shouldDeferRecordedEngine: undefined,
    canStopReader: undefined,
    preloader: undefined,
    canAddView: undefined,
    grammar: 'css',
    documentation: undefined,
    completion: undefined,
    actions: 'docs-only',
    starter: undefined,
    prompt: undefined,
    canRunAndAdvance: undefined,
    hasLineNumbers: true,
    shouldWrap: false,
    highlight: {
      name: 'css',
      fenceTags: ['css'],
      load: () => import('@shikijs/langs/css'),
      loadPrecompiled: () => import('@shikijs/langs-precompiled/css')
    }
  }
} as const satisfies Readonly<Record<CellEditorLanguage, EditingLanguage>>;
