/*
 * A SQL cell's query, checked by DuckDB before it runs, so an unknown column shows as the author types.
 * DuckDB loads only once an author works in a SQL cell: an edit, or focus on a connection fast enough
 * to spend its download uninvited. A reader, Preview and a notebook only opened never load it.
 */

import {computeSqlCheckRequest} from '@typerionlabs/compiler';
import type {SqlCheckRequest} from '@typerionlabs/compiler';
import type {Cell} from '@typerionlabs/format';
import {blankSqlStringsAndComments} from '@typerionlabs/format/cells';
import type {RuntimeHost, SqlCheckProblem} from '@typerionlabs/runtime';
import type {RefObject} from 'react';
import {useEffect, useEffectEvent, useRef, useState} from 'react';

import type {CellProblem} from '#/cellProblems.ts';
import {readConnectionSpeed} from '#/lib/connection.ts';
import type {CellEntry} from '#/state/cells.ts';
import type {CellRow} from '#/state/notebook.ts';
import {useEditorSelector} from '#/state/store.ts';
import type {NotebookMode} from '#/types/chrome.ts';

/*
 * Types.
 */

/**
 * A query's problems, placed in the source that was checked, against the tables it read then, which hold
 * only while both are current.
 */
export type SqlQueryProblems = {
  readonly source: string;
  readonly tables: string;
  readonly problems: readonly CellProblem[];
};

type CellEntries = Readonly<Record<string, CellEntry | undefined>>;

/*
 * Constants.
 */

const SOURCE_LABEL_PREFIX = 'Source of cell ';

const SOURCE_EDITOR_SELECTOR = `.cm-content[aria-label^="${SOURCE_LABEL_PREFIX}"]`;

const NO_ANSWERS: ReadonlyMap<string, SqlQueryProblems> = new Map();

/** A name under `cell.`, which is a table's, never the column a problem is about. */
const AFTER_CELL_PATH = /\bcell\.(?:[A-Za-z_]\w*\.)?$/i;

/** DuckDB's words for a qualified column that's missing, naming the table or alias it was read from. */
const QUALIFIED_COLUMN = /^Table "([^"]+)" does not have a column named/;

const NON_BLANK_LINE = /\S[^\n]*/;

const REGEXP_SPECIALS = /[.*+?^${}()|[\]\\]/g;

/*
 * Helpers.
 */

/**
 * Each SQL cell's query problems from DuckDB, by cell name. It checks the cell most recently edited, or
 * focused on a fast connection, once its compile check has settled with no problem of its own, and
 * checks the cell last checked again when the tables it reads change.
 * @sideEffect Listens for focus on the page, and asks the runtime to check queries.
 */
export function useSqlQueryProblems(
  rows: readonly CellRow[],
  runtime: RefObject<RuntimeHost | undefined>,
  mode: NotebookMode
): ReadonlyMap<string, SqlQueryProblems> {
  const cells = useEditorSelector(state => state.cells.entities);
  const [answers, setAnswers] = useState(NO_ANSWERS);
  const [focused, setFocused] = useState<string | undefined>(undefined);
  const checkedSources = useRef(new Map<string, {readonly opened: string; latest: string}>());
  const lastChecked = useRef<string | undefined>(undefined);
  const rowCells = rows.map(row => row.cell);
  const check = useEffectEvent((cellName: string) => {
    const request = readCheckRequest(rowCells, cells, cellName);
    if (request === undefined || checkIsAnswered(answers.get(cellName), request)) {
      return;
    }
    void runtime.current?.checkSql(request.source, request.tables).then(answer => {
      if (answer.outcome === 'unchecked') {
        return;
      }
      const problems = answer.outcome === 'problem' ? [placeProblem(request.source, answer.problem)] : [];
      const checked = {source: request.source, tables: readTablesKey(request), problems};
      setAnswers(previous => new Map(previous).set(cellName, checked));
    });
  });

  useEffect(() => {
    if (mode !== 'edit') {
      return undefined;
    }
    const noteFocus = (event: FocusEvent): void => {
      const cellName = readFocusedCell(event.target);
      // DuckDB is about 5 MB, so focus alone loads it only
      // on a fast connection. Otherwise it waits for an edit.
      if (cellName !== undefined && readConnectionSpeed() === 'fast') {
        setFocused(cellName);
      }
    };
    document.addEventListener('focusin', noteFocus);
    return () => document.removeEventListener('focusin', noteFocus);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'edit') {
      return;
    }
    const target = readEditedCell(cells, checkedSources.current) ?? focused ?? lastChecked.current;
    if (target === undefined) {
      return;
    }
    lastChecked.current = target;
    check(target);
  }, [cells, focused, mode]);

  return readCurrentAnswers(answers, rowCells, cells);
}

