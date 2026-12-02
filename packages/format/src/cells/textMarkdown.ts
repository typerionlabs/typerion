import MarkdownIt from 'markdown-it';
import type {MarkdownIt as MarkdownParser, StateBlock, StateInline, Token} from 'markdown-it';

import {findNoteDefinitionEnd, matchNoteDefinition} from '#/cells/textNotes.ts';
import {escapeHtml} from '#/textHtml.ts';

/*
 * Types.
 */

export type TextCodeBlock = {
  readonly from: number;
  readonly to: number;
  readonly diagram?: {
    readonly language: 'mermaid' | 'dot';
    readonly bodyFrom: number;
    readonly bodyTo: number;
  };
};

export type ReadInlineEnd = (index: number) => number | undefined;

type ReachabilityCursor = {index: number; blockIndex: number; isCodeSpan: boolean};

type TextBlockBoundary = 'code' | 'note';

type TextBlockContext = {
  readonly source: string;
  readonly lineStarts: readonly number[];
  readonly codeBlocks: readonly TextCodeBlock[];
  readonly collectCodeBlocks: () => void;
  readonly confirmThrough: (offset: number, boundary: TextBlockBoundary) => boolean;
  readonly probeReachability: (offset: number, boundary: TextBlockBoundary) => boolean;
};

/*
 * Constants.
 */

const FENCE_BOUNDARY_LINES = 2;
const markdown = createTextMarkdown();
for (const ruleName of ['code', 'fence'] as const) {
  installReachableCodeRule(ruleName);
}
markdown.block.ruler.before('table', 'typerion_note', readStaticNote, {
  alt: ['paragraph', 'reference', 'blockquote', 'list']
});
const nativeSetextHeading = markdown.block.ruler.__rules__.find(rule => rule.name === 'lheading')?.fn;
if (nativeSetextHeading === undefined) {
  throw new Error('MarkdownIt is missing its native setext-heading rule.');
}
markdown.block.ruler.at('lheading', (state, startLine, endLine, silent) => {
  const tokenFrom = state.tokens.length;
  if (!nativeSetextHeading(state, startLine, endLine, silent)) {
    return false;
  }
  return readSetextNoteBoundary(state, startLine, tokenFrom);
});
markdown.block.ruler.after('lheading', 'typerion_lazy_note_boundary', readLazyNoteBoundary);

/*
 * Helpers.
 */

/** Shares Markdown options between canonical block context and rich rendering. */
export function createTextMarkdown(): MarkdownParser {
  const parser = new MarkdownIt({html: false, linkify: true, typographer: true});
  parser.inline.ruler.before('html_inline', 'keyboard_key', readKeyboardKey);
  parser.renderer.rules.keyboard_key = (tokens, index) => {
    const key = tokens[index]!.content;
    const modifier = key === 'Mod' ? ' data-key="Mod"' : '';
    return `<kbd${modifier}>${escapeHtml(key)}</kbd>`;
  };
  return parser;
}

export function readTextCodeBlocks(source: string, readInlineEnd: ReadInlineEnd): readonly TextCodeBlock[] {
  const lineStarts = computeTextLineStarts(source);
  const tokens: Token[] = [];
  const normalized = source.replace(/\r\n?|\0/g, character => (character === '\0' ? '\ufffd' : '\n'));
  const context = createTextBlockContext(source, lineStarts, tokens, readInlineEnd);
  markdown.block.parse(normalized, markdown, context, tokens);
  context.collectCodeBlocks();
  return context.codeBlocks;
}

/**
 * A literal key is the only HTML-shaped prose notation. Attributes and nested markup remain text.
 * @sideEffect Advances Markdown's inline parser and emits its key token.
 */
function readKeyboardKey(state: StateInline, isSilent: boolean): boolean {
  if (!state.src.startsWith('<kbd>', state.pos)) {
    return false;
  }
  const match = /^<kbd>([^<>\r\n]+)<\/kbd>/u.exec(state.src.slice(state.pos));
  if (match === null) {
    return false;
  }
  if (!isSilent) {
    const token = state.push('keyboard_key', 'kbd', 0);
    token.content = match[1]!;
  }
  state.pos += match[0].length;
  return true;
}

/** @sideEffect Installs guards so multiline JavaScript owns its Markdown-looking lines. */
function installReachableCodeRule(ruleName: 'code' | 'fence'): void {
  const rule = markdown.block.ruler.__rules__.find(candidate => candidate.name === ruleName);
  if (rule === undefined) {
    throw new Error(`MarkdownIt is missing its native ${ruleName} rule.`);
  }
  const {fn, alt} = rule;
  markdown.block.ruler.at(
    ruleName,
    (state, startLine, endLine, silent) => {
      const context = state.env as TextBlockContext;
      const from = context.lineStarts[startLine];
      if (from === undefined) {
        throw new Error('A Markdown code block starts outside its source.');
      }
      const canStart = silent
        ? context.probeReachability(from, 'code')
        : context.confirmThrough(from, 'code');
      return canStart && fn(state, startLine, endLine, silent);
    },
    {alt}
  );
}

