import {prerender} from 'react-dom/static';

import {NotebookReader} from '#/NotebookReader.tsx';
import {computeIslandIdPrefix} from '#/ReaderIsland.tsx';
import type {ReaderIslandReader} from '#/ReaderIsland.tsx';

/**
 * The markup of the reader island `id` names, for a host page's server to give `ReaderIsland`: the
 * notebook as its reader paints it from its record, waiting for every part that loads on its own, so
 * it is complete and final before any script runs.
 */
export async function paintReaderIsland(id: string, reader: ReaderIslandReader): Promise<string> {
  const {prelude} = await prerender(<NotebookReader {...reader} />, {
    identifierPrefix: computeIslandIdPrefix(id)
  });
  return new Response(prelude).text();
}
