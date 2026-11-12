import {AppShell, computeNotebookCopy, ConstantsArticle, PageFrame, useApp} from '@typerionlabs/editor/app';
import type {ConstantEntry} from '@typerionlabs/editor/app';
import {NotebookReader} from '@typerionlabs/editor/reader';
import {formatUnit, formatValue, joinUnit} from '@typerionlabs/library';
import type {ConstantsSet} from '@typerionlabs/library';
import {renameGlyph} from '@typerionlabs/ui';
import {useState} from 'react';

import type {ArticleAnswer} from '#/lib/articleAnswer.ts';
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
    <AppShell currentId={undefined}>
      <PageFrame
        title={article.title}
        heading={
          <>
            <h1 className={title}>{article.title}</h1>
            <p className={lede}>{article.summary}</p>
          </>
        }
      >
        <ConstantsArticle
          specifier={`typerion:${workspace}/${name}`}
          constants={computeConstantEntries(article.set)}
          sources={article.set.sources}
        />
      </PageFrame>
    </AppShell>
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
    <AppShell currentId={undefined}>
      <PageFrame title={article.title} actions={actions}>
        {copying.problem !== undefined && (
          <p className={problem} role="alert">
            {copying.problem}
          </p>
        )}
        <NotebookReader
          source={article.source}
          sandboxOrigin={sandboxOrigin}
          headingPlacement="readingColumn"
        />
      </PageFrame>
    </AppShell>
  );
}

/*
 * Styles.
 */

const title = css({
  fontFamily: 'heading',
  fontSize: 'title',
  fontWeight: 'title',
  color: 'text',
  overflowWrap: 'anywhere'
});

const lede = css({fontSize: 'note', color: 'text.muted', textWrap: 'balance', overflowWrap: 'break-word'});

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
