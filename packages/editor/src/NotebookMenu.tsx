import {
  AlertDialog,
  deleteGlyph,
  IconButton,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  moreHorizontalGlyph,
  useIsHydrated
} from '@typerionlabs/ui';
import {useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';

import {useApp} from '#/AppProvider.tsx';
import type {AppContextValue} from '#/AppProvider.tsx';
import type {PageAction} from '#/types/chrome.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import type {EditorHost, NotebookMenuAction, NotebookStore, NotebookSummary} from '#/types/host.ts';

/*
 * Types.
 */

export type NotebookMenuProps = {
  readonly notebook: Pick<NotebookSummary, 'id' | 'title'>;
  readonly store: NotebookStore;
  readonly ownerKey: string | undefined;
  readonly onRemove: (id: string) => Promise<void>;
  readonly access?: DraftActionApi;
  readonly renderTrigger?: (title: string, availability: 'enabled' | 'disabled') => ReactNode;
  readonly download?: PageAction;
};

type NotebookMenuOwner = {
  readonly host: EditorHost;
  readonly store: NotebookStore;
  readonly ownerKey: string | undefined;
  readonly id: string;
};

type NotebookMenuActions = {
  readonly actions: readonly NotebookMenuAction[];
  readonly download: PageAction | undefined;
};

/*
 * Constants.
 */

const NO_ACTIONS: readonly NotebookMenuAction[] = [];

/*
 * Components.
 */

/** Queued notebook operations retire with their owning host and store. */
export function NotebookMenu(props: NotebookMenuProps) {
  const {notebook, onRemove, store, renderTrigger = renderRowTrigger, download} = props;
  const app = useApp();
  const {host} = app;
  const access = useMountedDraftAccess(props, app);
  const isHydrated = useIsHydrated();
  const {isOpen, setIsOpen, isMenuOpen, setIsMenuOpen, revision, defer} = useNotebookMenuOwner(host, props);
  const actions = host.slots?.notebookMenuActions?.(notebook, store, access) ?? NO_ACTIONS;
  const currentActions = useRef<NotebookMenuActions>({actions, download});
  const note = host.slots?.notebookMenuNote?.(notebook, store);

  useLayoutEffect(() => {
    currentActions.current = {actions, download};
  });

  const renderAction = (action: PageAction | undefined, scope: 'host' | 'download', tone?: 'danger') => {
    if (action === undefined) {
      return undefined;
    }
    return (
      <MenuItem
        key={`${scope}:${action.id}`}
        id={`${scope}:${action.id}`}
        icon={action.glyph}
        lead="icon-room"
        tone={tone}
        isDisabled={action.isDisabled === true || action.isPending === true}
        onAction={() => defer(() => activateMenuAction(currentActions.current, action.id, scope))}
      >
        {scope === 'download' ? 'Download .typerion.md' : action.label}
      </MenuItem>
    );
  };

  const title = notebook.title.trim() === '' ? 'Untitled' : notebook.title;
  const placement = props.renderTrigger === undefined ? 'bottom end' : 'bottom start';
  const trigger = renderTrigger(title, isHydrated ? 'enabled' : 'disabled');
  const menuActions = [
    ...actions.filter(action => action.tone !== 'danger').map(action => renderAction(action, 'host')),
    renderAction(download, 'download'),
    ...actions
      .filter(action => action.tone === 'danger')
      .map(action => renderAction(action, 'host', 'danger')),
    <MenuItem
      key="core:delete"
      id="core:delete"
      icon={deleteGlyph}
      tone="danger"
      onAction={() => defer(() => setIsOpen(true))}
    >
      Delete…
    </MenuItem>
  ];
  return (
    <>
      <MenuTrigger isOpen={isMenuOpen} onOpenChange={setIsMenuOpen}>
        {trigger}
        <Menu placement={placement}>
          {note === undefined ? menuActions : <MenuSection title={note}>{menuActions}</MenuSection>}
        </Menu>
      </MenuTrigger>
      <NotebookDeletionDialog
        key={revision}
        notebookId={notebook.id}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        onRemove={onRemove}
      />
    </>
  );
}

/** Keeps failed deletions retryable within one owner's confirmation. */
function NotebookDeletionDialog({
  notebookId,
  isOpen,
  onOpenChange,
  onRemove
}: {
  notebookId: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onRemove: NotebookMenuProps['onRemove'];
}) {
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const pending = useRef(false);
  const isMounted = useRef(false);
  useLayoutEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const remove = async (): Promise<void> => {
    if (pending.current) {
      return;
    }
    pending.current = true;
    setIsBusy(true);
    setProblem(undefined);
    let hasFailed = false;
    let failure: unknown;
    try {
      await onRemove(notebookId);
    } catch (error) {
      hasFailed = true;
      failure = error;
    }
    if (!isMounted.current) {
      return;
    }
    pending.current = false;
    setIsBusy(false);
    if (hasFailed) {
      setProblem(failure instanceof Error ? failure.message : 'Could not delete this notebook. Try again.');
      return;
    }
    onOpenChange(false);
  };

  return (
    <AlertDialog
      title="Delete this notebook?"
      isOpen={isOpen}
      onOpenChange={isNextOpen => {
        setProblem(undefined);
        onOpenChange(isNextOpen);
      }}
      isBusy={isBusy}
      problem={problem}
      cancelLabel="Keep it"
      actionLabel="Delete"
      tone="danger"
      onAction={() => void remove()}
    >
      You can't get it back.
    </AlertDialog>
  );
}

/*
 * Helpers.
 */

/** @sideEffect Retires dialogs and queued operations with their menu owner. */
function useNotebookMenuOwner(host: EditorHost, props: NotebookMenuProps) {
  const {store, ownerKey, notebook} = props;
  const [isOpen, setIsOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [shownOwner, setShownOwner] = useState(() => ({
    host,
    store,
    ownerKey,
    id: notebook.id,
    revision: 0
  }));
  const owner = useRef<object | undefined>(undefined);
  const deferred = useRef<number | undefined>(undefined);
  if (!checkIsSameMenuOwner(shownOwner, host, props)) {
    setShownOwner({host, store, ownerKey, id: notebook.id, revision: shownOwner.revision + 1});
    setIsOpen(false);
    setIsMenuOpen(false);
  }
  useLayoutEffect(() => {
    owner.current = shownOwner;
    return () => {
      owner.current = undefined;
      window.cancelAnimationFrame(deferred.current ?? 0);
    };
  }, [shownOwner]);
  // Let the menu restore focus before another action opens a focus scope.
  const defer = (act: () => void): void => {
    const currentOwner = owner.current;
    setIsMenuOpen(false);
    window.cancelAnimationFrame(deferred.current ?? 0);
    deferred.current = window.requestAnimationFrame(() => {
      deferred.current = window.requestAnimationFrame(() => {
        if (currentOwner !== undefined && owner.current === currentOwner) {
          act();
        }
      });
    });
  };
  return {isOpen, setIsOpen, isMenuOpen, setIsMenuOpen, revision: shownOwner.revision, defer};
}

/** @sideEffect Subscribes row actions to their store's mounted editor. */
function useMountedDraftAccess(
  {notebook, store, access}: NotebookMenuProps,
  {host, drafts}: AppContextValue
): DraftActionApi | undefined {
  const canReadRegisteredAccess = access === undefined && host.slots?.notebookMenuActions !== undefined;
  const subscribeAccess = (listener: () => void): (() => void) => {
    if (!canReadRegisteredAccess) {
      return unsubscribeNothing;
    }
    return drafts.subscribeAccess(store, notebook.id, listener);
  };
  const readAccess = (): DraftActionApi | undefined => {
    if (!canReadRegisteredAccess) {
      return undefined;
    }
    return drafts.readAccess(store, notebook.id);
  };
  const registeredAccess = useSyncExternalStore(subscribeAccess, readAccess, readAccess);
  return access ?? registeredAccess;
}
function renderRowTrigger(title: string, availability: 'enabled' | 'disabled') {
  return (
    <IconButton
      glyph={moreHorizontalGlyph}
      label={`More for ${title}`}
      variant="quiet"
      size="sm"
      isDisabled={availability === 'disabled'}
    />
  );
}

function checkIsSameMenuOwner(owner: NotebookMenuOwner, host: EditorHost, props: NotebookMenuProps): boolean {
  return (
    owner.host === host &&
    owner.store === props.store &&
    owner.ownerKey === props.ownerKey &&
    owner.id === props.notebook.id
  );
}

function checkCanActivateAction(action: PageAction | undefined, actionId: string): action is PageAction {
  return (
    action !== undefined && action.id === actionId && action.isDisabled !== true && action.isPending !== true
  );
}

/** @sideEffect Invokes the current operation rather than the item captured before focus restoration. */
function activateMenuAction(
  current: NotebookMenuActions,
  actionId: string,
  scope: 'host' | 'download'
): void {
  const action =
    scope === 'host' ? current.actions.find(candidate => candidate.id === actionId) : current.download;
  if (checkCanActivateAction(action, actionId)) {
    action.onAction();
  }
}

function unsubscribeNothing(): void {}
