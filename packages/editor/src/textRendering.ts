import {createTextMarkdown, parseTextCell, splitTextCell} from '@typerionlabs/format/cells';
import type {TextPlaceholder, TextSegment} from '@typerionlabs/format/cells';
import {checkGlyph, Icon} from '@typerionlabs/ui';
import {link} from '@typerionlabs/ui/recipes';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

import {prepareTextHeadings} from '#/headingPreparation.ts';
import {escapeHtml} from '#/textTemplate.ts';
import type {
  MathDrawing,
  PreparedTextMark,
  PreparedTextTemplate,
  TextSlot,
  TextValueKey
} from '#/textTemplate.ts';
import {parseIsSafeTextUrl, normalizeTextUrl} from '#/textUrls.ts';
import type {ReadCodeLanguage} from '#/types/readCode.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Scope = {readonly offset: number; readonly withinNote: number | undefined};
type LiteralRange = {readonly from: number; readonly to: number};
type DotContext = {
  mode: 'code' | 'quoted' | 'html' | 'line-comment' | 'block-comment';
  previous: 'name' | 'assignment' | 'concatenation' | 'string' | 'other';
  isLabel: boolean;
  isEscaped: boolean;
  htmlDepth: number;
  htmlQuote: '"' | "'" | undefined;
  htmlEnd: '-->' | ']]>' | '?>' | undefined;
};
/** A diagram's part: authored text, or a live value in any of its forms. */
type DiagramPart = string | {readonly expression: string};

/** Why a diagram's live values can't draw, and the index of the part where the scan found it. */
type DiagramValueProblem = {readonly message: string; readonly partIndex: number};

type MermaidContext = {
  phase: 'start' | 'name' | 'link' | 'open-label' | 'quoted-label' | 'blocked-quote' | 'comment' | 'other';
  isPlain: boolean;
  hasValue: boolean;
};

/*
 * Constants.
 */

const DOT_LABEL_NAMES = ['label', 'xlabel', 'headlabel', 'taillabel'] as const;
const DIAGRAM_NAME_CHARACTER = /[A-Za-z0-9_\u0080-\uffff]/u;
const DIAGRAM_WHITESPACE = /\s/u;
const DOT_VALUE_PROBLEM =
  'Live DOT values work only inside quoted text labels: label, xlabel, headlabel or taillabel.';