function computeTextLineStarts(source: string): readonly number[] {
  const lineStarts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '\r') {
      if (source[index + 1] === '\n') {
        index += 1;
      }
      lineStarts.push(index + 1);
    } else if (source[index] === '\n') {
      lineStarts.push(index + 1);
    }
  }
  return lineStarts;
}

/** The separate note scanner owns these bodies; their fences cannot change outer Markdown context. */
function readStaticNote(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  // Preserve the shared grammar on original source, not Markdown's normalized or container-adjusted text.
  const context = state.env as TextBlockContext;
  const {source, lineStarts} = context;
  const from = lineStarts[startLine];
  if (from === undefined) {
    return false;
  }
  // This first native block rule can confirm the preceding prefix, not the current rule's lookahead.
  const reached = silent ? undefined : context.confirmThrough(from, 'note');
  // Quote pre-scans have not parsed their child code yet. Actual prose handles lazy root boundaries.
  if ((silent && state.parentType === 'blockquote') || matchNoteDefinition(source, from) === null) {
    return false;
  }
  if (silent) {
    return context.probeReachability(from, 'note');
  }
  if (!reached) {
    return false;
  }
  return consumeStaticNote(state, context, startLine, endLine, from);
}

function consumeStaticNote(
  state: StateBlock,
  context: TextBlockContext,
  startLine: number,
  endLine: number,
  from: number
): boolean {
  const {source, lineStarts} = context;
  const to = findNoteDefinitionEnd(source, from);
  if (to === undefined) {
    return false;
  }
  let nextLine = startLine + 1;
  while (nextLine < endLine && lineStarts[nextLine] < to) {
    nextLine += 1;
  }
  state.line = nextLine;
  context.confirmThrough(to, 'note');
  return true;
}

function readLazyNoteBoundary(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean
): boolean {
  if (silent || state.level === 0) {
    return false;
  }
  const previousParentType = state.parentType;
  state.parentType = 'paragraph';
  try {
    const nextLine = findLazyNoteLine(state, startLine, endLine);
    if (nextLine === undefined) {
      return false;
    }
    state.line = nextLine;
    return true;
  } finally {
    state.parentType = previousParentType;
  }
}

function findLazyNoteLine(state: StateBlock, startLine: number, endLine: number): number | undefined {
  const terminators = state.md.block.ruler.getRules('paragraph');
  for (let nextLine = startLine + 1; nextLine < endLine && !state.isEmpty(nextLine); nextLine += 1) {
    if (state.sCount[nextLine] - state.blkIndent > 3) {
      continue;
    }
    if (state.sCount[nextLine] < 0) {
      // Native paragraphs otherwise skip lazy quote lines before asking their terminators.
      if (readStaticNote(state, nextLine, endLine, true)) {
        return nextLine;
      }
      continue;
    }
    if (parseHasParagraphTerminator(state, nextLine, endLine, terminators)) {
      return undefined;
    }
  }
  return undefined;
}

function parseHasParagraphTerminator(
  state: StateBlock,
  line: number,
  endLine: number,
  terminators: readonly ((state: StateBlock, line: number, endLine: number, silent: boolean) => boolean)[]
): boolean {
  for (const rule of terminators) {
    if (rule(state, line, endLine, true)) {
      return true;
    }
  }
  return false;
}

function readSetextNoteBoundary(state: StateBlock, startLine: number, tokenFrom: number): boolean {
  if (state.level === 0) {
    return true;
  }
  const {source, lineStarts} = state.env as TextBlockContext;
  let hasLazyNote = false;
  for (let line = startLine + 1; line < state.line; line += 1) {
    const from = lineStarts[line];
    if (state.sCount[line] < 0 && from !== undefined && matchNoteDefinition(source, from) !== null) {
      hasLazyNote = true;
      break;
    }
  }
  if (!hasLazyNote) {
    return true;
  }
  // Probe only the native heading's classified prose; its tentative tokens must not enter the cursor.
  const headingEnd = state.line;
  const headingTokens = state.tokens.splice(tokenFrom);
  state.line = startLine;
  if (readLazyNoteBoundary(state, startLine, headingEnd, false)) {
    return true;
  }
  state.tokens.push(...headingTokens);
  state.line = headingEnd;
  return true;
}

