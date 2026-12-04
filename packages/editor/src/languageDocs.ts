/*
 * The language service describes code in Markdown: fenced signatures and prose with inline code,
 * emphasis and links. This draws that subset without parsing HTML from the text.
 */

import {typescriptLanguage} from '@codemirror/lang-javascript';
import {pythonLanguage} from '@codemirror/lang-python';
import {StreamLanguage} from '@codemirror/language';
import {lua} from '@codemirror/legacy-modes/mode/lua';
import {highlightCode} from '@lezer/highlight';
import type {Highlighter} from '@lezer/highlight';

import {EDITING_LANGUAGES} from '#/editingLanguages.ts';
import {rLanguage} from '#/rLanguage.ts';

/*
 * Types.
 */

type Inline = {
  readonly kind: 'text' | 'code' | 'emphasis' | 'strong';
  readonly text: string;
};

type DocBlock =
  | {readonly kind: 'code'; readonly text: string; readonly language: string}
  | {readonly kind: 'paragraph'; readonly inlines: readonly Inline[]};

/*
 * Constants.
 */

const FENCE = /^```(\w*)\s*$/;

const DOCUMENTATION_LANGUAGES = Object.values(EDITING_LANGUAGES).flatMap(({documentation}) =>
  documentation === undefined ? [] : [documentation]
);

const LUA_LANGUAGE = StreamLanguage.define(lua);

/**
 * Inline code, strong, emphasis and links. Underscore emphasis must stand apart from words, so names like
 * `snake_case_name` stay whole.
 */
const INLINE_PATTERN = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|(?<!\w)_([^_]+)_(?!\w)|\[([^\]]+)\]\([^)]*\)/g;

const INLINE_TAGS: Readonly<Record<Exclude<Inline['kind'], 'text'>, string>> = {
  code: 'code',
  emphasis: 'em',
  strong: 'strong'
};

/*
 * Helpers.
 */

/**
 * Markdown as a tooltip's content, its code colored as the editor colors it.
 * @sideEffect Creates DOM elements.
 */
export function renderLanguageDocs(
  markdown: string,
  highlighter: Highlighter,
  className: string
): HTMLElement {
  const root = document.createElement('div');
  root.className = className;
  root.tabIndex = 0;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Documentation');
  for (const block of computeDocBlocks(markdown)) {
    root.append(
      block.kind === 'code'
        ? renderCode(block.text, block.language, highlighter)
        : renderParagraph(block.inlines)
    );
  }
  return root;
}

/**
 * A completion's signature and documentation as one tooltip, or `undefined` when it has neither.
 * @sideEffect Creates DOM elements.
 */
export function renderCompletionDocs(
  detail: string | undefined,
  documentation: string | undefined,
  highlighter: Highlighter,
  className: string,
  language: 'typescript' | 'python' | 'lua' | 'r'
): HTMLElement | undefined {
  const signature = detail === undefined || detail === '' ? '' : `\`\`\`${language}\n${detail}\n\`\`\``;
  const markdown = [signature, documentation ?? ''].filter(part => part !== '').join('\n\n');
  return markdown === '' ? undefined : renderLanguageDocs(markdown, highlighter, className);
}

/** @sideEffect Routes a focused scroll region's Escape to its owning popup. */
export function dismissDocsOnEscape(docs: HTMLElement, dismiss: () => void): void {
  docs.addEventListener('keydown', event => {
    if (event.key !== 'Escape') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  });
}

