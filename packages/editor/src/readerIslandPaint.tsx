import {prerender} from 'react-dom/static';

import {NotebookReader} from '#/NotebookReader.tsx';
import {computeIslandIdPrefix} from '#/ReaderIsland.tsx';
import type {ReaderIslandReader} from '#/ReaderIsland.tsx';

/**
 * React moves a large finished boundary to the end of its stream, behind a script that swaps it in.
 * The island's markup must stand on its own, so no boundary is ever large enough to move.
 */
const WHOLE_MARKUP = Infinity;

/**
 * The markup of the reader island `id` names, for a host page's server to give `ReaderIsland`: the
 * notebook as its reader paints it from its record, waiting for every part that loads on its own, so
 * it is complete and final with no script, wherever the host puts it.
 */
export async function paintReaderIsland(id: string, reader: ReaderIslandReader): Promise<string> {
  const {prelude} = await prerender(<NotebookReader {...reader} />, {
    identifierPrefix: computeIslandIdPrefix(id),
    progressiveChunkSize: WHOLE_MARKUP
  });
  return new Response(prelude).text();
}
