import type {SourceRecord} from '@typerionlabs/format/references';
import type {SandboxSeparation} from '@typerionlabs/runtime';
import type {RecordedViewSnapshot} from '@typerionlabs/runtime/recording';
import {AlertNotice, downloadGlyph, renameGlyph} from '@typerionlabs/ui';
import type {ReactNode} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {ConstantsArticle} from '#/ConstantsArticle.tsx';
import type {ConstantEntry} from '#/ConstantsArticle.tsx';
import {CopyProblem, useNotebookCopy} from '#/EditCopyButton.tsx';
import {downloadNotebookText} from '#/lib/notebookDownload.ts';
import {NotebookReader} from '#/NotebookReader.tsx';
import {EDIT_COPY_LABEL} from '#/notebookWords.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {PageHeading} from '#/PageHeading.tsx';
import type {ReadRecordedFigure} from '#/recordedFigures.ts';
import type {ReadRecordedTable} from '#/recordedTables.ts';
import type {ReaderBuildReading, ReaderBuildRecord} from '#/schemas/readerBuild.ts';
import type {LibraryCopyTarget} from '#/types/host.ts';
import type {LinkedDefinition} from '#/types/reader.ts';

/*
 * Types.
 */

/** What a library address shows: a notebook as an article, or a constants set as its values. */
export type LibraryPageArticle =
  | {
      readonly kind: 'notebook';
      readonly title: string;
      readonly summary: string;
      /** The notebook file's text, which a copy is made from. */
      readonly text: string;
      /** Its build as core read it, or why it can't be shown. */
      readonly reading: ReaderBuildReading;
    }
  | {
      readonly kind: 'constants';
      readonly title: string;
      readonly summary: string;
      /** The specifier a notebook imports the set by. */
      readonly specifier: string;
      readonly entries: readonly ConstantEntry[];
      readonly sources: readonly SourceRecord[];
    };

/*
 * Components.
 */

/**
 * A library node's page: a notebook as a read-only article, which a reader edits as a copy of their own,
 * or a constants set as its values.
 */
export function LibraryPage({
  article,
  path,
  sandboxOrigin,
  captureCopyTarget,
  readRecordedTable,
  readRecordedFigure,
  recordedFigureImageURL,
  linkedDefinition
}: {
  readonly article: LibraryPageArticle;
  /** The host's link back to the section that lists this built-in page. */
  readonly path?: ReactNode;
  /** The sandbox the article's cells run in. */
  readonly sandboxOrigin: string;
  /** Captures the copy's store and destination synchronously when the reader chooses Edit a copy. */
  readonly captureCopyTarget?: () => LibraryCopyTarget;
  /**
   * Reads a whole table the article's record names, by its hash. With it, a reader queries a recorded
   * table before its cell runs.
   */
  readonly readRecordedTable?: ReadRecordedTable;
  /** Reads a record's figure file by its hash. Required for records with deferred figures. */
  readonly readRecordedFigure?: ReadRecordedFigure;
  readonly recordedFigureImageURL?: (hash: string) => string | undefined;
  /**
   * A definition the page's address names, as `?definition=computeGlowColor`, which a notebook's article
   * shows once. A constants set lists every constant at once, so it has none to show.
   */
  readonly linkedDefinition?: LinkedDefinition;
}) {
  if (article.kind === 'notebook') {
    return (
      <NotebookPage
        article={article}
        path={path}
        sandboxOrigin={sandboxOrigin}
        captureCopyTarget={captureCopyTarget}
        readRecordedTable={readRecordedTable}
        readRecordedFigure={readRecordedFigure}
        recordedFigureImageURL={recordedFigureImageURL}
        linkedDefinition={linkedDefinition}
      />
    );
  }
  return (
    <PageFrame
      title={article.title}
      titleMenu={path}
      heading={<PageHeading title={article.title} lede={article.summary} />}
    >
      <ConstantsArticle specifier={article.specifier} constants={article.entries} sources={article.sources} />
    </PageFrame>
  );
}

