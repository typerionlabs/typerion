import {ConstantsArticle, PageFrame, PageHeading, useApp} from '@typerionlabs/editor/app';
import type {ConstantEntry} from '@typerionlabs/editor/app';
import {NotebookReader} from '@typerionlabs/editor/reader';
import type {ReaderBuildReading} from '@typerionlabs/editor/schemas';
import {formatUnit, formatValue, joinUnit} from '@typerionlabs/library';
import type {ConstantsSet} from '@typerionlabs/library';
import {Notice, renameGlyph} from '@typerionlabs/ui';
import {useState} from 'react';

import type {ArticleAnswer} from '#/lib/libraryArticleRpc.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/**
 * A library node's page: a notebook as a read-only article, which a reader edits as a copy of their own,
 * or a constants set as its values.
 */
export function LibraryPage({
  workspace,
  name,
  answer
}: {
  readonly workspace: string;
  readonly name: string;
  readonly answer: ArticleAnswer;
}) {
  const {article, sandboxOrigin} = answer;
  if (article.kind === 'notebook') {
    return <NotebookPage article={article} sandboxOrigin={sandboxOrigin} />;
  }
  return (
    <PageFrame title={article.title} heading={<PageHeading title={article.title} lede={article.summary} />}>
      <ConstantsArticle
        specifier={`typerion:${workspace}/${name}`}
        constants={computeConstantEntries(article.set)}
        sources={article.set.sources}
      />
    </PageFrame>
  );
}

/** A notebook as an article, which draws its own title and summary, as every reader does. */
function NotebookPage({
  article,
  sandboxOrigin
}: {
  readonly article: Extract<ArticleAnswer['article'], {kind: 'notebook'}>;
  readonly sandboxOrigin: string;
}) {
  const {host} = useApp();
  const [copying, setCopying] = useState<{isPending: boolean; problem?: string}>({isPending: false});
  const editCopy = async (): Promise<void> => {
    setCopying({isPending: true});
    try {
      // Reading the notebook file loads its YAML and TOML parsers, which only a copy needs.
      const {computeNotebookCopy} = await import('@typerionlabs/editor/notebook-copy');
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

/*
 * Helpers.
 */

/** A set's values as the page writes them: each with its unit, in the set's own order. */
function computeConstantEntries(set: ConstantsSet): readonly ConstantEntry[] {
  return set.constants.map(constant => ({
    name: constant.name,
    value: joinUnit(formatValue(constant.value), formatUnit(constant.unit)),
    description: constant.description,
    source: constant.source,
    cites: constant.cites
  }));
}
