import type {TextCitation} from '@typerionlabs/format/cells';

import {computeTextMarkId, computeTextNoteReferenceId} from '#/textAnchors.ts';
import {parseIsSafeTextUrl, normalizeTextUrl} from '#/textUrls.ts';
import {projectTextValues} from '#/textValues.ts';
import type {ReaderCitation, ReaderNoteMark, ReaderSlot, ReaderTemplate} from '#/types/reader.ts';

/*
 * Types.
 */

export type TextRunOutput = {
  /** Canonical trimmed keys captured from its source before dispatching its run. */
  readonly expressions: readonly string[];
  readonly values: readonly string[];
};
export type TextValueKey = {readonly expression: string; readonly occurrence: number};
export type FilledDiagram = {
  readonly language: 'mermaid' | 'dot';
  readonly source: string;
  readonly problem?: string;
};
export type DiagramDrawing = {readonly svg: string} | {readonly problem: string};
/** Why a diagram's library can't read it, and the diagram line it names, counted from 1. */
export type DiagramProblem = {readonly problem: string; readonly line: number | undefined};
export type ShownDiagram = {
  readonly drawing: DiagramDrawing | undefined;
  readonly isStale: boolean;
  readonly problem?: string;
};
export type MathDrawing = {
  readonly html: string;
  readonly expressions: readonly TextValueKey[];
  readonly valuePrefix: string;
};
export type TextSlot =
  | {readonly value: TextValueKey}
  | {readonly citations: readonly TextCitation[]}
  | {readonly noteReference: string; readonly occurrence: number}
  | {
      readonly attribute: {
        readonly name: 'href' | 'src' | 'alt' | 'title';
        readonly parts: readonly (string | TextValueKey)[];
      };
    }
  | {
      readonly diagram: {
        readonly language: 'mermaid' | 'dot';
        readonly parts: readonly (string | TextValueKey)[];
        readonly problem?: string;
      };
    }
  | {
      readonly formula: MathDrawing;
      readonly textParts: readonly (string | TextValueKey)[];
      readonly isStale: boolean;
      readonly problem?: string;
    }
  | {readonly formulaError: string};

export type PreparedTextMark = (
  | {readonly kind: 'citation'; readonly citation: TextCitation}
  | {
      readonly kind: 'note-reference';
      readonly id: string;
      readonly occurrence: number;
      readonly from: number;
      readonly to: number;
    }
  | {
      readonly kind: 'note-definition';
      readonly definitionIndex: number;
      readonly from: number;
      readonly to: number;
      readonly idFrom: number;
      readonly idTo: number;
    }
) & {readonly withinNote?: number};

/** Serializable trusted renderer output, never notebook-provided HTML or unchecked notebook metadata. */
export type PreparedTextTemplate = {
  readonly source: string;
  readonly expressions: readonly string[];
  readonly html: string;
  readonly slots: readonly TextSlot[];
  readonly marks: readonly PreparedTextMark[];
  readonly notes: readonly {readonly id: string; readonly html: string}[];
  /** JSON keeps failed positions as `null`, preserving formula ordinals across transport. */
  readonly formulas: readonly (MathDrawing | null)[];
  readonly headings?: readonly string[];
};
/**
 * A prepared template as the shared renderers read it: an author's whole one or a reader's. They read
 * only its note references, so any other mark is only its kind.
 */
export type ShownTemplate = Omit<ReaderTemplate, 'marks'> & {
  readonly marks: readonly (ReaderNoteMark | {readonly kind: 'citation' | 'note-definition'})[];
};
export type TextMarks = {
  readonly citations: ReadonlyMap<string, number>;
  readonly notes: ReadonlyMap<string, number>;
  readonly idPrefix?: string;
  readonly headingIds?: ReadonlyMap<string, readonly string[]>;
  readonly noteOwners?: ReadonlyMap<
    string,
    {readonly anchorPrefix: string; readonly definitionIndex: number}
  >;
  readonly noteBacklinks?: ReadonlyMap<
    string,
    readonly {readonly targetId: string; readonly label: string}[]
  >;
};

