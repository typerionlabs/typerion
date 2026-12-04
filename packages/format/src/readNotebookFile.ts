import {claimCellName, COMPANION_ATTRIBUTE, findAttribute} from '#/attributes.ts';
import {splitBody} from '#/body.ts';
import type {BodyBlock, Fence} from '#/body.ts';
import {readLock} from '#/closingBlocks.ts';
import {checkIsCellTag, readCellLanguage, readCodeCell} from '#/codeCells.ts';
import {decodeDataFileSource, mapDataSourcePoint} from '#/dataFileSource.ts';
import type {DataSourceMapping} from '#/dataFileSource.ts';
import {readFrontMatter} from '#/frontMatter.ts';
import {LANGUAGES} from '#/languages.ts';
import {NotebookFileError} from '#/problems.ts';
import type {NotebookError, NotebookWarning} from '#/problems.ts';
import {
  computeTextSource,
  computeUnmarkedTextName,
  readMarkerFields,
  UNMARKED_TEXT_FIELDS
} from '#/textCells.ts';
import type {TextCellFields} from '#/textCells.ts';
import type {Cell, Lock, Notebook} from '#/types/notebook.ts';
import type {SourceRange} from '#/types/source.ts';

/*
 * Types.
 */

/**
 * A readable file's notebook, its warnings, and where each cell sits in the file. Or the one error that
 * stopped the read.
 */
export type NotebookFileRead =
  | {
      readonly notebook: Notebook;
      readonly problems: readonly NotebookWarning[];
      readonly positions: readonly CellPosition[];
    }
  | {
      readonly notebook: undefined;
      readonly problems: readonly [NotebookError];
      readonly positions: undefined;
    };

/** A cell's physical file start and optional mapping from decoded CSV header positions. */
export type CellPosition = {
  readonly name: string;
  /** The line of the cell's fence or marker, or of its first block for prose with no marker. */
  readonly line: number;
  /** The line the cell's source starts on. */
  readonly sourceLine: number;
  readonly sourceMapping?: DataSourceMapping;
};

type BodyRead = {
  readonly cells: readonly Cell[];
  readonly positions: readonly CellPosition[];
  readonly references: string;
  readonly lock: Lock;
  readonly warnings: readonly NotebookWarning[];
};

type BodyWalk = {
  readonly lines: readonly string[];
  readonly bodyOffset: number;
  readonly explicitNames: ReadonlySet<string>;
  readonly names: Set<string>;
  readonly cells: Cell[];
  readonly positions: CellPosition[];
  readonly warnings: NotebookWarning[];
  readonly seenClosing: Set<ClosingKind>;
  open:
    | {readonly name: string; readonly fields: TextCellFields; readonly line: number; readonly from: number}
    | undefined;
  references: string;
  lock: Lock;
};

type ClosingKind = 'references' | 'lock';

/*
 * Constants.
 */

const BYTE_ORDER_MARK = '\uFEFF';

const EMPTY_LOCK: Lock = {packages: {}, resolved: {}, kept: {}};

const CLOSING_BLOCK_NAMES: Readonly<Record<ClosingKind, string>> = {references: 'sources', lock: 'lock'};

/** `toml` and a bare `.lock`, a lock written without its braces, which reads as a plain code block. */
const BARE_LOCK_INFO = /^toml\s+\.lock$/;

export function readNotebookFile(input: string): NotebookFileRead {
  try {
    return readFile(input);
  } catch (error) {
    if (!(error instanceof NotebookFileError)) {
      throw error;
    }
    const problem: NotebookError = {
      severity: 'error',
      code: error.code,
      line: error.line,
      message: error.message
    };
    return {notebook: undefined, problems: [problem], positions: undefined};
  }
}

/*
 * Helpers.
 */

