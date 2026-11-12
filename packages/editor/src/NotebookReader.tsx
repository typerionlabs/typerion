import type {RuntimeHost, SandboxSeparation} from '@typerionlabs/runtime';
import {useEffect, useEffectEvent, useRef, useState} from 'react';

import {NotebookArticle} from '#/NotebookArticle.tsx';
import {restoreReaderState, runReaderProgram} from '#/readerSession.ts';
import {ReadHeading} from '#/ReadHeading.tsx';
import type {NotebookReaderSource, ReaderRuntime} from '#/types/reader.ts';
import {useNotebookRuntime} from '#/useNotebookRuntime.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type ReaderAdmission = {
  readonly runtime: RuntimeHost;
  readonly names: ReadonlySet<string>;
};

/*
 * Constants.
 */

const NO_RESTORED_CELLS: ReadonlySet<string> = new Set();

/** A prebuilt live article. Changing its immutable source starts a new reader session. */
export function NotebookReader({
  source,
  sandboxOrigin,
  separation = 'host'
}: {
  readonly source: NotebookReaderSource;
  readonly sandboxOrigin: string;
  readonly separation?: SandboxSeparation;
}) {
  const [session, setSession] = useState(() => ({source, sandboxOrigin, separation, revision: 0}));
  if (
    session.source !== source ||
    session.sandboxOrigin !== sandboxOrigin ||
    session.separation !== separation
  ) {
    setSession({source, sandboxOrigin, separation, revision: session.revision + 1});
  }
  return (
    <ReaderSession
      key={session.revision}
      source={source}
      sandboxOrigin={sandboxOrigin}
      separation={separation}
    />
  );
}

function ReaderSession({
  source,
  sandboxOrigin,
  separation
}: {
  readonly source: NotebookReaderSource;
  readonly sandboxOrigin: string;
  readonly separation: SandboxSeparation;
}) {
  const session = useNotebookRuntime(sandboxOrigin, separation, 'read');
  const {
    runs,
    runtimeRef,
    frameRef,
    frameKey,
    restartRuntime,
    listRef,
    queryTable,
    onStopCell,
    onControlChange,
    onPickRows,
    onMatchRows
  } = session;
  const admitted = useRef<ReaderAdmission | undefined>(undefined);
  const [runId, setRunId] = useState<number | undefined>(undefined);
  const cells = source.notebook.cells.map(cell => ({id: cell.name, cell}));

  /** @sideEffect Admits the complete build and associates its exact prose expressions with the run. */
  const runProgram = (admission: 'near' | 'all'): void => {
    const runtime = runtimeRef.current;
    if (runtime === undefined) {
      throw new Error('The notebook runtime is unavailable.');
    }
    const restore = admitted.current?.runtime === runtime ? NO_RESTORED_CELLS : 'all';
    const program = restoreReaderState(runtime, source.program.cells, runs.read(), restore);
    const nextRunId = runReaderProgram(
      session,
      program,
      source.program.moduleUrlByPackage,
      source.sources,
      admission,
      source.program.imports,
      sandboxOrigin,
      source.notebook.lock.data
    );
    if (nextRunId === undefined) {
      return;
    }
    const names = new Set<string>();
    for (const cell of program) {
      names.add(cell.name);
    }
    admitted.current = {runtime, names};
    setRunId(nextRunId);
  };
  const startReader = useEffectEvent(() => runProgram('near'));
  useEffect(() => {
    startReader();
  }, [frameKey]);

  const runtime: ReaderRuntime = {
    runs,
    sandboxOrigin,
    runtimeKey: frameKey,
    runId,
    onReachCell: cellName => {
      const current = admitted.current;
      if (current !== undefined && current.runtime === runtimeRef.current && current.names.has(cellName)) {
        current.runtime.startCells([cellName]);
      }
    },
    onRunCell: () => runProgram('all'),
    onStopCell,
    onControlChange,
    onQueryTable: queryTable,
    onPickRows,
    onMatchRows,
    onRetry: () => void restartRuntime()
  };
  return (
    <div className={readerColumn}>
      <ReadHeading title={source.notebook.title} summary={source.notebook.summary} />
      <NotebookArticle
        cells={cells}
        text={source.text}
        problems={source.problems}
        runtime={runtime}
        listRef={listRef}
      />
      <iframe key={frameKey} ref={frameRef} title="Notebook runtime" hidden />
    </div>
  );
}

/*
 * Styles.
 */

const readerColumn = css({
  containerName: 'article',
  containerType: 'inline-size',
  display: 'flex',
  flexDirection: 'column',
  gap: 'notebook'
});
