import {isTextCell} from '@typerionlabs/format/languages';
import type {RecordedViewIdentity} from '@typerionlabs/runtime/recording';

import {DEFAULT_READ_PARTS} from '#/readPresentation.ts';
import type {NotebookReaderSource} from '#/types/reader.ts';

/** Static prose and hidden outputs need no runtime snapshot to appear complete to readers. */
export function computeRecordingCells(
  source: Pick<NotebookReaderSource, 'page' | 'sources'>
): Pick<RecordedViewIdentity, 'cellNames' | 'expectedCellNames'> {
  const cellNames = new Set<string>();
  const expectedCellNames = new Set<string>();
  for (const cell of source.page.cells) {
    cellNames.add(cell.name);
    const needsRun = !isTextCell(cell) || (source.sources[cell.name]?.expressions?.length ?? 0) > 0;
    if (needsRun && (cell.read ?? DEFAULT_READ_PARTS).includes('output')) {
      expectedCellNames.add(cell.name);
    }
  }
  return {cellNames, expectedCellNames};
}
