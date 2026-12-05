import {stringify as stringifyYaml} from 'yaml';

import {
  COLUMNS_ATTRIBUTE,
  COMPANION_ATTRIBUTE,
  KEY_ATTRIBUTE,
  READ_ATTRIBUTE,
  READ_ATTRIBUTES_BY_LANGUAGE,
  SET_ATTRIBUTE,
  SHARES_ATTRIBUTE,
  TYPES_ATTRIBUTE
} from '#/attributes.ts';
import {splitBody} from '#/body.ts';
import {LOCK_CLASS, REFERENCES_CLASS, writeLock} from '#/closingBlocks.ts';
import {encodeDataFileSource} from '#/dataFileSource.ts';
import {FILE_LANGUAGES} from '#/fileLanguages.ts';
import {FORMAT_VERSION} from '#/frontMatter.ts';
import {isTextCell, isDataCell} from '#/languages.ts';
import {decodePercentPart, encodeMetadataName} from '#/metadataNames.ts';
import {NotebookWriteError} from '#/problems.ts';
import type {Attribute, Cell, DataCell, Notebook, RCell, SqlCell, TextCell} from '#/types/notebook.ts';
import {checkNotebook, checkReadsBack} from '#/writeChecks.ts';

/*
 * Types.
 */

// Whether more blocks follow a text cell in the file, which its prose must then leave intact.
type TextPlacement = 'followed' | 'last';

/*
 * Constants.
 */

