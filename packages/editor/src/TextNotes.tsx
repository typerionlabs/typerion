import type {ComponentProps} from 'react';

import {ProseSurface} from '#/ProseSurface.tsx';
import type {PreparedTemplate} from '#/types/reader.ts';

/** Notes from a trusted template omit body markup and never expose raw source as a fallback. */
export function TextNotes(
  props: Omit<ComponentProps<typeof ProseSurface>, 'mode' | 'parts' | 'onTemplateChange' | 'prepared'> & {
    readonly prepared: PreparedTemplate;
  }
) {
  return <ProseSurface {...props} mode="article" parts="notes" />;
}
