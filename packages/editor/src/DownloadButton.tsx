import {useMutation} from '@tanstack/react-query';
import type {Notebook} from '@typerionlabs/format';
import {Button, Dialog, PendingLabel, useIsHydrated} from '@typerionlabs/ui';

import {downloadNotebookText} from '#/lib/notebookDownload.ts';

export function DownloadButton({readNotebook}: {readNotebook: () => Notebook}) {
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
  return (
    <>
      <Button
        variant="quiet"
        size="sm"
        isDisabled={!isHydrated}
        isPending={download.isPending}
        onPress={() => download.mutate(readNotebook(), {onSuccess: download.reset})}
      >
        <PendingLabel isPending={download.isPending} placement="trailing">
          Download
        </PendingLabel>
      </Button>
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
    </>
  );
}