/** Maps a decoded cell range to physical file lines and UTF-16 columns, with an exclusive end. */
export function mapCellSourceRange(position: CellPosition, range: SourceRange): SourceRange {
  const start = mapDataSourcePoint(position.sourceMapping, range, 'start');
  const end = mapDataSourcePoint(
    position.sourceMapping,
    {line: range.endLine, column: range.endColumn},
    'end'
  );
  return {
    line: position.sourceLine + start.line - 1,
    column: start.column,
    endLine: position.sourceLine + end.line - 1,
    endColumn: end.column
  };
}

function readFile(input: string): NotebookFileRead {
  if (input.includes('\0')) {
    throw new NotebookFileError('nul-byte', 1, 'The file holds a NUL byte, which no notebook does.');
  }
  const text = (input.startsWith(BYTE_ORDER_MARK) ? input.slice(1) : input).replace(/\r\n?/g, '\n');
  const front = readFrontMatter(text);
  const body = readBody(front.body, front.bodyOffset);
  const {preview} = front;
  if (preview !== undefined && !body.cells.some(cell => cell.name === preview)) {
    throw new NotebookFileError(
      'unknown-preview-cell',
      front.previewLine,
      `\`preview\` names the cell ${preview}, which the notebook doesn't have.`
    );
  }
  const notebook: Notebook = {
    title: front.title,
    summary: front.summary,
    preview,
    frontMatter: front.kept,
    cells: body.cells,
    references: body.references,
    lock: body.lock
  };
  return {notebook, problems: body.warnings, positions: body.positions};
}

/** A text cell runs from its marker, or from prose with none, to the next block that isn't prose. */
function readBody(body: string, bodyOffset: number): BodyRead {
  const {blocks, lines} = splitBody(body);
  const walk: BodyWalk = {
    lines,
    bodyOffset,
    explicitNames: listExplicitNames(blocks),
    names: new Set(),
    cells: [],
    positions: [],
    warnings: [],
    seenClosing: new Set(),
    open: undefined,
    references: '',
    lock: EMPTY_LOCK
  };
  for (const block of blocks) {
    takeBlock(walk, block);
  }
  closeText(walk, lines.length);
  const {cells, positions, references, lock, warnings} = walk;
  return {cells, positions, references, lock, warnings};
}

/** @sideEffect Moves `walk` on past `block`. */
function takeBlock(walk: BodyWalk, block: BodyBlock): void {
  const line = walk.bodyOffset + block.from + 1;
  if (block.kind === 'prose') {
    takeProse(walk, block.fence, block.from, line);
    return;
  }
  closeText(walk, block.from);
  if (block.kind === 'marker') {
    claimCellName(walk.names, block.name, line);
    const fields = readMarkerFields(block.braces, line);
    walk.open = {name: block.name, fields, line, from: block.to};
    return;
  }
  requireClosed(block.fence, line);
  if (block.kind === 'cell') {
    takeCell(walk, block.fence, line);
    return;
  }
  if (block.kind === 'companion') {
    attachCompanion(walk.cells, block.fence, line);
    return;
  }
  takeClosingBlock(walk, block.kind, block.fence.source, line);
}

/** @sideEffect Claims a cell name and appends its decoded cell and file position to `walk`. */
function takeCell(walk: BodyWalk, fence: Fence, line: number): void {
  const name = fence.braces.id ?? '';
  const language = readCellLanguage(fence.tag, line);
  claimCellName(walk.names, name, line);
  const data = LANGUAGES[language].kind === 'data' ? decodeDataFileSource(fence.source, line + 1) : undefined;
  const source = data?.source ?? fence.source;
  const mapping = data?.mapping;
  walk.cells.push(readCodeCell({name, braces: fence.braces, source, line}, language, mapping));
  const position = {name, line, sourceLine: line + 1};
  walk.positions.push(mapping === undefined ? position : {...position, sourceMapping: mapping});
}

/**
 * Prose with no marker before it opens a text cell of its own, so hand-written Markdown reads too.
 * @sideEffect Opens a text cell in `walk`, or warns of a fence in a cell language.
 */
