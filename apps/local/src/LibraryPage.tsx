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
  const {host} = useApp();
  const [copying, setCopying] = useState<{isPending: boolean; problem?: string}>({isPending: false});
  const editCopy = async (text: string): Promise<void> => {
    setCopying({isPending: true});
    try {
      const {id} = await host.store.create(computeNotebookCopy(text));
      host.navigate(host.paths.edit(id));
    } catch (error) {
      setCopying({
        isPending: false,
        problem: `This browser couldn’t keep a copy. ${error instanceof Error ? error.message : String(error)}`
      });
    }
  };
  const actions =
    article.kind === 'notebook'
      ? [
          {
            id: 'edit-copy',
            label: 'Edit a copy',
            glyph: renameGlyph,
            isPending: copying.isPending,
            onAction: () => void editCopy(article.text)
          }
        ]
      : undefined;
  return (
    <AppShell currentId={undefined}>
      <PageFrame
        title={article.title}
        actions={actions}
        heading={
          // An article draws its own title and summary, as every reader does.
          article.kind === 'notebook' ? undefined : (
            <>
              <h1 className={title}>{article.title}</h1>
              <p className={lede}>{article.summary}</p>
            </>
          )
        }
      >
        {copying.problem !== undefined && (
          <p className={problem} role="alert">
            {copying.problem}
          </p>
        )}
        {article.kind === 'notebook' ? (
          <NotebookReader source={article.source} sandboxOrigin={sandboxOrigin} />
        ) : (
          <ConstantsArticle
            specifier={`typerion:${workspace}/${name}`}
            constants={computeConstantEntries(article.set)}
            sources={article.set.sources}
          />
        )}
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