const DOT_HTML_OPAQUE = [
  ['<!--', '-->'],
  ['<![CDATA[', ']]>'],
  ['<?', '?>']
] as const;
const MERMAID_FLOWCHART_HEADER = /^\s*(?:flowchart|graph)\b/u;
const MERMAID_MARKUP_CHARACTER = /[<>&`#%ﬂ¶\\]/u;
/** A link with no text of its own, such as `-->`, `---`, `-.->` or `==>`. */
const MERMAID_PLAIN_LINK = /(?:-{2,}|={2,}|-\.+-)>?/uy;
const MERMAID_VALUE_PROBLEM =
  'Live Mermaid values work in plain quoted flowchart node labels, as in name["${…}"].';
const PROSE_LINK_CLASS = link({variant: 'prose'});
const TASK_CHECKBOX_MARK_CLASS = css({
  width: 'checkbox.mark',
  height: 'checkbox.mark',
  color: 'onAccent',
  _highContrast: {color: 'surface'}
});
const TASK_CHECKBOX_MARK = renderToStaticMarkup(
  createElement(
    'span',
    {className: 'task-list-box', 'aria-hidden': true},
    createElement(Icon, {glyph: checkGlyph, className: `${TASK_CHECKBOX_MARK_CLASS} task-list-mark`})
  )
);
const CODE_LANGUAGES: Readonly<Record<string, ReadCodeLanguage>> = {
  ts: 'ts',
  typescript: 'ts',
  js: 'ts',
  javascript: 'ts',
  py: 'py',
  python: 'py',
  r: 'r',
  sql: 'sql',
  md: 'md',
  markdown: 'md',
  csv: 'data',
  html: 'html',
  css: 'css'
};

/*
 * Helpers.
 */

/** Produces serializable trusted HTML. Only editing previews pass previous formula drawings. */
export async function renderTextTemplate(
  source: string,
  lastFormulas: readonly (MathDrawing | null)[] = []
): Promise<PreparedTextTemplate> {
  const renderer = createTextMarkdown();
  // Strip task markers before inline parsing so reference definitions cannot claim `[x]`.
  renderer.core.ruler.before('inline', 'task_markers', state => {
    for (let index = 2; index < state.tokens.length; index += 1) {
      const token = state.tokens[index]!;
      const item = state.tokens[index - 2]!;
      if (
        token.type !== 'inline' ||
        state.tokens[index - 1]!.type !== 'paragraph_open' ||
        item.type !== 'list_item_open' ||
        !/^\[[ xX]\](?:[ \t\n]|$)/u.test(token.content)
      ) {
        continue;
      }
      item.attrSet('class', 'task-list-item');
      item.attrSet('data-task-checked', String(token.content[1] !== ' '));
      token.content = token.content.slice(3).replace(/^[ \t]/u, '');
    }
  });
  renderer.core.ruler.after('inline', 'task_checkboxes', state => {
    for (let index = 2; index < state.tokens.length; index += 1) {
      const token = state.tokens[index]!;
      const item = state.tokens[index - 2]!;
      const checked = item.attrGet('data-task-checked');
      if (token.type !== 'inline' || checked === null) {
        continue;
      }
      const label = new state.Token('label_open', 'label', 1);
      label.attrSet('class', 'task-list-label');
      const checkbox = new state.Token('task_checkbox', 'input', 0);
      checkbox.attrSet('type', 'checkbox');
      checkbox.attrSet('disabled', '');
      if (checked === 'true') {
        checkbox.attrSet('checked', '');
        label.attrSet('data-selected', '');
      }
      const mark = new state.Token('html_inline', '', 0);
      mark.content = TASK_CHECKBOX_MARK;
      token.children = [
        label,
        checkbox,
        mark,
        ...(token.children ?? []),
        new state.Token('label_close', 'label', -1)
      ];
    }
  });
  renderer.renderer.rules.table_open = (tokens, index, options, _env, self) => {
    tokens[index]!.attrSet('tabindex', '0');
    return self.renderToken(tokens, index, options);
  };
  const {segments, placeholders} = parseTextCell(source);
  const definitions = segments.flatMap(segment =>
    'noteDefinition' in segment ? [segment.noteDefinition] : []
  );
  const noteSegments = definitions.map(definition => splitTextCell(definition.content));
  const valueOccurrences = new Map<string, number>();
  const valueKeys = new Map(
    placeholders.map(placeholder => {
      const expression = placeholder.expression.trim();
      const occurrence = valueOccurrences.get(expression) ?? 0;
      valueOccurrences.set(expression, occurrence + 1);
      return [placeholder.from, {expression, occurrence}] as const;
    })
  );
  const readKey = (placeholder: TextPlaceholder): TextValueKey => {
    const key = valueKeys.get(placeholder.from);
    if (key === undefined) {
      throw new Error('A live value is missing its compiled source position.');
    }
    return key;
  };
  const hasMath =
    segments.some(segment => 'math' in segment) ||
    noteSegments.some(parts => parts.some(part => 'math' in part));
  const math = hasMath ? await import('@typerionlabs/format/formulas') : undefined;
  const slots: TextSlot[] = [];
  const formulas: (MathDrawing | null)[] = [];
  const noteOccurrences = new Map<string, number>();
  const markOrigins = new Map<number, Scope & LiteralRange>();
  const emittedMarks = new Set<number>();
  const markEvents: PreparedTextMark[] = [];
  // Reserve authored text and Markdown's decoded URL labels before choosing internal markers.
  const decodedSource = renderer.utils.unescapeAll(source);
  const prefix = computeMarkerPrefix([decodedSource, renderer.normalizeLinkText(decodedSource)]);
  const markerPattern = new RegExp(`${prefix}([0-9]+)end`, 'g');
  const protectedPrefix = `%${prefix.charCodeAt(0).toString(16)}${prefix.slice(1)}`;
  renderer.validateLink = parseIsSafeTextUrl;
  renderer.normalizeLink = url => {
    if (url.includes(prefix) || !parseIsSafeTextUrl(url)) {
      return url;
    }
    // Punycode can synthesize marker spellings absent from the authored Unicode hostname.
    return normalizeTextUrl(url).replaceAll(prefix, protectedPrefix);
  };
  const recordMark = (index: number, slot: TextSlot): void => {
    const origin = markOrigins.get(index);
    if (origin === undefined || emittedMarks.has(index)) {
      return;
    }
    emittedMarks.add(index);
    if ('citations' in slot) {
      for (const original of slot.citations) {
        const citation =
          origin.offset === 0
            ? original
            : {
                ...original,
                from: original.from + origin.offset,
                to: original.to + origin.offset,
                keyFrom: original.keyFrom + origin.offset,
                keyTo: original.keyTo + origin.offset
              };
        markEvents.push({kind: 'citation', citation, withinNote: origin.withinNote});
      }
    } else if ('noteReference' in slot) {
      markEvents.push({
        kind: 'note-reference',
        id: slot.noteReference,
        occurrence: slot.occurrence,
        from: origin.from + origin.offset,
        to: origin.to + origin.offset,
        withinNote: origin.withinNote
      });
    }
  };
  // An authored link owns its whole label, so reference syntax there stays literal.
  let linkDepth = 0;
  const linkOpen = renderer.renderer.rules.link_open;
  const linkClose = renderer.renderer.rules.link_close;
  renderer.renderer.rules.link_open = (tokens, index, options, env, self) => {
    linkDepth += 1;
    tokens[index]!.attrJoin('class', PROSE_LINK_CLASS);
    return linkOpen?.(tokens, index, options, env, self) ?? self.renderToken(tokens, index, options);
  };
  renderer.renderer.rules.link_close = (tokens, index, options, env, self) => {
    linkDepth -= 1;
    return linkClose?.(tokens, index, options, env, self) ?? self.renderToken(tokens, index, options);
  };
  renderer.renderer.rules.text = (tokens, index) =>
    escapeHtml(tokens[index]?.content ?? '').replace(markerPattern, (whole: string, index: string) => {
      const slotIndex = Number(index);
      const slot = slots[slotIndex];
      if (slot === undefined) {
        return whole;
      }
      if (linkDepth > 0 && ('citations' in slot || 'noteReference' in slot)) {
        return escapeHtml(formatAuthoredReference(slot));
      }
      recordMark(slotIndex, slot);
      return `<!--typerion-slot:${slotIndex}-->`;
    });
  const addSlot = (slot: TextSlot, scope?: Scope, from = 0, to = from): string => {
    const index = slots.length;
    slots.push(slot);
    if (scope !== undefined) {
      markOrigins.set(index, {...scope, from, to});
    }
    return `${prefix}${index}end`;
  };
  renderer.renderer.renderAttrs = token =>
    (token.attrs ?? [])
      .map(([name, attributeValue]) => {
        const value = String(attributeValue);
        const matches = [...value.matchAll(markerPattern)];
        if (
          matches.length === 0 ||
          (name !== 'href' && name !== 'src' && name !== 'alt' && name !== 'title')
        ) {
          return ` ${escapeHtml(name)}="${escapeHtml(value)}"`;
        }
        const parts = matches.flatMap((match, index) => {
          const previous = matches[index - 1];
          const from = previous === undefined ? 0 : previous.index + previous[0].length;
          return [value.slice(from, match.index), ...readAttributeParts(slots[Number(match[1])])];
        });
        const last = matches.at(-1);
        const tailFrom = last === undefined ? 0 : last.index + last[0].length;
        const slotIndex = slots.length;
        slots.push({attribute: {name, parts: [...parts, value.slice(tailFrom)]}});
        return ` <!--typerion-slot:${slotIndex}-->`;
      })
      .join('');
  const writeNoteReference = (
    segment: Extract<TextSegment, {readonly noteReference: string}>,
    scope: Scope
  ): string => {
    if (scope.withinNote !== undefined) {
      return `[^${segment.noteReference}]`;
    }
    const occurrence = (noteOccurrences.get(segment.noteReference) ?? 0) + 1;
    noteOccurrences.set(segment.noteReference, occurrence);
    return addSlot({noteReference: segment.noteReference, occurrence}, scope, segment.from, segment.to);
  };
  const writeDiagram = (
    diagram: Extract<TextSegment, {readonly diagram: unknown}>['diagram'],
    scope: Scope
  ): string => {
    if (scope.withinNote !== undefined) {
      return formatAuthoredParts(diagram.parts);
    }
    const parts = diagram.parts.map(part =>
      typeof part === 'string' ? unescapeDiagramText(part) : readKey(part)
    );
    const problem = findDiagramValueProblem(diagram.language, parts)?.message;
    return `\n\n${addSlot({diagram: {language: diagram.language, parts, problem}})}\n\n`;
  };
  const writeMathPart = (
    part: string | TextPlaceholder,
    scope: Scope,
    expressions: TextValueKey[]
  ): string => {
    if (typeof part === 'string') {
      return part;
    }
    if (scope.withinNote !== undefined) {
      return `\${${part.expression}}`;
    }
    const index = expressions.length;
    expressions.push(readKey(part));
    return `\\htmlClass{live-value}{\\text{${prefix}MATH${index}END}}`;
  };
  const writeFormula = (
    formula: Extract<TextSegment, {readonly math: unknown}>['math'],
    scope: Scope
  ): string => {
    const expressions: TextValueKey[] = [];
    const tex = formula.parts.map(part => writeMathPart(part, scope, expressions)).join('');
    const delimiter = formula.mode === 'display' ? '$$' : '$';
    const textParts = [
      delimiter,
      ...formula.parts.map(part => {
        if (typeof part === 'string') {
          return part;
        }
        return scope.withinNote !== undefined ? `\${${part.expression}}` : readKey(part);
      }),
      delimiter
    ];
    const last = lastFormulas[formulas.length] ?? undefined;
    try {
      if (math === undefined) {
        throw new Error('The formula renderer could not load.');
      }
      const drawing = {
        html: math.renderMath(tex, formula.mode),
        expressions,
        valuePrefix: `${prefix}MATH`
      };
      formulas.push(drawing);
      return addSlot({formula: drawing, textParts, isStale: false});
    } catch (error) {
      formulas.push(last ?? null);
      if (last !== undefined) {
        const problem = error instanceof Error ? error.message : 'This formula can’t be drawn.';
        return addSlot({formula: last, textParts, isStale: true, problem});
      }
      return addSlot({formulaError: `${delimiter}${formatAuthoredParts(formula.parts)}${delimiter}`});
    }
  };
  const write = (segment: TextSegment, scope: Scope): string => {
    if ('text' in segment) {
      return segment.text;
    }
    if ('placeholder' in segment) {
      return scope.withinNote !== undefined
        ? `\${${segment.placeholder.expression}}`
        : addSlot({value: readKey(segment.placeholder)});
    }
    if ('noteDefinition' in segment) {
      return '';
    }
    if ('citations' in segment) {
      return addSlot({citations: segment.citations}, scope);
    }
    if ('noteReference' in segment) {
      return writeNoteReference(segment, scope);
    }
    if ('diagram' in segment) {
      return writeDiagram(segment.diagram, scope);
    }
    return writeFormula(segment.math, scope);
  };
  const render = async (markdown: string): Promise<string> => {
    const tokens = renderer.parse(markdown, {});
    const highlighted = new Map(
      await Promise.all(
        tokens
          .filter(token => token.type === 'fence')
          .map(
            async token =>
              [
                token,
                await renderCodeExample(token.content, token.info.trim().split(/\s/u)[0] ?? '')
              ] as const
          )
      )
    );
    const fence = renderer.renderer.rules.fence;
    renderer.renderer.rules.fence = (tokens, index, options, env, self) =>
      highlighted.get(tokens[index]!) ?? fence!(tokens, index, options, env, self);
    const html = renderer.renderer
      .render(tokens, renderer.options, {})
      .replaceAll('<pre>', '<pre tabindex="0" role="group" aria-label="Code example">')
      .replace(/<p>(<!--typerion-slot:(\d+)-->)<\/p>\n?/g, (whole: string, marker: string, index: string) => {
        const slot = slots[Number(index)];
        return slot !== undefined && 'diagram' in slot ? marker : whole;
      });
    renderer.renderer.rules.fence = fence;
    return html;
  };
  const proseScope: Scope = {offset: 0, withinNote: undefined};
  const html = await render(segments.map(segment => write(segment, proseScope)).join(''));
  const proseMarkCount = markEvents.length;
  const notes = [];
  for (const [definitionIndex, definition] of definitions.entries()) {
    markEvents.push({
      kind: 'note-definition',
      definitionIndex,
      from: definition.from,
      to: definition.to,
      idFrom: definition.idFrom,
      idTo: definition.idTo
    });
    const scope: Scope = {offset: definition.contentFrom, withinNote: definitionIndex};
    notes.push({
      id: definition.id,
      html: await render(noteSegments[definitionIndex].map(part => write(part, scope)).join(''))
    });
  }
  return prepareTextHeadings({
    source,
    expressions: placeholders.map(placeholder => placeholder.expression.trim()),
    html,
    slots,
    marks: mergeMarks(markEvents, proseMarkCount),
    notes,
    formulas
  });
}

/**
 * Colors literal examples at preparation, so a published reader needs no highlighting engine.
 * @sideEffect Loads the highlighter and its grammar cache.
 */
async function renderCodeExample(source: string, languageName: string): Promise<string | undefined> {
  const normalizedLanguage = languageName.toLowerCase();
  const language = Object.hasOwn(CODE_LANGUAGES, normalizedLanguage)
    ? CODE_LANGUAGES[normalizedLanguage]
    : undefined;
  if (language === undefined) {
    return undefined;
  }
  // Plain prose must not load the highlighting engine or any of its grammars.
  const {highlightReadCode} = await import('#/readCodeHighlight.ts');
  const lines = await highlightReadCode(source, language, new AbortController().signal);
  const tokens = (lines ?? []).flat().filter(token => token.content.length > 0);
  const colored = tokens
    .map((token, index) => {
      const previous = tokens[index - 1];
      const from = previous === undefined ? 0 : previous.offset + previous.content.length;
      const gap = escapeHtml(source.slice(from, token.offset));
      const content = escapeHtml(token.content);
      return `${gap}<span style="color:${escapeHtml(token.color ?? 'inherit')}">${content}</span>`;
    })
    .join('');
  const last = tokens.at(-1);
  const tail = escapeHtml(source.slice(last === undefined ? 0 : last.offset + last.content.length));
  return `<pre><code class="language-${escapeHtml(languageName)}">${colored}${tail}</code></pre>\n`;
}

/**
 * Why a diagram's live values can't fill it as the author meant, or `undefined` when they can. A value
 * fills a label as text, so it may stand only in a quoted label.
 */
export function findDiagramValueProblem(
  language: 'mermaid' | 'dot',
  parts: readonly (string | {readonly expression: string})[]
): {readonly message: string; readonly partIndex: number} | undefined {
  return language === 'dot' ? readDotValueProblem(parts) : readMermaidValueProblem(parts);
}

/** A diagram's authored text as its library reads it, with an escaped live value's `\${` read as `${`. */
export function unescapeDiagramText(text: string): string {
  return text.replaceAll('\\${', '${');
}

function formatAuthoredParts(parts: readonly (string | TextPlaceholder)[]): string {
  return parts.map(part => (typeof part === 'string' ? part : `\${${part.expression}}`)).join('');
}

function mergeMarks(events: readonly PreparedTextMark[], proseCount: number): readonly PreparedTextMark[] {
  const marks: PreparedTextMark[] = [];
  let noteIndex = proseCount;
  for (let proseIndex = 0; proseIndex < proseCount; proseIndex += 1) {
    const prose = events[proseIndex];
    const from = readMarkFrom(prose);
    while (noteIndex < events.length && readMarkFrom(events[noteIndex]) < from) {
      marks.push(events[noteIndex]);
      noteIndex += 1;
    }
    marks.push(prose);
  }
  while (noteIndex < events.length) {
    marks.push(events[noteIndex]);
    noteIndex += 1;
  }
  return marks;
}

function readMarkFrom(mark: PreparedTextMark): number {
  return mark.kind === 'citation' ? mark.citation.from : mark.from;
}

function readAttributeParts(slot: TextSlot | undefined): readonly (string | TextValueKey)[] {
  if (slot === undefined) {
    throw new Error('A Markdown attribute is missing its live-value slot.');
  }
  if ('value' in slot) {
    return [slot.value];
  }
  if ('formula' in slot) {
    return slot.textParts;
  }
  if ('formulaError' in slot) {
    return [slot.formulaError];
  }
  if ('citations' in slot || 'noteReference' in slot) {
    return [formatAuthoredReference(slot)];
  }
  return 'diagram' in slot ? slot.diagram.parts : slot.attribute.parts;
}

function formatAuthoredReference(
  slot: Extract<TextSlot, {readonly citations: unknown} | {readonly noteReference: string}>
): string {
  if ('citations' in slot) {
    return `[${slot.citations.map(citation => `@${citation.key}${citation.locator === undefined ? '' : `, ${citation.locator}`}`).join('; ')}]`;
  }
  return `[^${slot.noteReference}]`;
}

function computeMarkerPrefix(sources: readonly string[]): string {
  const used = new Set<string>();
  for (const source of sources) {
    for (const match of source.matchAll(/typerionslot([0-9]+)q/gi)) {
      used.add(match[1] ?? '');
    }
  }
  let candidate = 0;
  while (used.has(String(candidate))) {
    candidate += 1;
  }
  return `typerionslot${candidate}q`;
}

function readDotValueProblem(parts: readonly DiagramPart[]): DiagramValueProblem | undefined {
  if (!checkHasTextValues(parts)) {
    return undefined;
  }
  const context: DotContext = {
    mode: 'code',
    previous: 'other',
    isLabel: false,
    isEscaped: false,
    htmlDepth: 0,
    htmlQuote: undefined,
    htmlEnd: undefined
  };
  for (const [partIndex, part] of parts.entries()) {
    if (typeof part === 'string') {
      scanDotPart(context, part);
    } else if (context.mode !== 'quoted' || !context.isLabel || context.isEscaped) {
      return {message: DOT_VALUE_PROBLEM, partIndex};
    }
  }
  return undefined;
}

/** @sideEffect Tracks DOT token ownership in `context`. */
function scanDotPart(context: DotContext, source: string): void {
  let index = 0;
  while (index < source.length) {
    switch (context.mode) {
      case 'code':
        index = readDotCode(context, source, index);
        break;
      case 'quoted':
        readDotString(context, source.charAt(index));
        index += 1;
        break;
      case 'html':
        index = readDotHtml(context, source, index);
        break;
      case 'line-comment':
      case 'block-comment':
        index = readDotComment(context, source, index);
        break;
    }
  }
}

/** @sideEffect Tracks line and block comment endings in `context`. */
function readDotComment(context: DotContext, source: string, index: number): number {
  if (context.mode === 'line-comment') {
    if (source[index] === '\n' || source[index] === '\r') {
      context.mode = 'code';
    }
    return index + 1;
  }
  if (source.startsWith('*/', index)) {
    context.mode = 'code';
    return index + 2;
  }
  return index + 1;
}

/** @sideEffect Tracks the escaped quote boundary in `context`. */
function readDotString(context: DotContext, character: string): void {
  if (context.isEscaped) {
    context.isEscaped = false;
  } else if (character === '\\') {
    context.isEscaped = true;
  } else if (character === '"') {
    context.mode = 'code';
    context.previous = 'string';
  }
}

/** @sideEffect Advances a DOT token in `context`. */
function readDotCode(context: DotContext, source: string, index: number): number {
  const character = source.charAt(index);
  if (DIAGRAM_WHITESPACE.test(character)) {
    return index + 1;
  }
  if (character === '#' || source.startsWith('//', index)) {
    context.mode = 'line-comment';
    return index + 1;
  }
  if (source.startsWith('/*', index)) {
    context.mode = 'block-comment';
    return index + 2;
  }
  if (character === '"') {
    return readDotQuote(context, source, index);
  }
  if (character === '<') {
    context.mode = 'html';
    context.htmlDepth = 1;
    context.previous = 'other';
    context.isLabel = false;
    return index + 1;
  }
  if (DIAGRAM_NAME_CHARACTER.test(character)) {
    const end = readDiagramNameEnd(source, index);
    context.previous = 'name';
    context.isLabel = checkDotLabelName(source, index, end);
    return end;
  }
  readDotOperator(context, character);
  return index + 1;
}

/** @sideEffect Retains text-label assignment ownership in `context`. */
function readDotOperator(context: DotContext, character: string): void {
  if (character === '=') {
    context.isLabel = context.previous === 'name' && context.isLabel;
    context.previous = 'assignment';
  } else if (character === '+') {
    context.isLabel = context.previous === 'string' && context.isLabel;
    context.previous = 'concatenation';
  } else {
    context.previous = 'other';
    context.isLabel = false;
  }
}

/** @sideEffect Opens a quoted token in `context`. */
function readDotQuote(context: DotContext, source: string, index: number): number {
  const isValue = context.previous === 'assignment' || context.previous === 'concatenation';
  if (!isValue) {
    for (const name of DOT_LABEL_NAMES) {
      const end = index + name.length + 1;
      if (source.startsWith(name, index + 1) && source[end] === '"') {
        context.previous = 'name';
        context.isLabel = true;
        return end + 1;
      }
    }
  }
  context.mode = 'quoted';
  context.isLabel = isValue && context.isLabel;
  context.isEscaped = false;
  return index + 1;
}

function checkDotLabelName(source: string, from: number, to: number): boolean {
  for (const name of DOT_LABEL_NAMES) {
    if (name.length === to - from && source.startsWith(name, from)) {
      return true;
    }
  }
  return false;
}

/** @sideEffect Keeps HTML-label tokens opaque in `context`. */
function readDotHtml(context: DotContext, source: string, index: number): number {
  if (context.htmlEnd !== undefined) {
    const end = source.indexOf(context.htmlEnd, index);
    if (end < 0) {
      return source.length;
    }
    const next = end + context.htmlEnd.length;
    context.htmlEnd = undefined;
    return next;
  }
  const character = source.charAt(index);
  if (context.htmlQuote !== undefined) {
    if (character === context.htmlQuote) {
      context.htmlQuote = undefined;
    }
    return index + 1;
  }
  if (character === '"' || character === "'") {
    context.htmlQuote = character;
    return index + 1;
  }
  return readDotHtmlDelimiter(context, source, index);
}

/** @sideEffect Tracks nested HTML tags and opaque content in `context`. */
function readDotHtmlDelimiter(context: DotContext, source: string, index: number): number {
  const character = source.charAt(index);
  if (character === '<') {
    for (const [opening, closing] of DOT_HTML_OPAQUE) {
      if (source.startsWith(opening, index)) {
        context.htmlEnd = closing;
        return index + opening.length;
      }
    }
    context.htmlDepth += 1;
  } else if (character === '>') {
    context.htmlDepth -= 1;
    if (context.htmlDepth === 0) {
      context.mode = 'code';
    }
  }
  return index + 1;
}

function checkHasTextValues(parts: readonly DiagramPart[]): boolean {
  for (const part of parts) {
    if (typeof part !== 'string') {
      return true;
    }
  }
  return false;
}

function readMermaidValueProblem(parts: readonly DiagramPart[]): DiagramValueProblem | undefined {
  if (!checkHasTextValues(parts)) {
    return undefined;
  }
  const first = parts[0];
  if (typeof first !== 'string' || !MERMAID_FLOWCHART_HEADER.test(first)) {
    return {message: MERMAID_VALUE_PROBLEM, partIndex: 0};
  }
  return readMermaidPartsProblem(parts);
}

function readMermaidPartsProblem(parts: readonly DiagramPart[]): DiagramValueProblem | undefined {
  const context: MermaidContext = {phase: 'start', isPlain: true, hasValue: false};
  for (const [partIndex, part] of parts.entries()) {
    if (typeof part === 'string') {
      if (part.includes('%%{') || part.includes('`') || !scanMermaidPart(context, part)) {
        return {message: MERMAID_VALUE_PROBLEM, partIndex};
      }
    } else if (context.phase !== 'quoted-label' || !context.isPlain) {
      return {message: MERMAID_VALUE_PROBLEM, partIndex};
    } else {
      context.hasValue = true;
    }
  }
  return context.hasValue ? {message: MERMAID_VALUE_PROBLEM, partIndex: parts.length - 1} : undefined;
}

