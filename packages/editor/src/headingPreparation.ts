import {createTextMarkdown} from '@typerionlabs/format/cells';

import {allocateHeadingIds, computeHeadingSlug} from '#/headingIds.ts';
import type {ReaderTemplate} from '#/types/reader.ts';

/*
 * Constants.
 */

const {unescapeAll: decode, escapeHtml} = createTextMarkdown().utils;
const HEADING = /<h([1-6])(?:\s[^>]*)?>([\s\S]*?)<\/h\1>/gu;

/*
 * Helpers.
 */

/**
 * Adds anchors to trusted prepared HTML, including stored prose made before headings had ids.
 * @sideEffect Reserves ids in `used`.
 */
export function prepareTextHeadings<T extends Pick<ReaderTemplate, 'html' | 'notes' | 'slots'>>(
  template: T,
  used = new Set<string>()
): T & {readonly headings: readonly string[]} {
  const headings = new Map<number, string>();
  const annotate = (html: string): string =>
    html.replace(HEADING, (_whole, level: string, body: string) => {
      const text = body
        .replace(/<!--typerion-slot:(\d+)-->/gu, (_marker, index: string) =>
          readHeadingSlot(template.slots[Number(index)])
        )
        .replace(/<img\b[^>]*\balt="([^"]*)"[^>]*>/gu, '$1')
        .replace(/<[^>]*>/gu, '');
      const slug = computeHeadingSlug(decode(text));
      const ordinal = headings.size;
      headings.set(ordinal, slug);
      const id = allocateHeadingIds([slug], used)[0]!;
      return `<h${level} id="${escapeHtml(id)}" data-heading="${ordinal}" tabindex="-1">${body}</h${level}>`;
    });
  const html = annotate(template.html);
  const notes = template.notes.map(note => ({...note, html: annotate(note.html)}));
  return {...template, html, notes, headings: [...headings.values()]};
}

function readHeadingSlot(slot: ReaderTemplate['slots'][number] | undefined): string {
  if (slot === undefined) {
    return '';
  }
  if ('value' in slot) {
    return escapeHtml(slot.value.expression);
  }
  if ('attribute' in slot) {
    const text = slot.attribute.parts
      .map(part => (typeof part === 'string' ? part : part.expression))
      .join('');
    return `${slot.attribute.name}="${escapeHtml(text)}"`;
  }
  if ('formulaError' in slot) {
    return escapeHtml(slot.formulaError);
  }
  if ('formula' in slot) {
    return readHeadingFormula(slot.formula);
  }
  if ('noteReference' in slot) {
    return escapeHtml(slot.noteReference);
  }
  if ('citations' in slot) {
    return slot.citations.map(citation => escapeHtml(citation.key)).join(' ');
  }
  return '';
}

/** Uses authored TeX, not duplicated visual and MathML text or changing live values. */
function readHeadingFormula(
  formula: Extract<ReaderTemplate['slots'][number], {readonly formula: unknown}>['formula']
): string {
  const tex =
    formula.html.match(/<annotation encoding="application\/x-tex">([\s\S]*?)<\/annotation>/u)?.[1] ?? '';
  return tex.replace(/\\htmlClass\{live-value\}\{\\text\{([^{}]*)\}\}/gu, (whole, marker: string) => {
    const index = formula.expressions.findIndex(
      (_expression, index) => marker === `${formula.valuePrefix}${index}END`
    );
    return index < 0 ? whole : escapeHtml(formula.expressions[index]!.expression);
  });
}