const BARE_VALUE = /^[^\s"}]+$/;

const MIN_FENCE_LENGTH = 3;

/** A cell fence appended after a text cell's prose, to find whether the prose leaves a block open. */
const PROBE_NAME = 'probe';
const PROBE = `\`\`\`ts {#${PROBE_NAME}}\n\`\`\``;

const WHITESPACE = /\s/;

/** Throws `NotebookWriteError` for a notebook no file can hold. */
export function writeNotebookFile(notebook: Notebook): string {
  checkNotebook(notebook);
  const writable = {
    ...notebook,
    cells: notebook.cells.map(cell => (isTextCell(cell) ? {...cell, source: cell.source.trimEnd()} : cell))
  };
  const closing = writeClosingBlocks(notebook);
  const lastIndex = notebook.cells.length - 1;
  const cells = writable.cells.map((cell, index) => {
    const isLast = index === lastIndex && closing.length === 0;
    return writeCell(cell, isLast ? 'last' : 'followed');
  });
  const text = `---\n${writeFrontMatter(notebook)}\n---\n\n${[...cells, ...closing].join('\n\n')}\n`;
  if (/[\0\r]/.test(text)) {
    throw new NotebookWriteError(
      'unwritable-character',
      'The notebook holds a NUL byte or a carriage return, which a notebook file reads differently.'
    );
  }
  checkReadsBack(writable, text);
  return text;
}

/*
 * Helpers.
 */

function writeClosingBlocks(notebook: Notebook): readonly string[] {
  const lock = writeLock(notebook.lock);
  const blocks = [
    notebook.references === ''
      ? undefined
      : writeFence('bibtex', `{.${REFERENCES_CLASS}}`, notebook.references),
    lock === '' ? undefined : writeFence('toml', `{.${LOCK_CLASS}}`, lock)
  ];
  return blocks.filter(block => block !== undefined);
}

function writeFrontMatter(notebook: Notebook): string {
  // Each value as a JSON string, which YAML reads as the same text whatever it holds.
  const lines = [
    `typerion: ${FORMAT_VERSION}`,
    `title: ${JSON.stringify(notebook.title)}`,
    `summary: ${JSON.stringify(notebook.summary)}`
  ];
  const preview = notebook.preview === undefined ? [] : [`preview: ${JSON.stringify(notebook.preview)}`];
  const hasKept = Object.keys(notebook.frontMatter).length > 0;
  const kept = hasKept ? [stringifyYaml(notebook.frontMatter, {lineWidth: 0}).trimEnd()] : [];
  return [...lines, ...preview, ...kept].join('\n');
}

function writeCell(cell: Cell, placement: TextPlacement): string {
  const attributes = [...writeLanguageAttributes(cell), ...writeReadAttribute(cell), ...cell.attributes];
  checkBraces(cell, attributes);
  const words = [...cell.classes.map(name => `.${name}`), ...attributes.map(writeAttribute)];
  const shell = writeShell(cell);
  if (isTextCell(cell)) {
    checkProse(cell, shell.length === 0 ? placement : 'followed');
    const braces = words.length === 0 ? '' : ` {${words.join(' ')}}`;
    return [`<!-- cell ${cell.name}${braces} -->\n${cell.source}`, ...shell].join('\n\n');
  }
  const info = `{${[`#${cell.name}`, ...words].join(' ')}}`;
  const source = isDataCell(cell) ? encodeDataFileSource(cell.source, cell.name) : cell.source;
  return [writeFence(FILE_LANGUAGES[cell.language].fenceTag, info, source), ...shell].join('\n\n');
}

/** Empty CSS is left out, since a missing CSS fence reads back as empty. */
function writeShell(cell: Cell): readonly string[] {
  if (cell.shell === undefined) {
    return [];
  }
  const companion = `{${COMPANION_ATTRIBUTE}=${cell.name}}`;
  const css = cell.shell.css === '' ? [] : [writeFence('css', companion, cell.shell.css)];
  return [writeFence('html', companion, cell.shell.html), ...css];
}

function writeLanguageAttributes(cell: Cell): readonly Attribute[] {
  switch (cell.language) {
    case 'data':
      return writeDataAttributes(cell);
    case 'sql':
      return writeSqlAttributes(cell);
    case 'r':
      return writeRAttributes(cell);
    case 'ts':
    case 'py':
    case 'lua':
    case 'md':
      return [];
    default: {
      const unhandled: never = cell;
      throw new Error(`Unknown cell: ${String(unhandled)}.`);
    }
  }
}

function writeDataAttributes(cell: DataCell): readonly Attribute[] {
  const key: readonly Attribute[] =
    cell.key === undefined ? [] : [[KEY_ATTRIBUTE, encodeMetadataName(cell.key, cell.name)]];
  const set: readonly Attribute[] =
    cell.set.length === 0
      ? []
      : [[SET_ATTRIBUTE, cell.set.map(name => encodeMetadataName(name, cell.name)).join(' ')]];
  const typeEntries = cell.types.map(({name, type}) => `${encodeMetadataName(name, cell.name)}:${type}`);
  const types: readonly Attribute[] =
    typeEntries.length === 0 ? [] : [[TYPES_ATTRIBUTE, typeEntries.join(' ')]];
  return [...key, ...set, ...types];
}

function writeSqlAttributes(cell: SqlCell): readonly Attribute[] {
  if (cell.columns === undefined) {
    return [];
  }
  const entries = cell.columns.map(
    ({name, type, hasBlank}) => `${encodeMetadataName(name, cell.name)}:${type}${hasBlank ? '?' : ''}`
  );
  return [[COLUMNS_ATTRIBUTE, entries.join(' ')]];
}

function writeRAttributes(cell: RCell): readonly Attribute[] {
  if (cell.shares === undefined) {
    return [];
  }
  const entries = cell.shares.map(
    ({name, type}) => `${encodeMetadataName(name, cell.name)}:${writeSharedType(cell, type)}`
  );
  return [[SHARES_ATTRIBUTE, entries.join(' ')]];
}

function writeReadAttribute(cell: Cell): readonly Attribute[] {
  return cell.read === undefined ? [] : [[READ_ATTRIBUTE, cell.read.join(' ')]];
}

/** A reader percent-decodes a shared type whole, so spaces or `%` outside literals can't round-trip. */
function writeSharedType(cell: Cell, type: string): string {
  const compact = compactType(type);
  if (decodePercentPart(compact) !== type) {
    throw new NotebookWriteError(
      'unwritable-attribute',
      `Cell "${cell.name}" shares the type "${type}", which a reader would not read back as written.`
    );
  }
  return compact;
}

/** Once a quote never closes, no later one is tried, so the scan stays one pass. */
function compactType(type: string): string {
  let compact = '';
  let index = 0;
  let canClose = true;
  while (index < type.length) {
    const character = type.charAt(index);
    const literalEnd = character === '"' && canClose ? findLiteralEnd(type, index + 1) : undefined;
    if (literalEnd !== undefined) {
      compact += type.slice(index, literalEnd).replace(/[%\s]/g, encodeURIComponent);
      index = literalEnd;
      continue;
    }
    canClose = canClose && character !== '"';
    compact += WHITESPACE.test(character) ? '' : character;
    index += 1;
  }
  return compact;
}

function findLiteralEnd(type: string, from: number): number | undefined {
  for (let index = from; index < type.length; index += 1) {
    const character = type.charAt(index);
    if (character === '\\') {
      index += 1;
      continue;
    }
    if (character === '"') {
      return index + 1;
    }
  }
  return undefined;
}

function writeAttribute([key, value]: Attribute): string {
  if (BARE_VALUE.test(value)) {
    return `${key}=${value}`;
  }
  return `${key}="${value.replace(/[\\"]/g, '\\$&')}"`;
}

/** The fence outgrows any backtick run in the source. A reader removes the one line break after it. */
function writeFence(tag: string, info: string, source: string): string {
  const longestRun = Math.max(0, ...(source.match(/`+/g) ?? []).map(run => run.length));
  const fence = '`'.repeat(Math.max(MIN_FENCE_LENGTH, longestRun + 1));
  return `${fence}${tag} ${info}\n${source}\n${fence}`;
}

function checkBraces(cell: Cell, attributes: readonly Attribute[]): void {
  const read = READ_ATTRIBUTES_BY_LANGUAGE[cell.language];
  const shadowing = cell.attributes.find(([key]) => read.has(key));
  if (shadowing !== undefined) {
    throw new NotebookWriteError(
      'unwritable-attribute',
      `Cell "${cell.name}" keeps \`${shadowing[0]}\`, an attribute its language reads.`
    );
  }
  // A backtick fence's info string can't hold a backtick, or the fence is no fence.
  if (!isTextCell(cell) && attributes.some(([, value]) => value.includes('`'))) {
    throw new NotebookWriteError(
      'unwritable-attribute',
      `Cell "${cell.name}" has an attribute value with a backtick, which a fence can't hold.`
    );
  }
}

function checkProse(cell: TextCell, placement: TextPlacement): void {
  const {source} = cell;
  const probeFrom = source.split('\n').length + 1;
  const text = placement === 'followed' ? `${source}\n\n${PROBE}` : source;
  const blocks = splitBody(text).blocks.filter(block => block.kind !== 'prose');
  const intruder = blocks.find(block => block.from !== probeFrom || placement === 'last');
  if (intruder !== undefined) {
    throw new NotebookWriteError(
      'unwritable-prose',
      `Text cell "${cell.name}" has a line that would start a new block, on its line ${intruder.from + 1}.`
    );
  }
  if (placement === 'followed' && blocks.length === 0) {
    throw new NotebookWriteError(
      'unwritable-prose',
      `Text cell "${cell.name}" leaves a fence or HTML block open, which would take in what follows.`
    );
  }
}
