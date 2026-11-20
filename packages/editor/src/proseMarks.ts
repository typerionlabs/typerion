/*
 * The marks prose makes in a text cell's editor: each `${…}` colored as the TypeScript it is, and
 * citations and notes set apart. Marks are found by the scanner that draws them, so the editor and the
 * page agree on what is a citation, a note or a value.
 */

import {typescriptLanguage} from '@codemirror/lang-javascript';
import type {HighlightStyle} from '@codemirror/language';
import {StateField} from '@codemirror/state';
import type {Extension, Range} from '@codemirror/state';
import {Decoration, EditorView} from '@codemirror/view';
import type {DecorationSet} from '@codemirror/view';
import {highlightTree} from '@lezer/highlight';
import {splitTextCell} from '@typerionlabs/format/cells';
import type {TextPlaceholder, TextSegment} from '@typerionlabs/format/cells';

/*
 * Constants.
 */

/** The `${` that opens a live value and the `}` that closes it. */
const VALUE_OPEN_LENGTH = 2;
const VALUE_CLOSE_LENGTH = 1;

/** A note definition's label runs past its id to the `]:` after it. */
const NOTE_LABEL_TAIL = 2;

const valueMark = Decoration.mark({class: 'cm-prose-value'});
const valueDelimiterMark = Decoration.mark({class: 'cm-prose-value-delimiter'});
const citationMark = Decoration.mark({class: 'cm-prose-citation'});
const noteMark = Decoration.mark({class: 'cm-prose-note'});

/*
 * Helpers.
 */

/** A text cell's marks, its values colored by `highlightStyle` as a code cell colors them. */
export function proseMarks(highlightStyle: HighlightStyle): Extension {
  return StateField.define<DecorationSet>({
    create: state => computeMarks(state.doc.toString(), highlightStyle),
    update: (marks, transaction) =>
      transaction.docChanged ? computeMarks(transaction.state.doc.toString(), highlightStyle) : marks,
    provide: field => EditorView.decorations.from(field)
  });
}

function computeMarks(source: string, highlightStyle: HighlightStyle): DecorationSet {
  return Decoration.set(listMarks(splitTextCell(source), 0, highlightStyle), true);
}

function listMarks(
  segments: readonly TextSegment[],
  offset: number,
  highlightStyle: HighlightStyle
): readonly Range<Decoration>[] {
  return segments.flatMap((segment): readonly Range<Decoration>[] => {
    if ('placeholder' in segment) {
      return markValue(segment.placeholder, offset, highlightStyle);
    }
    if ('math' in segment || 'diagram' in segment) {
      const {parts} = 'math' in segment ? segment.math : segment.diagram;
      return parts.flatMap(part => (typeof part === 'string' ? [] : markValue(part, offset, highlightStyle)));
    }
    if ('citations' in segment) {
      return segment.citations.map(citation =>
        citationMark.range(offset + citation.from, offset + citation.to)
      );
    }
    if ('noteReference' in segment) {
      return [noteMark.range(offset + segment.from, offset + segment.to)];
    }
    if ('noteDefinition' in segment) {
      const {from, idTo, content, contentFrom} = segment.noteDefinition;
      return [
        noteMark.range(offset + from, offset + idTo + NOTE_LABEL_TAIL),
        ...listMarks(splitTextCell(content), offset + contentFrom, highlightStyle)
      ];
    }
    return [];
  });
}

/** A value's `${` and `}`, and its TypeScript colored as a code cell colors it. */
function markValue(
  value: TextPlaceholder,
  offset: number,
  highlightStyle: HighlightStyle
): readonly Range<Decoration>[] {
  const from = offset + value.from;
  const to = offset + value.to;
  const expressionFrom = from + VALUE_OPEN_LENGTH;
  const expression = value.expression;
  const colored: Range<Decoration>[] = [];
  highlightTree(
    typescriptLanguage.parser.parse(expression),
    highlightStyle,
    (tokenFrom, tokenTo, classes) => {
      colored.push(
        Decoration.mark({class: classes}).range(expressionFrom + tokenFrom, expressionFrom + tokenTo)
      );
    }
  );
  return [
    valueMark.range(from, to),
    valueDelimiterMark.range(from, expressionFrom),
    ...colored,
    valueDelimiterMark.range(to - VALUE_CLOSE_LENGTH, to)
  ];
}
