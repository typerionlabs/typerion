import {InlineCode, NativeButton} from '@typerionlabs/ui';
import {useId, useState} from 'react';

import {CellEditor} from '#/CellEditor.tsx';
import type {CellEditorView} from '#/cellEditorView.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {sectionHeading} from '#/lib/sectionHeading.ts';
import {createSourceEditorSpanMapper} from '#/lib/sourceCoordinates.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const NO_PROBLEMS: readonly CellProblem[] = [];

/*
 * Components.
 */

/** The notebook's BibTeX sources, edited with the same keyboard and history as its cells. */
export function SourcesEditor({
  source,
  readSource,
  problems = NO_PROBLEMS,
  checkedSource = source,
  onSourceChange,
  onRun,
  onViewChange,
  onFocusRequested
}: {
  readonly source: string;
  readonly readSource: () => string;
  readonly problems?: readonly CellProblem[];
  readonly checkedSource?: string;
  readonly onSourceChange: (source: string) => void;
  readonly onRun: () => void;
  readonly onViewChange?: (view: CellEditorView | undefined) => void;
  readonly onFocusRequested?: () => void;
}) {
  const headingId = useId();
  const [view, setView] = useState<CellEditorView | undefined>(undefined);
  const editorProblems = problems.map(createSourceEditorSpanMapper(checkedSource));
  return (
    <section className={sourcesSection} aria-labelledby={headingId}>
      <h2 className={sectionHeading} id={headingId}>
        Sources
      </h2>
      <p className={sourcesHint}>
        BibTeX entries, pasted from a reference manager or written out. Cite one in text as{' '}
        <InlineCode>[@key]</InlineCode>, or <InlineCode>[@key, p. 3]</InlineCode> for a place in it.
      </p>
      <div className={sourcesBody}>
        <CellEditor
          cell={{name: 'sources', language: 'bibtex', source}}
          readSource={readSource}
          problems={editorProblems}
          checkedSource={checkedSource}
          links={{
            onSourceChange,
            onRun,
            languageService: undefined,
            onViewChange: next => {
              setView(next);
              onViewChange?.(next);
            }
          }}
        />
        {problems.length > 0 && (
          <ul className={problemList} aria-label="Source problems">
            {editorProblems.map(problem => (
              <li key={`${problem.from}:${problem.to}:${problem.message}`}>
                <NativeButton
                  variant="quiet"
                  size="sm"
                  className={problemButton}
                  isDisabled={view === undefined}
                  onPress={() => {
                    onFocusRequested?.();
                    view?.reveal(problem, 'focus');
                  }}
                >
                  <span className={problemLocation}>
                    {problem.line}:{problem.column}
                  </span>{' '}
                  {problem.message}
                </NativeButton>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/*
 * Styles.
 */

const sourcesSection = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'cell.block',
  marginTop: 'notebook.cells',
  minWidth: 'none'
});

const sourcesHint = css({fontSize: 'code', color: 'text.muted'});

const sourcesBody = css({
  overflow: 'hidden',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'card',
  backgroundColor: 'surface',
  _moreContrast: {borderWidth: 'control.more'}
});

const problemList = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'problems.gap',
  paddingBlock: 'problems.block',
  paddingInline: 'cell.inline',
  borderTopWidth: 'control',
  borderTopStyle: 'solid',
  borderTopColor: 'border'
});

const problemButton = css({
  height: 'auto',
  maxWidth: 'fill',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  textAlign: 'start',
  justifyContent: 'start',
  fontSize: 'code'
});

const problemLocation = css({fontFamily: 'code', color: 'text.muted'});
