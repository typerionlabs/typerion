import {createTextMarkdown} from '#/cells/textMarkdown.ts';
import type {NotebookText} from '#/notebookText.ts';
import {computeCellAnchor, computeTextMarkId} from '#/textTargets.ts';
import type {Notebook} from '#/types/notebook.ts';
import type {PreparedTextTemplate} from '#/types/text.ts';

/*
 * Constants.
 */

const {unescapeAll: decode} = createTextMarkdown().utils;

/*
 * Helpers.
 */

/** The prepared page's ids and authored links, using its canonical heading and reference numbering. */
export function collectNotebookTextTargets(
  notebook: Notebook,
  templates: ReadonlyMap<string, PreparedTextTemplate>,
  text: NotebookText
): {
  readonly ids: ReadonlySet<string>;
  readonly scopedIds: ReadonlySet<string>;
  readonly links: readonly {readonly cell: string; readonly destination: string}[];
  readonly hasUncertainHeadings: boolean;
} {
  const {marks} = text;
  const scopedIds = new Set([
    ...[...marks.citations.values()].map(number => computeTextMarkId('source', number, marks.idPrefix)),
    ...[...marks.notes.values()].map(number => computeTextMarkId('note', number, marks.idPrefix)),
    ...[...(marks.noteBacklinks?.values() ?? [])].flatMap(backlinks =>
      backlinks.map(backlink => backlink.targetId)
    )
  ]);
  const cells = [...templates].map(([cell, template]) => {
    const html = [
      template.html,
      ...template.notes.flatMap((note, index) => {
        const owner = marks.noteOwners?.get(note.id);
        return marks.notes.has(note.id) && owner?.anchorPrefix === cell && owner.definitionIndex === index
          ? [note.html]
          : [];
      })
    ].join('');
    const headingIds = marks.headingIds?.get(cell) ?? [];
    const ids = [...html.matchAll(/<[a-z][^>]*\sid="([^"]*)"[^>]*>/gu)].map(match => {
      const ordinal = match[0].match(/\bdata-heading="(\d+)"/u)?.[1];
      if (ordinal === undefined) {
        return decode(match[1]!);
      }
      return headingIds[Number(ordinal)] ?? decode(match[1]!);
    });
    const authoredHtml = [template.html, ...template.notes.map(note => note.html)].join('');
    const links = [...authoredHtml.matchAll(/<a\b[^>]*\shref="([^"]*)"[^>]*>/gu)].map(match => ({
      cell,
      destination: decode(match[1]!)
    }));
    // Editing can retain a failed formula's previous drawing, whose heading slug is not in this source.
    const hasUncertainHeadings = [...html.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gu)].some(heading =>
      [...heading[1]!.matchAll(/<!--typerion-slot:(\d+)-->/gu)].some(match => {
        const slot = template.slots[Number(match[1])];
        return slot !== undefined && ('formulaError' in slot || ('formula' in slot && slot.isStale));
      })
    );
    return {ids, links, hasUncertainHeadings};
  });
  return {
    ids: new Set([
      ...notebook.cells.map(cell => computeCellAnchor(cell.name)),
      ...scopedIds,
      ...cells.flatMap(cell => cell.ids)
    ]),
    scopedIds,
    links: cells.flatMap(cell => cell.links),
    hasUncertainHeadings: cells.some(cell => cell.hasUncertainHeadings)
  };
}