/** @sideEffect Tracks the recognized plain-text label boundary in `context`. */
function scanMermaidPart(context: MermaidContext, source: string): boolean {
  let index = 0;
  while (index < source.length) {
    const character = source.charAt(index);
    if (context.phase === 'quoted-label') {
      if (!readMermaidLabelCharacter(context, source, index)) {
        return false;
      }
      index += 1;
    } else if (context.phase === 'blocked-quote') {
      if (character === '"') {
        context.phase = 'other';
      }
      index += 1;
    } else {
      index = readMermaidCode(context, source, index);
    }
  }
  return true;
}

/** @sideEffect Tracks literal text and label closure in `context`. */
function readMermaidLabelCharacter(context: MermaidContext, source: string, index: number): boolean {
  const character = source.charAt(index);
  context.isPlain &&= !MERMAID_MARKUP_CHARACTER.test(character) && !source.startsWith('$$', index);
  if (context.hasValue && !context.isPlain) {
    return false;
  }
  if (character === '"') {
    context.hasValue = false;
    context.phase = 'other';
  }
  return true;
}

/** @sideEffect Recognizes a standalone rectangular flowchart label in `context`. */
function readMermaidCode(context: MermaidContext, source: string, index: number): number {
  const character = source.charAt(index);
  if (character === '\n' || character === '\r') {
    context.phase = 'start';
    return index + 1;
  }
  if (context.phase === 'comment') {
    return index + 1;
  }
  if (source.startsWith('%%', index)) {
    context.phase = 'comment';
    return index + 2;
  }
  if (DIAGRAM_WHITESPACE.test(character)) {
    return index + 1;
  }
  return readMermaidNode(context, source, index);
}

