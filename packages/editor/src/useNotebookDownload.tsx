import {useMutation} from '@tanstack/react-query';
import type {Notebook} from '@typerionlabs/format';
import {Button, Dialog, downloadGlyph, useIsHydrated} from '@typerionlabs/ui';
import type {ReactNode} from 'react';

import {downloadNotebookText} from '#/lib/notebookDownload.ts';
import type {PageAction} from '#/types/chrome.ts';

export const NOTEBOOK_DOWNLOAD_ACTION_ID = 'download';

export function useNotebookDownload(readNotebook: () => Notebook): {
  readonly action: PageAction;
  readonly dialog: ReactNode;
} {
  const isHydrated = useIsHydrated();
  const download = useMutation<void, unknown, Notebook>({
    mutationFn: async notebook => {
      const {writeNotebookFile} = await import('@typerionlabs/format');
      downloadNotebookText(writeNotebookFile(notebook), notebook.title);
    },
    gcTime: 0,
    networkMode: 'always',
    retry: false
  });
  return {
    action: {
      id: NOTEBOOK_DOWNLOAD_ACTION_ID,
      label: 'Download',
      glyph: downloadGlyph,
      isDisabled: !isHydrated,
      isPending: download.isPending,
      onAction: () => download.mutate(readNotebook(), {onSuccess: download.reset})
    },
    dialog: (
      <Dialog
        title="Couldn’t download this notebook"
        isOpen={download.isError}
        onOpenChange={isOpen => {
          if (!isOpen) {
            download.reset();
          }
        }}
        actions={<Button slot="close">Close</Button>}
      >
        {download.isError && (
          <p>{download.error instanceof Error ? download.error.message : String(download.error)}</p>
        )}
      </Dialog>
    )
  };
}
