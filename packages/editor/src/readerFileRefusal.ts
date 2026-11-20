import {describeReaderFileRefusal, READER_FILE_LIMITS} from '@typerionlabs/runtime';
import {formatFileSize} from '@typerionlabs/ui/fileSize';

/**
 * Why a reader's chosen files can't open, or `undefined` when they can. A file too large on its own is
 * named, with its size and the limit as the reader reads them.
 */
export function describeChosenFilesRefusal(
  files: readonly {readonly name: string; readonly size: number}[],
  locale: string
): string | undefined {
  const tooLarge =
    files.length > READER_FILE_LIMITS.fileCount
      ? undefined
      : files.find(file => file.size > READER_FILE_LIMITS.totalBytes);
  if (tooLarge === undefined) {
    return describeReaderFileRefusal(files);
  }
  const [size, limit] = computeDistinctSizes(tooLarge.size, READER_FILE_LIMITS.totalBytes, locale);
  return `${tooLarge.name} is ${size}. A file opened here can be at most ${limit}.`;
}

/** Two sizes as a reader reads them, in bytes when rounding would show a larger one as the same. */
function computeDistinctSizes(bytes: number, limit: number, locale: string): readonly [string, string] {
  const rounded = [formatFileSize(bytes), formatFileSize(limit)] as const;
  if (rounded[0] !== rounded[1]) {
    return rounded;
  }
  const count = new Intl.NumberFormat(locale);
  return [`${count.format(bytes)} bytes`, `${count.format(limit)} bytes`];
}
