import {ProseSurface} from '#/TextProse.tsx';
import type {TextProse} from '#/TextProse.tsx';
import type {PreparedTemplate} from '#/types/reader.ts';

/** Notes from a trusted template omit body markup and never expose raw source as a fallback. */
export function TextNotes(
  props: Omit<Parameters<typeof TextProse>[0], 'onTemplateChange' | 'prepared'> & {
    readonly prepared: PreparedTemplate;
  }
) {
  return <ProseSurface {...props} mode="article" parts="notes" />;
}