/** The answers that still hold: each of the source and tables its cell's query would be checked with now. */
function readCurrentAnswers(
  answers: ReadonlyMap<string, SqlQueryProblems>,
  rowCells: readonly Cell[],
  entries: CellEntries
): ReadonlyMap<string, SqlQueryProblems> {
  return new Map(
    [...answers].filter(([cellName, answer]) =>
      checkIsAnswered(answer, readCheckRequest(rowCells, entries, cellName))
    )
  );
}

function checkIsAnswered(
  answer: SqlQueryProblems | undefined,
  request: SqlCheckRequest | undefined
): boolean {
  return (
    answer !== undefined &&
    request !== undefined &&
    answer.source === request.source &&
    answer.tables === readTablesKey(request)
  );
}

function readTablesKey(request: SqlCheckRequest): string {
  return JSON.stringify(request.tables);
}

/**
 * The cell whose checked source changed this time from the one it had before, among those that have
 * changed since they opened, or none.
 * @sideEffect Records each cell's latest checked source in `sources`.
 */
function readEditedCell(
  cells: CellEntries,
  sources: Map<string, {readonly opened: string; latest: string}>
): string | undefined {
  const edited = Object.values(cells).flatMap(entry => {
    const source = entry?.checked?.source;
    if (entry === undefined || source === undefined) {
      return [];
    }
    const known = sources.get(entry.name);
    if (known === undefined) {
      sources.set(entry.name, {opened: source, latest: source});
      return [];
    }
    const isChanged = known.latest !== source;
    known.latest = source;
    return isChanged && source !== known.opened ? [entry.name] : [];
  });
  return edited.at(-1);
}

/**
 * The check for a SQL cell whose compile check found nothing, of the source that check read, or none.
 * The store's rows keep a code cell's source as it opened, so the checked source is the current one.
 */
function readCheckRequest(
  rowCells: readonly Cell[],
  entries: CellEntries,
  cellName: string
): SqlCheckRequest | undefined {
  const checked = entries[cellName]?.checked;
  if (checked === undefined || checked.problems.length > 0) {
    return undefined;
  }
  const cells = rowCells.map(cell => (cell.name === cellName ? {...cell, source: checked.source} : cell));
  return computeSqlCheckRequest(cells, cellName);
}

/** The name of the cell whose source editor `target` is, or none for anything else. */
function readFocusedCell(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) {
    return undefined;
  }
  const label = target.closest(SOURCE_EDITOR_SELECTOR)?.getAttribute('aria-label');
  return label?.slice(SOURCE_LABEL_PREFIX.length);
}

/**
 * DuckDB's problem marked where the query names what it's about, else on the query's first line with
 * anything on it. A name in a string or a comment, or a table's under `cell.`, is never the one meant,
 * and a column DuckDB says a table lacks is marked where that table reads it.
 */
function placeProblem(source: string, problem: SqlCheckProblem): CellProblem {
  const blanked = blankSqlStringsAndComments(source);
  const pattern = new RegExp(`\\b${problem.name.replace(REGEXP_SPECIALS, '\\$&')}\\b`, 'gi');
  const matches = [...blanked.matchAll(pattern)].filter(
    match => !AFTER_CELL_PATH.test(blanked.slice(0, match.index))
  );
  const qualifier = QUALIFIED_COLUMN.exec(problem.message)?.[1]?.toLowerCase();
  const qualified = matches.find(
    match => qualifier !== undefined && blanked.slice(0, match.index).toLowerCase().endsWith(`${qualifier}.`)
  );
  const marked = qualified ?? matches[0] ?? NON_BLANK_LINE.exec(blanked) ?? undefined;
  const from = marked?.index ?? 0;
  const to = from + (marked?.[0].length ?? 0);
  const before = source.slice(0, from);
  return {
    from,
    to,
    line: before.split('\n').length,
    column: from - before.lastIndexOf('\n'),
    severity: 'error',
    message: problem.message,
    code: undefined
  };
}
