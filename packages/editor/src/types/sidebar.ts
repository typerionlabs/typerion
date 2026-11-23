import type {UseQueryResult} from '@tanstack/react-query';

import type {NotebookGroup, NotebookSummary} from '#/types/host.ts';

/** One notebook group's live rows and actions, shared by the column and drawer. */
export type SidebarNotebookGroup = {
  readonly group: NotebookGroup;
  readonly currentId: string | undefined;
  readonly notebooks: UseQueryResult<readonly NotebookSummary[], Error>;
  readonly onRemove: (id: string) => Promise<void>;
};

/** A sentence a notebook list shows about what is wrong, and the id that names it. */
export type ListProblem = {readonly message: string; readonly id: string};

/** The loaded rows and layout a deferred sidebar can show without its app host. */
export type SidebarPreviewGroup = Pick<
  NotebookGroup,
  'key' | 'label' | 'glyph' | 'info' | 'edit' | 'hideWhenEmpty'
> & {
  readonly notebooks: readonly NotebookSummary[] | undefined;
};
