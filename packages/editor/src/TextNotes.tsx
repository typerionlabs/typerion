import {useProseSurface} from '#/TextProse.tsx';
import type {PreparedTemplate} from '#/types/reader.ts';

/** Notes from a trusted template omit body markup and never expose raw source as a fallback. */
export function TextNotes(
  props: Omit<Parameters<typeof useProseSurface>[0], 'onTemplateChange' | 'prepared'> & {
    readonly prepared: PreparedTemplate;
  }
) {
  return useProseSurface(props, 'article', 'notes');
}