function createTextBlockContext(
  source: string,
  lineStarts: readonly number[],
  tokens: readonly Token[],
  readInlineEnd: ReadInlineEnd
): TextBlockContext {
  const codeBlocks: TextCodeBlock[] = [];
  let tokenIndex = 0;
  const committed: ReachabilityCursor = {index: 0, blockIndex: 0, isCodeSpan: false};
  const provisional: ReachabilityCursor = {index: 0, blockIndex: 0, isCodeSpan: false};
  const resetProvisional = (): void => {
    provisional.index = committed.index;
    provisional.blockIndex = committed.blockIndex;
    provisional.isCodeSpan = committed.isCodeSpan;
  };
  const collectCodeBlocks = (): void => {
    const previousBlockCount = codeBlocks.length;
    while (tokenIndex < tokens.length) {
      const token = tokens[tokenIndex];
      tokenIndex += 1;
      if (token !== undefined && (token.type === 'fence' || token.type === 'code_block')) {
        codeBlocks.push(readTextCodeBlock(source, lineStarts, token));
      }
    }
    if (codeBlocks.length !== previousBlockCount) {
      resetProvisional();
    }
  };
  const advance = (cursor: ReachabilityCursor, offset: number, boundary: TextBlockBoundary): boolean => {
    while (true) {
      const block = codeBlocks[cursor.blockIndex];
      if (block !== undefined && block.from <= cursor.index) {
        cursor.blockIndex += 1;
        cursor.index = Math.max(cursor.index, block.to);
        cursor.isCodeSpan = false;
        continue;
      }
      if (cursor.index >= offset) {
        // Native code blocks outrank Markdown code-span lookahead, unlike live JavaScript spans.
        return cursor.index === offset || (boundary === 'code' && cursor.isCodeSpan);
      }
      advanceInlineCursor(source, cursor, readInlineEnd);
    }
  };
  const confirmThrough = (offset: number, boundary: TextBlockBoundary): boolean => {
    collectCodeBlocks();
    const reached = advance(committed, offset, boundary);
    // Without new code ownership both cursors follow the same path; keep useful forward probes.
    if (provisional.index < committed.index || provisional.blockIndex < committed.blockIndex) {
      resetProvisional();
    }
    return reached;
  };
  const probeReachability = (offset: number, boundary: TextBlockBoundary): boolean => {
    collectCodeBlocks();
    return advance(provisional, offset, boundary);
  };
  return {source, lineStarts, codeBlocks, collectCodeBlocks, confirmThrough, probeReachability};
}

/** @sideEffect Records inline ownership so code blocks and notes retain their distinct precedence. */
function advanceInlineCursor(source: string, cursor: ReachabilityCursor, readInlineEnd: ReadInlineEnd): void {
  const noteEnd =
    cursor.index === 0 || source[cursor.index - 1] === '\n'
      ? findNoteDefinitionEnd(source, cursor.index)
      : undefined;
  const inlineEnd = noteEnd === undefined ? readInlineEnd(cursor.index) : undefined;
  cursor.isCodeSpan = inlineEnd !== undefined && source[cursor.index] === '`';
  cursor.index = noteEnd ?? inlineEnd ?? cursor.index + 1;
}

function readTextCodeBlock(source: string, lineStarts: readonly number[], token: Token): TextCodeBlock {
  const map = readCodeBlockMap(token, lineStarts.length);
  const from = lineStarts[map[0]];
  const to = lineStarts[map[1]] ?? source.length;
  if (from === undefined) {
    throw new Error('A Markdown code block starts outside its source.');
  }
  const language = readDiagramLanguage(token);
  if (language === undefined) {
    return {from, to};
  }
  const bodyFrom = lineStarts[map[0] + 1] ?? source.length;
  const bodyTo = readDiagramBodyEnd(source, lineStarts, token, map, to);
  return {from, to: Math.max(to, bodyTo), diagram: {language, bodyFrom, bodyTo}};
}

function readCodeBlockMap(token: Token, lineCount: number): readonly [number, number] {
  if (token.map === null || token.map[1] > lineCount) {
    throw new Error('A Markdown code block is missing its source line map.');
  }
  return token.map;
}

function readDiagramLanguage(token: Token): 'mermaid' | 'dot' | undefined {
  if (token.type !== 'fence' || token.level !== 0 || token.markup[0] !== '`') {
    return undefined;
  }
  const language = token.info.trim().split(/\s/, 1)[0];
  return language === 'mermaid' || language === 'dot' ? language : undefined;
}

function readDiagramBodyEnd(
  source: string,
  lineStarts: readonly number[],
  token: Token,
  map: readonly [number, number],
  to: number
): number {
  // Native fence content excludes its closer; count lines without re-parsing fence syntax.
  const bodyLineCount = countContentLines(token.content);
  const lastLineFrom = lineStarts[map[1] - 1];
  if (lastLineFrom === undefined) {
    throw new Error('A Markdown fence ends outside its source.');
  }
  // Native indentation removal can omit a blank EOF line from both content and its source map.
  const hasCloser =
    map[1] - map[0] === bodyLineCount + FENCE_BOUNDARY_LINES &&
    !parseIsBlankSourceLine(source, lastLineFrom, to);
  let bodyTo = hasCloser ? lastLineFrom : to;
  if (!hasCloser && to < source.length && parseIsBlankSourceLine(source, to, source.length)) {
    bodyTo = source.length;
  }
  return bodyTo;
}

function countContentLines(content: string): number {
  let count = 0;
  for (let index = 0; index < content.length; index += 1) {
    if (content[index] === '\n') {
      count += 1;
    }
  }
  return content.length !== 0 && !content.endsWith('\n') ? count + 1 : count;
}

function parseIsBlankSourceLine(source: string, from: number, to: number): boolean {
  for (let index = from; index < to; index += 1) {
    const character = source[index];
    if (character !== ' ' && character !== '\t' && character !== '\r' && character !== '\n') {
      return false;
    }
  }
  return true;
}