export type TextTemplateParts = 'all' | 'notes';

/*
 * Constants.
 */

const SLOT_PATTERN = /<!--typerion-slot:(\d+)-->/g;
const PENDING = '…';
const NO_MARKS: TextMarks = {citations: new Map(), notes: new Map()};
const MERMAID_RESERVED_CHARACTER = /["\\\r\n<>&`#%$ﬂ¶]/u;
// Mermaid consumes an entire matching direction line before recognizing its quoted labels.
const MERMAID_DIRECTION = /direction\s+(?:TB|BT|RL|LR|TD)/u;
const MERMAID_LABEL_PROBLEM = 'Mermaid can’t safely display this label text. Use a DOT label instead.';

/*
 * Helpers.
 */

/** Fills trusted prepared HTML without loading Markdown, math or diagram engines. */
export function fillTextTemplate(
  template: ShownTemplate,
  output?: TextRunOutput,
  marks: TextMarks = NO_MARKS,
  diagrams: readonly ShownDiagram[] = [],
  anchorPrefix = 'text',
  parts?: TextTemplateParts
): string {
  const values = projectTextValues(output);
  const readValue = (key: TextValueKey): string | undefined => values.get(key.expression)?.[key.occurrence];
  const problems = new Set<string>();
  const diagramIndices = new Map(
    listDiagramSlotIndices(template, parts === undefined ? undefined : {marks, anchorPrefix, parts}).map(
      (slot, index) => [slot, index]
    )
  );
  const shownDefinitions = selectNoteDefinitions(template, marks, anchorPrefix);
  const localBacklinks = collectNoteBacklinks(template, marks, anchorPrefix, shownDefinitions);
  const fill = (html: string): string =>
    resolveHeadingIds(html, marks.headingIds?.get(anchorPrefix)).replace(SLOT_PATTERN, (_, index: string) => {
      const slotIndex = Number(index);
      const slot = template.slots[slotIndex];
      if (slot === undefined) {
        return '';
      }
      if ('attribute' in slot) {
        return fillAttribute(slot.attribute, readValue, problems);
      }
      if ('value' in slot) {
        const value = readValue(slot.value);
        return `<data class="live-value" data-pending="${value === undefined}">${escapeHtml(value ?? PENDING)}</data>`;
      }
      if ('formula' in slot) {
        return fillFormula(slot, readValue);
      }
      if ('formulaError' in slot) {
        return `<code class="math-error">${escapeHtml(slot.formulaError)}</code>`;
      }
      if ('diagram' in slot) {
        return formatDiagram(
          diagrams[diagramIndices.get(slotIndex) ?? -1],
          fillDiagram(slot.diagram, values)
        );
      }
      return formatReferenceSlot(slot, marks, anchorPrefix);
    });
  const notes = template.notes.flatMap((note, index) => {
    const number = shownDefinitions.get(index);
    if (number === undefined) {
      return [];
    }
    const references = marks.noteBacklinks?.get(note.id) ?? localBacklinks.byNote.get(note.id);
    const backlinks = (references ?? [])
      .filter(reference => parts === 'notes' || !localBacklinks.localTargets.has(reference.targetId))
      .map(reference =>
        formatTextAnchor(reference.targetId, '↩', {className: 'note-backlink', label: reference.label})
      );
    const targetId = computeTextMarkId('note', number, marks.idPrefix);
    const body = appendNoteReturnLinks(fill(note.html), backlinks.join(' '));
    return [`<li id="${escapeHtml(targetId)}" value="${number}" tabindex="-1">${body}</li>`];
  });
  const notesHtml = notes.length === 0 ? '' : `<ol class="notes" aria-label="Notes">${notes.join('')}</ol>`;
  const html = (parts === 'notes' ? '' : fill(template.html)) + notesHtml;
  const problemHtml = [...problems]
    .map(problem => `<p class="text-problem" role="status">${escapeHtml(problem)}</p>`)
    .join('');
  return html + problemHtml;
}

/** Applies notebook-wide ids to trusted heading markup, also when preparing a parser-free reader. */
export function resolveHeadingIds(html: string, ids: readonly string[] | undefined): string {
  if (ids === undefined) {
    return html;
  }
  return html.replace(
    /(<h[1-6] id=")[^"]*(" data-heading="(\d+)")/gu,
    (whole: string, before: string, after: string, index: string) =>
      ids[Number(index)] === undefined ? whole : `${before}${escapeHtml(ids[Number(index)]!)}${after}`
  );
}

function selectNoteDefinitions(
  template: ShownTemplate,
  marks: TextMarks,
  anchorPrefix: string
): ReadonlyMap<number, number> {
  const shown = new Map<number, number>();
  const localIds = new Set<string>();
  for (const [index, note] of template.notes.entries()) {
    const number = marks.notes.get(note.id);
    if (number === undefined) {
      continue;
    }
    const owner = marks.noteOwners?.get(note.id);
    if (marks.noteOwners === undefined) {
      if (localIds.has(note.id)) {
        continue;
      }
    } else if (
      owner === undefined ||
      owner.anchorPrefix !== anchorPrefix ||
      owner.definitionIndex !== index
    ) {
      continue;
    }
    localIds.add(note.id);
    shown.set(index, number);
  }
  return shown;
}

function collectNoteBacklinks(
  template: ShownTemplate,
  marks: TextMarks,
  anchorPrefix: string,
  shownDefinitions: ReadonlyMap<number, number>
): {
  readonly byNote: ReadonlyMap<string, readonly {readonly targetId: string; readonly label: string}[]>;
  readonly localTargets: ReadonlySet<string>;
} {
  const backlinks = new Map<string, {readonly targetId: string; readonly label: string}[]>();
  const localTargets = new Set<string>();
  for (const mark of template.marks) {
    if (
      mark.kind !== 'note-reference' ||
      (mark.withinNote !== undefined && !shownDefinitions.has(mark.withinNote))
    ) {
      continue;
    }
    const number = marks.notes.get(mark.id);
    if (number === undefined) {
      continue;
    }
    const targetId = computeTextNoteReferenceId(anchorPrefix, number, mark.occurrence, marks.idPrefix);
    localTargets.add(targetId);
    if (marks.noteBacklinks?.has(mark.id)) {
      continue;
    }
    const reference = {targetId, label: `Back to note ${number}, reference ${mark.occurrence}`};
    const references = backlinks.get(mark.id);
    if (references === undefined) {
      backlinks.set(mark.id, [reference]);
    } else {
      references.push(reference);
    }
  }
  return {byNote: backlinks, localTargets};
}

/** Distant returns stay in prose rather than entering a note's trailing code block. */
function appendNoteReturnLinks(html: string, links: string): string {
  if (links === '') {
    return html;
  }
  if (/<\/p>\s*$/.test(html)) {
    return html.replace(/<\/p>\s*$/, () => ` ${links}</p>`);
  }
  return `${html} ${links}`;
}

function fillAttribute(
  attribute: Extract<ReaderSlot, {readonly attribute: unknown}>['attribute'],
  readValue: (key: TextValueKey) => string | undefined,
  problems: Set<string>
): string {
  const {name, parts} = attribute;
  const filled = parts.map(part => (typeof part === 'string' ? part : readValue(part)));
  const isUrl = name === 'href' || name === 'src';
  if (isUrl && filled.some(part => part === undefined)) {
    return '';
  }
  const value = filled.map(part => part ?? PENDING).join('');
  if (isUrl && !parseIsSafeTextUrl(value)) {
    problems.add(name === 'src' ? 'This image address is unsafe.' : 'This link address is unsafe.');
    return '';
  }
  return `${name}="${escapeHtml(isUrl ? normalizeTextUrl(value) : value)}"`;
}

function fillFormula(
  slot: Extract<ReaderSlot, {readonly formula: MathDrawing}>,
  readValue: (key: TextValueKey) => string | undefined
): string {
  const valuePattern = new RegExp(`${slot.formula.valuePrefix}([0-9]+)END`, 'g');
  const math = slot.formula.html.replace(valuePattern, (_, valueIndex: string) => {
    const key = slot.formula.expressions[Number(valueIndex)];
    if (key === undefined) {
      return escapeHtml(PENDING);
    }
    return escapeHtml(readValue(key) ?? PENDING);
  });
  const problem =
    slot.problem === undefined ? '' : `<span class="math-problem">${escapeHtml(slot.problem)}</span>`;
  return `<span class="formula" data-stale="${slot.isStale}">${math}</span>${problem}`;
}

function formatReferenceSlot(
  slot: Extract<ReaderSlot, {readonly citations: unknown} | {readonly noteReference: string}>,
  marks: TextMarks,
  anchorPrefix: string
): string {
  if ('citations' in slot) {
    return `[${slot.citations.map(citation => formatCitation(citation, marks)).join('; ')}]`;
  }
  return formatNoteReference(slot, marks, anchorPrefix);
}

function formatNoteReference(
  slot: Extract<ReaderSlot, {readonly noteReference: string}>,
  marks: TextMarks,
  anchorPrefix: string
): string {
  const number = marks.notes.get(slot.noteReference);
  if (number === undefined) {
    return escapeHtml(`[^${slot.noteReference}]`);
  }
  const referenceId = computeTextNoteReferenceId(anchorPrefix, number, slot.occurrence, marks.idPrefix);
  const targetId = computeTextMarkId('note', number, marks.idPrefix);
  return `<sup>${formatTextAnchor(targetId, String(number), {className: 'note-reference', label: `Note ${number}`, id: referenceId})}</sup>`;
}

export function listTemplateDiagrams(
  template: ShownTemplate,
  output?: TextRunOutput,
  selection?: {
    readonly marks?: TextMarks;
    readonly anchorPrefix: string;
    readonly parts: TextTemplateParts;
  }
): readonly FilledDiagram[] {
  const values = projectTextValues(output);
  return listDiagramSlotIndices(template, selection).flatMap(index => {
    const slot = template.slots[index];
    return slot !== undefined && 'diagram' in slot ? [fillDiagram(slot.diagram, values)] : [];
  });
}

function listDiagramSlotIndices(
  template: ShownTemplate,
  selection: Parameters<typeof listTemplateDiagrams>[2]
): readonly number[] {
  if (selection === undefined) {
    return template.slots.flatMap((slot, index) => ('diagram' in slot ? [index] : []));
  }
  const usedSlots = new Set<number>();
  const collect = (html: string): void => {
    for (const match of html.matchAll(SLOT_PATTERN)) {
      usedSlots.add(Number(match[1]));
    }
  };
  if (selection.parts === 'all') {
    collect(template.html);
  }
  for (const index of selectNoteDefinitions(
    template,
    selection.marks ?? NO_MARKS,
    selection.anchorPrefix
  ).keys()) {
    collect(template.notes[index]!.html);
  }
  return template.slots.flatMap((slot, index) => ('diagram' in slot && usedSlots.has(index) ? [index] : []));
}

function fillDiagram(
  diagram: Extract<ReaderSlot, {readonly diagram: unknown}>['diagram'],
  values: ReturnType<typeof projectTextValues>
): FilledDiagram {
  if (diagram.problem !== undefined) {
    return {language: diagram.language, source: '', problem: diagram.problem};
  }
  const pieces: string[] = [];
  let hasValues = false;
  for (const part of diagram.parts) {
    const filled = fillDiagramPart(part, diagram.language, values);
    if (filled === undefined) {
      return {language: diagram.language, source: '', problem: MERMAID_LABEL_PROBLEM};
    }
    hasValues ||= typeof part !== 'string';
    pieces.push(filled);
  }
  const source = pieces.join('');
  if (diagram.language === 'mermaid' && hasValues && MERMAID_DIRECTION.test(source)) {
    return {language: diagram.language, source: '', problem: MERMAID_LABEL_PROBLEM};
  }
  return {language: diagram.language, source};
}

function fillDiagramPart(
  part: string | TextValueKey,
  language: FilledDiagram['language'],
  values: ReturnType<typeof projectTextValues>
): string | undefined {
  if (typeof part === 'string') {
    return part;
  }
  const value = values.get(part.expression)?.[part.occurrence] ?? PENDING;
  if (language === 'mermaid') {
    return MERMAID_RESERVED_CHARACTER.test(value) ? undefined : value;
  }
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\r', '\\r')
    .replaceAll('\n', '\\n');
}

export function computeDiagramKey(diagram: FilledDiagram): string {
  return `${diagram.language}\n${diagram.source}\n${diagram.problem ?? ''}`;
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatCitation(citation: ReaderCitation, marks: TextMarks): string {
  const number = marks.citations.get(citation.key);
  const locator = citation.locator === undefined || citation.locator === '' ? '' : `, ${citation.locator}`;
  if (number === undefined) {
    return escapeHtml(`@${citation.key}${locator}`);
  }
  return formatTextAnchor(computeTextMarkId('source', number, marks.idPrefix), `${number}${locator}`, {
    className: 'citation',
    label: `Source ${number}${locator}`,
    citationKey: citation.key
  });
}

function formatTextAnchor(
  targetId: string,
  text: string,
  options: {
    readonly className: 'citation' | 'note-reference' | 'note-backlink';
    readonly label: string;
    readonly id?: string;
    readonly citationKey?: string;
  }
): string {
  const id = options.id === undefined ? '' : ` id="${escapeHtml(options.id)}"`;
  const citation =
    options.citationKey === undefined ? '' : ` data-citation-key="${escapeHtml(options.citationKey)}"`;
  return `<a${id} class="${options.className}" href="#${escapeHtml(encodeURIComponent(targetId))}" data-text-target="${escapeHtml(targetId)}"${citation} aria-label="${escapeHtml(options.label)}">${escapeHtml(text)}</a>`;
}

function formatDiagram(shown: ShownDiagram | undefined, diagram: FilledDiagram): string {
  if (shown?.drawing === undefined) {
    return '<div class="diagram" data-state="pending" role="status">Drawing diagram…</div>';
  }
  if ('problem' in shown.drawing) {
    return `<div class="diagram-problem" role="status">${escapeHtml(shown.drawing.problem)}</div>`;
  }
  const problem =
    shown.problem === undefined
      ? ''
      : `<p class="diagram-problem" role="status">${escapeHtml(shown.problem)}</p>`;
  // An image document isolates generated CSS and IDs from the trusted application.
  const svg = shown.drawing.svg;
  const head = svg.slice(0, svg.indexOf('>') + 1);
  const dimensions = head.match(/\s(?:width|height)="[1-9]\d*"/g)?.join('') ?? '';
  const image = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return `<div class="diagram" data-state="${shown.isStale ? 'stale' : 'drawn'}"><img${dimensions} alt="${escapeHtml(describeDiagram(diagram))}" src="${escapeHtml(image)}"></div>${problem}`;
}

function describeDiagram(diagram: FilledDiagram): string {
  const kind = diagram.language === 'dot' ? 'Graphviz' : readMermaidKind(diagram.source);
  const authored =
    /^\s*accDescr\s*:\s*(.+)$/m.exec(diagram.source)?.[1] ??
    /^\s*accDescr\s*\{([\s\S]*?)\}/m.exec(diagram.source)?.[1]?.trim() ??
    /^\s*accTitle\s*:\s*(.+)$/m.exec(diagram.source)?.[1];
  return authored ?? `${kind} diagram`;
}

function readMermaidKind(source: string): string {
  const kind =
    /^\s*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|sankey-beta|xychart(?:-beta)?|block(?:-beta)?|packet(?:-beta)?|architecture-beta|kanban|quadrantChart|requirementDiagram|gitGraph|C4\w+)/m.exec(
      source
    )?.[1];
  return kind ?? 'Mermaid';
}
