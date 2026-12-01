import {hydrateRoot} from 'react-dom/client';
import type {Root} from 'react-dom/client';

import {NotebookReader} from '#/NotebookReader.tsx';
import type {ReaderIslandReader} from '#/ReaderIsland.tsx';

/**
 * Takes over a reader island's painted markup with a root of its own, which no other root renders into.
 * Its ids carry `idPrefix`, as the paint's do, so each control finds what a person gave it before.
 * @sideEffect Hydrates `container`.
 */
export function hydrateReaderIsland(container: Element, idPrefix: string, reader: ReaderIslandReader): Root {
  return hydrateRoot(container, <NotebookReader {...reader} />, {identifierPrefix: idPrefix});
}
