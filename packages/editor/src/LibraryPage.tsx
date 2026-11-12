import type {SourceRecord} from '@typerionlabs/format/references';
import {Notice, renameGlyph} from '@typerionlabs/ui';
import {useState} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {ConstantsArticle} from '#/ConstantsArticle.tsx';
import type {ConstantEntry} from '#/ConstantsArticle.tsx';
import {NotebookReader} from '#/NotebookReader.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {PageHeading} from '#/PageHeading.tsx';
import type {ReaderBuildReading} from '#/schemas/readerBuild.ts';
import {css} from '#styled-system/css/index.js';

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
  sandboxOrigin
}: {
  readonly article: LibraryPageArticle;
  /** The sandbox the article's cells run in. */
  readonly sandboxOrigin: string;
}) {
  if (article.kind === 'notebook') {
    return <NotebookPage article={article} sandboxOrigin={sandboxOrigin} />;
  }
  return (
    <PageFrame title={article.title} heading={<PageHeading title={article.title} lede={article.summary} />}>
      <ConstantsArticle specifier={article.specifier} constants={article.entries} sources={article.sources} />
    </PageFrame>
  );
}

/** A notebook as an article, which draws its own title and summary, as every reader does. */
function NotebookPage({
  article,
  sandboxOrigin
}: {
  readonly article: Extract<LibraryPageArticle, {kind: 'notebook'}>;
  readonly sandboxOrigin: string;
}) {
  const {host} = useApp();
  const [copying, setCopying] = useState<{isPending: boolean; problem?: string}>({isPending: false});
  const editCopy = async (): Promise<void> => {
    setCopying({isPending: true});
    try {
      // Reading the notebook file loads its YAML and TOML parsers, which only a copy needs.
      const {computeNotebookCopy} = await import('#/notebookCopy.ts');
      const {id} = await host.store.create(computeNotebookCopy(article.text));
      host.navigate(host.paths.edit(id));
    } catch (error) {
      setCopying({
        isPending: false,
        problem: `This browser couldn’t keep a copy. ${error instanceof Error ? error.message : String(error)}`
      });
    }
  };
  const actions = [
    {
      id: 'edit-copy',
      label: 'Edit a copy',
      glyph: renameGlyph,
      isPending: copying.isPending,
      onAction: () => void editCopy()
    }
  ];
  return (
    <PageFrame title={article.title} actions={actions}>
      {copying.problem !== undefined && (
        <p className={problem} role="alert">
          {copying.problem}
        </p>
      )}
      <ArticleReading reading={article.reading} sandboxOrigin={sandboxOrigin} />
    </PageFrame>
  );
}

/** A library notebook's build as the reader draws it, or, for one core can't read, core's own reason. */
export function ArticleReading({
  reading,
  sandboxOrigin
}: {
  readonly reading: ReaderBuildReading;
  readonly sandboxOrigin: string;
}) {
  if (reading.kind !== 'read') {
    return (
      <Notice role="alert">
        <p>{reading.message}</p>
      </Notice>
    );
  }
  return (
    <NotebookReader source={reading.source} sandboxOrigin={sandboxOrigin} headingPlacement="readingColumn" />
  );
}

/*
 * Styles.
 */

const problem = css({fontSize: 'note', color: 'danger'});
