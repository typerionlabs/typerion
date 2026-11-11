import type {UseQueryResult} from '@tanstack/react-query';

import type {NotebookGroup, NotebookSummary} from '#/types/host.ts';

/** One notebook group's live rows and actions, shared by the column and drawer. */
export type SidebarNotebookGroup = {
  readonly group: NotebookGroup;
  readonly currentId: string | undefined;
  readonly notebooks: UseQueryResult<readonly NotebookSummary[], Error>;
  readonly onRemove: (id: string) => Promise<void>;
};
