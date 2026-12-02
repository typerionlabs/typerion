import type {Cell, ViewShell} from '@typerionlabs/format';
import {TabBar} from '@typerionlabs/ui';
import {useEffect, useRef} from 'react';

import {CellEditor} from '#/CellEditor.tsx';
import type {CellEditorView} from '#/cellEditorView.ts';
import type {CellProblem} from '#/cellProblems.ts';
import type {CellEditorLinks} from '#/types/source.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const NO_PROBLEMS: readonly CellProblem[] = [];

/*
 * Components.
 */

/**
 * A view cell's editors in tabs: its TypeScript, then its shell's HTML and CSS, as the reader's tabs
 * show them. Every tab stays mounted, so each editor keeps its undo history while another shows.
 */
export function ViewCellEditors({
  cell,
  shell,
  readSource,
  problems,
  checkedSource,
  links,
  onShellChange
}: {
  readonly cell: Cell;
  readonly shell: ViewShell;
  readonly readSource: () => string;
  readonly problems: readonly CellProblem[];
  readonly checkedSource: string | undefined;
  readonly links: CellEditorLinks;
  readonly onShellChange: (part: keyof ViewShell, text: string) => void;
}) {
  const tabs = (
    <TabBar
      label={`Editors for cell ${cell.name}`}
      defaultValue="ts"
      tabs={[
        {
          value: 'ts',
          label: 'TS',
          panel: (
            <CellEditor
              cell={cell}
              readSource={readSource}
              problems={problems}
              checkedSource={checkedSource}
              links={links}
            />
          )
        },
        {
          value: 'html',
          label: 'HTML',
          panel: (
            <ShellEditor
              cellName={cell.name}
              part="html"
              text={shell.html}
              onRun={links.onRun}
              onShellChange={onShellChange}
            />
          )
        },
        {
          value: 'css',
          label: 'CSS',
          panel: (
            <ShellEditor
              cellName={cell.name}
              part="css"
              text={shell.css}
              onRun={links.onRun}
              onShellChange={onShellChange}
            />
          )
        }
      ]}
    />
  );
  return <div className={viewEditors}>{tabs}</div>;
}

/**
 * One part of a view's shell. Its text follows the notebook, so a saved change from elsewhere, such as
 * another tab's, replaces what the editor shows rather than being typed over.
 */
function ShellEditor({
  cellName,
  part,
  text,
  onRun,
  onShellChange
}: {
  readonly cellName: string;
  readonly part: keyof ViewShell;
  readonly text: string;
  readonly onRun: () => void;
  readonly onShellChange: (part: keyof ViewShell, text: string) => void;
}) {
  const viewRef = useRef<CellEditorView | undefined>(undefined);
  // The text the editor last reported, which the notebook echoes back unchanged.
  const heardRef = useRef(text);
  useEffect(() => {
    if (text !== heardRef.current) {
      heardRef.current = text;
      viewRef.current?.replaceSource(text);
    }
  }, [text]);
  const links: CellEditorLinks<CellEditorView> = {
    onSourceChange: next => {
      heardRef.current = next;
      onShellChange(part, next);
    },
    onRun,
    languageService: undefined,
    onViewChange: view => {
      viewRef.current = view;
    }
  };
  return (
    <CellEditor
      cell={{name: cellName, language: part, source: text}}
      readSource={() => text}
      problems={NO_PROBLEMS}
      checkedSource={undefined}
      links={links}
    />
  );
}

/*
 * Styles.
 */

const viewEditors = css({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 'none',
  '& > *, & > * > [role=group], & [data-cell-editor]': {flex: '1'}
});