function takeProse(walk: BodyWalk, fence: Fence | undefined, from: number, line: number): void {
  if (fence !== undefined && checkIsCellTag(fence.tag)) {
    walk.warnings.push(warnUnnamedFence(fence.tag, line));
  }
  if (fence !== undefined && BARE_LOCK_INFO.test(fence.info)) {
    walk.warnings.push(warnUnreadLockFence(line));
  }
  if (walk.open !== undefined) {
    return;
  }
  const name = computeUnmarkedTextName(new Set([...walk.names, ...walk.explicitNames]));
  walk.names.add(name);
  walk.open = {name, fields: UNMARKED_TEXT_FIELDS, line, from};
}

/**
 * A second block of a kind replaces the first, as the last companion for a part does.
 * @sideEffect Sets `walk`'s block.
 */
function takeClosingBlock(walk: BodyWalk, kind: ClosingKind, source: string, line: number): void {
  if (walk.seenClosing.has(kind)) {
    walk.warnings.push(warnRepeatedClosingBlock(kind, line));
  }
  walk.seenClosing.add(kind);
  if (kind === 'references') {
    walk.references = source;
    return;
  }
  walk.lock = readLock(source, line);
}

/** @sideEffect Ends `walk`'s open text cell at the body line `to`. */
function closeText(walk: BodyWalk, to: number): void {
  if (walk.open === undefined) {
    return;
  }
  const {name, fields, line, from} = walk.open;
  const source = computeTextSource(walk.lines, from, to);
  walk.cells.push({name, language: 'md', source, ...fields, shell: undefined});
  walk.positions.push({name, line, sourceLine: walk.bodyOffset + from + 1});
  walk.open = undefined;
}

/** Every name a marker or cell fence gives, wherever it sits, so unmarked prose takes none of them. */
function listExplicitNames(blocks: readonly BodyBlock[]): ReadonlySet<string> {
  return new Set(
    blocks.flatMap(block => {
      if (block.kind === 'marker') {
        return [block.name];
      }
      return block.kind === 'cell' && block.fence.braces.id !== undefined ? [block.fence.braces.id] : [];
    })
  );
}

function requireClosed(fence: Fence, line: number): void {
  if (!fence.isClosed) {
    throw new NotebookFileError(
      'unclosed-fence',
      line,
      'This block is never closed: it needs a line of backticks at its end.'
    );
  }
}

/**
 * When two companions set the same part, the last counts.
 * @sideEffect Replaces the cell in `cells`.
 */
function attachCompanion(cells: Cell[], fence: Fence, line: number): void {
  const owner = findAttribute(fence.braces.attributes, COMPANION_ATTRIBUTE) ?? '';
  const index = cells.findLastIndex(cell => cell.name === owner);
  const cell = cells[index];
  if (cell === undefined) {
    throw new NotebookFileError(
      'companion-without-cell',
      line,
      `This block is for "${owner}", but no cell above has that name.`
    );
  }
  const shell = cell.shell ?? {html: '', css: ''};
  const next = fence.tag === 'css' ? {...shell, css: fence.source} : {...shell, html: fence.source};
  cells[index] = {...cell, shell: next};
}

function warnUnnamedFence(tag: string, line: number): NotebookWarning {
  return {
    severity: 'warning',
    code: 'unnamed-cell-fence',
    line,
    message: `This ${tag} block has no name, so it reads as text and nothing checks or runs it. Name it to make it a cell, as in \`\`\`${tag} {#name}.`
  };
}

function warnUnreadLockFence(line: number): NotebookWarning {
  return {
    severity: 'warning',
    code: 'unread-lock-fence',
    line,
    message: "This fence isn't read as the lock. Write its first line as ```` ```toml {.lock} ````."
  };
}

function warnRepeatedClosingBlock(kind: ClosingKind, line: number): NotebookWarning {
  const name = CLOSING_BLOCK_NAMES[kind];
  return {
    severity: 'warning',
    code: 'repeated-closing-block',
    line,
    message: `The file already has a ${name} block, and only the last one counts. Merge the two into one.`
  };
}
