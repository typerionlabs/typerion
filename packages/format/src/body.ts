import MarkdownIt from 'markdown-it';

import {COMPANION_ATTRIBUTE, readFenceInfo} from '#/attributes.ts';
import type {Braces} from '#/attributes.ts';
import {LOCK_CLASS, REFERENCES_CLASS} from '#/closingBlocks.ts';
import {readMarker} from '#/textCells.ts';

/*
 * Types.
 */

export type Fence = {
  readonly tag: string;
  /** The opening line's info string as written, trimmed. */
  readonly info: string;
  readonly braces: Braces;
  readonly source: string;
  /** Whether a closing fence ends it, rather than the end of the file. */
  readonly isClosed: boolean;
};

export type BodyBlock =
  | (BlockSpan & {readonly kind: 'marker'; readonly name: string; readonly braces: Braces})
  | (BlockSpan & {readonly kind: FenceKind; readonly fence: Fence})
  // Part of a text cell. A fence among it, such as a code example, is prose too.
  | (BlockSpan & {readonly kind: 'prose'; readonly fence: Fence | undefined});

/** A block's first line and the line after it, counted from 0 in the body. */
export type BlockSpan = {readonly from: number; readonly to: number};

export type FenceKind = 'cell' | 'companion' | 'references' | 'lock';

type MarkdownToken = ReturnType<InstanceType<typeof MarkdownIt>['parse']>[number];

/*
 * Constants.
 */

const markdown = new MarkdownIt('commonmark');

/*
 * Helpers.
 */

/** A fence inside a list item or a block quote is part of the prose around it. */
export function splitBody(body: string): {
  readonly blocks: readonly BodyBlock[];
  readonly lines: readonly string[];
} {
  const lines = body.split('\n');
  const blocks = markdown.parse(body, {}).flatMap(token => {
    const block = readBlock(token, lines);
    return block === undefined ? [] : [block];
  });
  return {blocks, lines};
}

function readBlock(token: MarkdownToken, lines: readonly string[]): BodyBlock | undefined {
  if (token.level !== 0 || token.map === null || token.nesting === -1) {
    return undefined;
  }
  const [from, to] = token.map;
  if (token.type === 'html_block') {
    const marker = readMarker(token.content);
    return marker === undefined
      ? {from, to, kind: 'prose', fence: undefined}
      : {from, to, kind: 'marker', ...marker};
  }
  if (token.type !== 'fence') {
    return {from, to, kind: 'prose', fence: undefined};
  }
  const {tag, braces} = readFenceInfo(token.info);
  const fence = {
    tag,
    info: token.info.trim(),
    braces,
    source: token.content.replace(/\n$/, ''),
    isClosed: checkIsFenceClosed(lines, token.markup, from, to)
  };
  const kind = readFenceKind(braces);
  return kind === undefined ? {from, to, kind: 'prose', fence} : {from, to, kind, fence};
}

function readFenceKind(braces: Braces): FenceKind | undefined {
  if (braces.id !== undefined) {
    return 'cell';
  }
  if (braces.attributes.some(([key]) => key === COMPANION_ATTRIBUTE)) {
    return 'companion';
  }
  if (braces.classes.includes(REFERENCES_CLASS)) {
    return 'references';
  }
  return braces.classes.includes(LOCK_CLASS) ? 'lock' : undefined;
}

/**
 * CommonMark lets a fence run to the end of the file. Its last line then is content, not a run of the
 * opening's character at least as long.
 */
function checkIsFenceClosed(lines: readonly string[], opening: string, from: number, to: number): boolean {
  const closing = (lines[to - 1] ?? '').trim();
  return (
    to - from >= 2 &&
    closing.startsWith(opening.charAt(0)) &&
    closing.replace(/[`~]/g, '') === '' &&
    closing.length >= opening.length
  );
}