/** The words of a docs tooltip, with its Markdown fences and marks dropped, for a live region. */
export function readPlainText(markdown: string): string {
  return markdown
    .replaceAll(/```\w*\n?/g, '')
    .replaceAll(/[`*_]/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/** Splits Markdown into code blocks and paragraphs. A blank line or a fence ends a paragraph. */
function computeDocBlocks(markdown: string): readonly DocBlock[] {
  type Pending = {
    readonly blocks: readonly DocBlock[];
    readonly prose: readonly string[];
    readonly code?: readonly string[];
    readonly language?: string;
  };

  const flushProse = (pending: Pending): readonly DocBlock[] => {
    const text = pending.prose.join('\n').trim();
    return text === ''
      ? pending.blocks
      : [...pending.blocks, {kind: 'paragraph', inlines: computeInlines(text)}];
  };

  const final = markdown.split('\n').reduce<Pending>(
    (pending, line) => {
      if (pending.code !== undefined) {
        return FENCE.test(line)
          ? {
              blocks: [
                ...pending.blocks,
                {kind: 'code', text: pending.code.join('\n'), language: pending.language ?? ''}
              ],
              prose: []
            }
          : {...pending, code: [...pending.code, line]};
      }
      const fence = FENCE.exec(line);
      if (fence !== null) {
        return {blocks: flushProse(pending), prose: [], code: [], language: fence[1] ?? ''};
      }
      if (line.trim() === '') {
        return {blocks: flushProse(pending), prose: []};
      }
      return {...pending, prose: [...pending.prose, line]};
    },
    {blocks: [], prose: []}
  );
  // An unclosed fence still shows its code.
  if (final.code !== undefined) {
    return [...final.blocks, {kind: 'code', text: final.code.join('\n'), language: final.language ?? ''}];
  }
  return flushProse(final);
}

function computeInlines(text: string): readonly Inline[] {
  const matches = [...text.matchAll(INLINE_PATTERN)];
  const pieces = matches.flatMap((match, index) => {
    const previous = matches[index - 1];
    const previousEnd = previous === undefined ? 0 : previous.index + previous[0].length;
    const before = text.slice(previousEnd, match.index);
    const [, code, strong, emphasis, underscored, link] = match;
    const inline = computeInline(code, strong, emphasis ?? underscored, link);
    return before === '' ? [inline] : [{kind: 'text' as const, text: before}, inline];
  });
  const last = matches.at(-1);
  const rest = last === undefined ? text : text.slice(last.index + last[0].length);
  return rest === '' ? pieces : [...pieces, {kind: 'text', text: rest}];
}

function computeInline(
  code: string | undefined,
  strong: string | undefined,
  emphasis: string | undefined,
  link: string | undefined
): Inline {
  if (code !== undefined) {
    return {kind: 'code', text: code};
  }
  if (strong !== undefined) {
    return {kind: 'strong', text: strong};
  }
  if (emphasis !== undefined) {
    return {kind: 'emphasis', text: emphasis};
  }
  // A link keeps its text. Its target came from a package's comments, so the tooltip doesn't follow it.
  return {kind: 'text', text: link ?? ''};
}

function renderCode(code: string, language: string, highlighter: Highlighter): HTMLElement {
  const pre = document.createElement('pre');
  const parser = readCodeParser(language);
  if (parser === undefined) {
    pre.textContent = code;
    return pre;
  }
  highlightCode(
    code,
    parser.parse(code),
    highlighter,
    (text, classes) => {
      if (classes === '') {
        pre.append(text);
        return;
      }
      const span = document.createElement('span');
      span.className = classes;
      span.textContent = text;
      pre.append(span);
    },
    () => pre.append('\n')
  );
  return pre;
}

function readCodeParser(language: string) {
  const normalized = language.toLowerCase();
  const grammar = DOCUMENTATION_LANGUAGES.find(entry =>
    entry.fenceTags.some(tag => tag === normalized)
  )?.grammar;
  switch (grammar) {
    case 'r':
      return rLanguage.parser;
    case 'python':
      return pythonLanguage.parser;
    case 'lua':
      return LUA_LANGUAGE.parser;
    case 'typescript':
      return typescriptLanguage.parser;
    case undefined:
      return undefined;
    default:
      throw new Error(`Unknown documentation grammar: ${String(grammar satisfies never)}`);
  }
}

function renderParagraph(inlines: readonly Inline[]): HTMLElement {
  const paragraph = document.createElement('p');
  for (const inline of inlines) {
    if (inline.kind === 'text') {
      paragraph.append(inline.text);
      continue;
    }
    const element = document.createElement(INLINE_TAGS[inline.kind]);
    element.textContent = inline.text;
    paragraph.append(element);
  }
  return paragraph;
}
