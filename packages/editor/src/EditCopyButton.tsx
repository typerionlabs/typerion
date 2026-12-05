import {Button, Icon, renameGlyph} from '@typerionlabs/ui';
import {useState} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {rememberCopiedCellSizing} from '#/lib/frameHeights.ts';
import {EDIT_COPY_LABEL} from '#/notebookWords.ts';
import type {ReaderBuildRecord} from '#/schemas/readerBuild.ts';
import type {EditorHost, LibraryCopyTarget} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** Where a copy stands: being made, or why the browser couldn't keep one. */
type CopyState = {readonly isPending: boolean; readonly problem?: string};

/*
 * Components.
 */

/**
 * Edit a copy, on its own beside what a host writes of the notebook, for a page that shows a library
 * notebook outside its article. It copies as the article's own Edit a copy does.
 */
export function EditCopyButton({text}: {readonly text: string}) {
  const copy = useNotebookCopy(text, undefined, undefined);
  return (
    <>
      <Button variant="secondary" isPending={copy.isPending} onPress={() => void copy.editCopy()}>
        <Icon glyph={renameGlyph} size="label" />
        {EDIT_COPY_LABEL}
      </Button>
      <CopyProblem problem={copy.problem} />
    </>
  );
}

/** Why a copy or a download failed, where the page shows it. */
export function CopyProblem({problem: message}: {readonly problem: string | undefined}) {
  if (message === undefined) {
    return null;
  }
  return (
    <p className={problem} role="alert">
      {message}
    </p>
  );
}

/*
 * Styles.
 */

const problem = css({fontSize: 'note', color: 'danger'});

/*
 * Hooks.
 */

/**
 * Makes an editable copy of a library notebook's `text` and opens it in the editor.
 * @sideEffect Creates a notebook and retains its layout hints before navigation.
 */
export function useNotebookCopy(
  text: string,
  captureCopyTarget: (() => LibraryCopyTarget) | undefined,
  record: ReaderBuildRecord | undefined
) {
  const {host} = useApp();
  const [state, setState] = useState<CopyState>({isPending: false});
  const editCopy = async (): Promise<void> => {
    setState({isPending: true});
    try {
      const target = captureCopyTarget === undefined ? captureHostCopyTarget(host) : captureCopyTarget();
      const computeSandboxOrigin = host.sandboxOrigin;
      // Reading the notebook file loads its YAML and TOML parsers, which only a copy needs.
      const {computeNotebookCopy} = await import('#/notebookCopy.ts');
      const notebook = computeNotebookCopy(text);
      const {id} = await target.store.create(notebook);
      const cells = new Map(notebook.cells.map(cell => [cell.name, cell]));
      for (const [name, result] of record?.cells ?? []) {
        const cell = cells.get(name);
        if (cell !== undefined && result.sizing !== undefined) {
          rememberCopiedCellSizing(computeSandboxOrigin(id, target.store), cell, result.sizing);
        }
      }
      target.navigateToCopy(id);
    } catch (error) {
      setState({
        isPending: false,
        problem: `This browser couldn’t keep a copy. ${error instanceof Error ? error.message : String(error)}`
      });
    }
  };
  return {
    ...state,
    editCopy,
    setProblem: (message: string) => setState({isPending: false, problem: message})
  };
}

/*
 * Helpers.
 */

/** Pins the store and routing functions before asynchronous copy preparation. */
function captureHostCopyTarget({store, navigate, paths: {edit}}: EditorHost): LibraryCopyTarget {
  return {store, navigateToCopy: id => navigate(edit(id))};
}