/** A notebook as an article, which draws its own title and summary, as every reader does. */
function NotebookPage({
  article,
  path,
  sandboxOrigin,
  captureCopyTarget,
  readRecordedTable,
  readRecordedFigure,
  recordedFigureImageURL,
  linkedDefinition
}: {
  readonly article: Extract<LibraryPageArticle, {kind: 'notebook'}>;
  readonly path: ReactNode;
  readonly sandboxOrigin: string;
  readonly captureCopyTarget: (() => LibraryCopyTarget) | undefined;
  readonly readRecordedTable: ReadRecordedTable | undefined;
  readonly readRecordedFigure: ReadRecordedFigure | undefined;
  readonly recordedFigureImageURL: ((hash: string) => string | undefined) | undefined;
  readonly linkedDefinition: LinkedDefinition | undefined;
}) {
  const {host} = useApp();
  const record = article.reading.kind === 'read' ? article.reading.record : undefined;
  const copying = useNotebookCopy(article.text, captureCopyTarget, {
    record,
    readFigure: readRecordedFigure,
    pictureURL: recordedFigureImageURL
  });
  // The article's file as published, which a reader can keep or open elsewhere without a copy.
  const download = (): void => {
    try {
      downloadNotebookText(article.text, article.title);
    } catch (error) {
      copying.setProblem(
        `Couldn’t download this notebook. ${error instanceof Error ? error.message : String(error)}`
      );
    }
  };
  const actions = [
    {
      id: 'edit-copy',
      label: EDIT_COPY_LABEL,
      glyph: renameGlyph,
      isPending: copying.isPending,
      onAction: () => void copying.editCopy()
    },
    {id: 'download', label: 'Download', glyph: downloadGlyph, onAction: download}
  ];
  return (
    <PageFrame title={article.title} titleMenu={path} actions={actions}>
      <CopyProblem problem={copying.problem} />
      <ArticleReading
        reading={article.reading}
        sandboxOrigin={sandboxOrigin}
        separation={host.sandboxSeparation}
        readRecordedTable={readRecordedTable}
        readRecordedFigure={readRecordedFigure}
        recordedFigureImageURL={recordedFigureImageURL}
        linkedDefinition={linkedDefinition}
      />
    </PageFrame>
  );
}

/**
 * A library notebook's build as the reader draws it, from its record when it has one, or, for one core
 * can't read, core's own reason.
 */
export function ArticleReading({
  reading,
  sandboxOrigin,
  separation,
  readRecordedTable,
  readRecordedFigure,
  recordedFigureImageURL,
  linkedDefinition
}: {
  readonly reading: ReaderBuildReading;
  readonly sandboxOrigin: string;
  readonly separation?: SandboxSeparation;
  readonly readRecordedTable?: ReadRecordedTable;
  readonly readRecordedFigure?: ReadRecordedFigure;
  readonly recordedFigureImageURL?: (hash: string) => string | undefined;
  readonly linkedDefinition?: LinkedDefinition;
}) {
  if (reading.kind !== 'read') {
    return (
      <AlertNotice>
        <p>{reading.message}</p>
      </AlertNotice>
    );
  }
  const {source, recording, record} = reading;
  const cellNames = new Set(source.page.cells.map(cell => cell.name));
  return (
    <NotebookReader
      source={source}
      sandboxOrigin={sandboxOrigin}
      separation={separation}
      recordingIdentity={recording === undefined ? undefined : {...recording, cellNames}}
      record={readRecord(record)}
      readRecordedTable={readRecordedTable}
      readRecordedFigure={readRecordedFigure}
      recordedFigureImageURL={recordedFigureImageURL}
      linkedDefinition={linkedDefinition}
    />
  );
}

/*
 * Helpers.
 */

/** A record as its host handed it over, with its cells looked up by name as a reader does. */
function readRecord(record: ReaderBuildRecord | undefined): RecordedViewSnapshot | undefined {
  if (record === undefined) {
    return undefined;
  }
  return {...record, cells: new Map(record.cells)};
}
