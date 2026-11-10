import {
  AlertDialog,
  deleteGlyph,
  IconButton,
  Menu,
  MenuItem,
  MenuTrigger,
  moreHorizontalGlyph,
  useIsHydrated
} from '@typerionlabs/ui';
import {useLayoutEffect, useRef, useState} from 'react';

import {useApp} from '#/AppProvider.tsx';
import type {NotebookSummary} from '#/types/host.ts';

/** Keeps a failed deletion open so its author can retry without losing context. */
export function NotebookRowMenu({
  notebook,
  onRemove
}: {
  readonly notebook: NotebookSummary;
  readonly onRemove: (id: string) => Promise<void>;
}) {
  const {host} = useApp();
  const store = host.store;
  const isHydrated = useIsHydrated();
  const [isOpen, setIsOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [shownOwner, setShownOwner] = useState(() => ({store, id: notebook.id}));
  const owner = useRef<object | undefined>(undefined);
  const pending = useRef(false);
  if (shownOwner.store !== store || shownOwner.id !== notebook.id) {
    setShownOwner({store, id: notebook.id});
    setIsOpen(false);
    setIsBusy(false);
    setProblem(undefined);
  }

  useLayoutEffect(() => {
    owner.current = shownOwner;
    pending.current = false;
    return () => {
      owner.current = undefined;
    };
  }, [shownOwner]);

  const remove = async (): Promise<void> => {
    if (pending.current) {
      return;
    }
    const currentOwner = owner.current;
    pending.current = true;
    setIsBusy(true);
    setProblem(undefined);
    let hasFailed = false;
    let failure: unknown;
    try {
      await onRemove(notebook.id);
    } catch (error) {
      hasFailed = true;
      failure = error;
    }
    if (owner.current !== currentOwner || currentOwner === undefined) {
      return;
    }
    pending.current = false;
    setIsBusy(false);
    if (hasFailed) {
      setProblem(failure instanceof Error ? failure.message : 'Could not delete this notebook. Try again.');
      return;
    }
    setIsOpen(false);
  };

  const title = notebook.title.trim() === '' ? 'Untitled' : notebook.title;
  return (
    <>
      <MenuTrigger>
        <IconButton
          glyph={moreHorizontalGlyph}
          label={`More for ${title}`}
          variant="quiet"
          size="sm"
          isDisabled={!isHydrated}
        />
        <Menu
          placement="bottom end"
          onAction={() => {
            setProblem(undefined);
            setIsOpen(true);
          }}
        >
          <MenuItem id="delete" icon={deleteGlyph} tone="danger">
            Delete…
          </MenuItem>
        </Menu>
      </MenuTrigger>
      <AlertDialog
        title="Delete this notebook?"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        isBusy={isBusy}
        problem={problem}
        cancelLabel="Keep it"
        actionLabel="Delete"
        tone="danger"
        onAction={() => void remove()}
      >
        You can't get it back.
      </AlertDialog>
    </>
  );
}
