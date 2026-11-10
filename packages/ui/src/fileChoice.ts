/*
 * What a file field says and takes: the words for what it asks for, and which of the files a reader
 * drops or picks it keeps.
 */

/*
 * Types.
 */

/** How many files a field takes. */
export type FileCount = 'one' | 'several';

/** What a field shows of a file it holds. A `File` is one. */
export type ChosenFile = {readonly name: string; readonly size: number; readonly type: string};

export type FileKind = 'image' | 'table' | 'document';

/*
 * Constants.
 */

/** A file this large, in bytes, gets a note that reading it in the browser can be slow. */
const LARGE_FILE_BYTES = 25_000_000;

const TABLE_EXTENSIONS = ['.csv', '.tsv', '.xlsx', '.xls', '.parquet', '.json'];

const SIZE_UNITS = ['KB', 'MB', 'GB'] as const;

const BYTES_PER_UNIT = 1000;

/** What a reader is asked for, for each family of MIME types a field may take. */
const MIME_FAMILY_NAMES: Readonly<Record<string, string>> = {
  image: 'An image',
  text: 'Text',
  audio: 'Audio',
  video: 'A video'
};

/** What a dropped file of another family is said not to be. */
const MIME_FAMILY_REFUSALS: Readonly<Record<string, string>> = {
  image: 'That isn’t an image',
  text: 'That isn’t text',
  audio: 'That isn’t audio',
  video: 'That isn’t a video'
};

/*
 * Helpers.
 */

/**
 * The files a choice keeps, or why it keeps none: none is of a type the field takes, or `checkFiles`,
 * such as a size limit, turns them away. A field that takes one keeps the first. A paste or a drop that
 * holds no file at all chooses nothing and refuses nothing.
 */
export function computeChoice(
  files: readonly File[],
  accept: readonly string[],
  count: FileCount,
  checkFiles: ((files: readonly File[]) => string | undefined) | undefined,
  checkSelection?: (files: readonly File[]) => string | undefined
):
  | {readonly kind: 'none'}
  | {readonly kind: 'chosen'; readonly files: readonly File[]}
  | {readonly kind: 'refused'; readonly reason: string} {
  if (files.length === 0) {
    return {kind: 'none'};
  }
  const refusedSelection = checkSelection?.(files);
  if (refusedSelection !== undefined) {
    return {kind: 'refused', reason: refusedSelection};
  }
  const accepted = files.filter(file => checkIsAccepted(file, accept));
  if (accepted.length === 0) {
    return {kind: 'refused', reason: describeRefusal(accept)};
  }
  const chosen = count === 'one' ? accepted.slice(0, 1) : accepted;
  const reason = checkFiles?.(chosen);
  return reason === undefined ? {kind: 'chosen', files: chosen} : {kind: 'refused', reason};
}

/** What the field asks for: `a file`, `a photo`, or several of either. */
export function computeNoun(accept: readonly string[], count: FileCount): string {
  const isImages = accept.length > 0 && accept.every(type => type.startsWith('image/'));
  if (isImages) {
    return count === 'one' ? 'a photo' : 'photos';
  }
  return count === 'one' ? 'a file' : 'files';
}

/** The empty zone's words: where to drop, or, while a file is over it, what letting go does. */
export function describeDropLine(isOver: boolean, count: FileCount, noun: string): string {
  if (!isOver) {
    return `Drop ${noun} here`;
  }
  return count === 'one' ? 'Drop to use this file' : 'Drop to use these files';
}

/** The types a field takes, in words: `CSV or TSV`, `An image`, or `Any file`. */
export function describeAccept(accept: readonly string[]): string {
  const names = [...new Set(accept.map(describeType))];
  const last = names.at(-1);
  if (last === undefined) {
    return 'Any file';
  }
  return names.length === 1 ? last : `${names.slice(0, -1).join(', ')} or ${last}`;
}

/** A file's size, or several files' together, with a note when reading it may be slow. */
export function describeChosen(files: readonly ChosenFile[]): string {
  const bytes = files.reduce((total, file) => total + file.size, 0);
  const size = files.length === 1 ? formatFileSize(bytes) : `${formatFileSize(bytes)} in all`;
  return bytes >= LARGE_FILE_BYTES ? `${size} · Large files can be slow to read in the browser` : size;
}

export function describeNames(files: readonly ChosenFile[]): string {
  const [first] = files;
  if (files.length === 1 && first !== undefined) {
    return first.name;
  }
  return `${files.length} files: ${files.map(file => file.name).join(', ')}`;
}

export function computeFileKind(file: ChosenFile): FileKind {
  if (file.type.startsWith('image/')) {
    return 'image';
  }
  const name = file.name.toLowerCase();
  return TABLE_EXTENSIONS.some(extension => name.endsWith(extension)) ? 'table' : 'document';
}

/** `48 KB`, `2.4 MB`: a decimal place below 10, as a file browser shows sizes. */
export function formatFileSize(bytes: number): string {
  if (bytes < BYTES_PER_UNIT) {
    return bytes === 1 ? '1 byte' : `${bytes} bytes`;
  }
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(BYTES_PER_UNIT)), SIZE_UNITS.length);
  const shown = roundSize(bytes / BYTES_PER_UNIT ** exponent);
  // A size that rounds up to a whole next unit reads in that unit: `1 MB`, never `1000 KB`.
  if (Number(shown) >= BYTES_PER_UNIT && exponent < SIZE_UNITS.length) {
    return `${roundSize(bytes / BYTES_PER_UNIT ** (exponent + 1))} ${SIZE_UNITS[exponent] ?? 'GB'}`;
  }
  return `${shown} ${SIZE_UNITS[exponent - 1] ?? 'GB'}`;
}

/** A decimal place below 10, as a file browser shows sizes. */
function roundSize(amount: number): string {
  return amount < 10 ? amount.toFixed(1).replace(/\.0$/, '') : Math.round(amount).toString();
}

/** Why a dropped file was turned away: `That isn’t a CSV or TSV file`, or `That isn’t an image`. */
function describeRefusal(accept: readonly string[]): string {
  if (accept.length === 0) {
    return 'That isn’t a file this takes';
  }
  if (accept.every(type => type.startsWith('.'))) {
    return `That isn’t a ${describeAccept(accept)} file`;
  }
  const family = accept[0]?.split('/')[0] ?? '';
  const isOneFamily = accept.every(type => type.startsWith(`${family}/`));
  return (isOneFamily ? MIME_FAMILY_REFUSALS[family] : undefined) ?? 'That isn’t a file this takes';
}

function describeType(type: string): string {
  if (type.startsWith('.')) {
    return type.slice(1).toUpperCase();
  }
  const [family = '', subtype = ''] = type.split('/');
  if (subtype === '*') {
    return MIME_FAMILY_NAMES[family] ?? `A ${family} file`;
  }
  return subtype.replace(/^x-/, '').toUpperCase();
}

/** Whether a file is of a type the field takes. The picker filters its own, and a drop can't. */
function checkIsAccepted(file: File, accept: readonly string[]): boolean {
  if (accept.length === 0) {
    return true;
  }
  const name = file.name.toLowerCase();
  return accept.some(type => {
    const wanted = type.toLowerCase();
    if (wanted.startsWith('.')) {
      return name.endsWith(wanted);
    }
    return wanted.endsWith('/*') ? file.type.startsWith(wanted.slice(0, -1)) : file.type === wanted;
  });
}