/** @sideEffect Tracks a rectangular node label, at a line's start or after a plain link, in `context`. */
function readMermaidNode(context: MermaidContext, source: string, index: number): number {
  const character = source.charAt(index);
  if ((context.phase === 'start' || context.phase === 'link') && DIAGRAM_NAME_CHARACTER.test(character)) {
    const end = readDiagramNameEnd(source, index);
    context.phase = 'name';
    return end;
  }
  const linkEnd = readMermaidLinkEnd(context.phase, source, index);
  if (linkEnd !== undefined) {
    context.phase = 'link';
    return linkEnd;
  }
  context.phase = computeMermaidLabelPhase(context.phase, character);
  if (context.phase === 'quoted-label') {
    context.isPlain = true;
  }
  return index + 1;
}

/** The phase after one character that neither names a node nor links two. */
function computeMermaidLabelPhase(
  phase: MermaidContext['phase'],
  character: string
): MermaidContext['phase'] {
  if (phase === 'name' && character === '[') {
    return 'open-label';
  }
  if (phase === 'open-label' && character === '"') {
    return 'quoted-label';
  }
  return character === '"' ? 'blocked-quote' : 'other';
}

/**
 * Where a plain link that follows a node ends, if one starts at `from`.
 *
 * @sideEffect Moves `MERMAID_PLAIN_LINK`'s `lastIndex`.
 */
function readMermaidLinkEnd(
  phase: MermaidContext['phase'],
  source: string,
  from: number
): number | undefined {
  if (phase !== 'name' && phase !== 'other') {
    return undefined;
  }
  MERMAID_PLAIN_LINK.lastIndex = from;
  return MERMAID_PLAIN_LINK.test(source) ? MERMAID_PLAIN_LINK.lastIndex : undefined;
}

function readDiagramNameEnd(source: string, from: number): number {
  let to = from + 1;
  while (to < source.length && DIAGRAM_NAME_CHARACTER.test(source.charAt(to))) {
    to += 1;
  }
  return to;
}
