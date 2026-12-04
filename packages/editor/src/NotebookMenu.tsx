import {
  AlertDialog,
  checkGlyph,
  LINK_COPIED,
  deleteGlyph,
  IconButton,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  moreHorizontalGlyph,
  useCopyConfirmation
} from '@typerionlabs/ui';
import type {Glyph} from '@typerionlabs/ui';
import {useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject} from 'react';
import {createPortal} from 'react-dom';

import {useApp} from '#/AppProvider.tsx';
import type {AppContextValue} from '#/AppProvider.tsx';
import {chooseHostWords} from '#/lib/hostWords.ts';
import type {PageAction} from '#/types/chrome.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import type {EditorHost, NotebookMenuAction, NotebookStore, NotebookSummary} from '#/types/host.ts';
import {css, cva} from '#styled-system/css/index.js';

/*
 * Types.
 */

export type NotebookMenuProps = {
  readonly notebook: Pick<NotebookSummary, 'id' | 'title'>;
  readonly store: NotebookStore;
  readonly ownerKey: string | undefined;
  readonly onRemove: (id: string) => Promise<void>;
  readonly access?: DraftActionApi;
  readonly triggerId?: string;
  readonly earlyAction?: string;
  readonly renderTrigger?: (title: string, confirmationGlyph: Glyph | undefined) => ReactNode;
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

type NotebookActionResult = ReturnType<NotebookMenuAction['onAction']>;

/*
 * Constants.
 */

const NO_ACTIONS: readonly NotebookMenuAction[] = [];

const DELETION_HEADING = 'Delete this notebook?';

const DELETION_CONSEQUENCE = "You can't get it back.";

/*
 * Components.
 */

/** Queued notebook operations retire with their owning host and store. */
export function NotebookMenu(props: NotebookMenuProps) {
  const {notebook, onRemove, store, renderTrigger, download} = props;
  const app = useApp();
  const {host} = app;
  const access = useMountedDraftAccess(props, app);
  const {isOpen, setIsOpen, isMenuOpen, setIsMenuOpen, revision, defer, result, confirmation, clearResult} =
    useNotebookMenuOwner(host, props);
  const {content, refresh} = useNotebookMenuContent(host, notebook, store, access);
  const {actions, note, heading, consequence} = content;
  const currentActions = useRef<NotebookMenuActions>({actions, download});
  const triggerSlot = useRef<HTMLSpanElement>(null);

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
        onFocus={action.onPrepare}
        onHoverStart={action.onPrepare}
        onPressStart={action.onPrepare}
        onAction={() =>
          defer(() => activateMenuAction(currentActions.current, action.id, scope, triggerSlot.current))
        }
      >
        {scope === 'download' ? 'Download .typerion.md' : action.label}
      </MenuItem>
    );
  };

  const title = notebook.title.trim() === '' ? 'Untitled' : notebook.title;
  const placement = props.renderTrigger === undefined ? 'bottom end' : 'bottom start';
  const confirmationGlyph = confirmation.isCopied ? checkGlyph : undefined;
  const trigger =
    renderTrigger === undefined
      ? renderRowTrigger(title, props.triggerId, props.earlyAction, confirmationGlyph)
      : renderTrigger(title, confirmationGlyph);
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
  const menu = (
    <MenuTrigger
      isOpen={isMenuOpen}
      onOpenChange={isNextOpen => {
        if (isNextOpen) {
          refresh();
          clearResult();
        }
        setIsMenuOpen(isNextOpen);
      }}
    >
      <span ref={triggerSlot} className={triggerSlotStyle}>
        {trigger}
      </span>
      <Menu placement={placement}>
        {note === undefined ? menuActions : <MenuSection title={note}>{menuActions}</MenuSection>}
      </Menu>
    </MenuTrigger>
  );
  return (
    <>
      <NotebookMenuFeedback
        isEnabled={host.slots?.notebookMenuActions !== undefined}
        result={confirmation.isCopied ? undefined : result}
        side={props.renderTrigger === undefined ? 'before' : 'after'}
        announcement={confirmation.announcement}
        isCopied={confirmation.isCopied}
      >
        {menu}
      </NotebookMenuFeedback>
      <NotebookDeletionDialog
        key={revision}
        notebookId={notebook.id}
        heading={heading}
        consequence={consequence}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        onRemove={onRemove}
      />
    </>
  );
}

function NotebookMenuFeedback({
  children,
  isEnabled,
  result,
  side,
  announcement,
  isCopied
}: {
  readonly children: ReactNode;
  readonly isEnabled: boolean;
  readonly result: string | undefined;
  readonly side: 'before' | 'after';
  readonly announcement: string;
  readonly isCopied: boolean;
}) {
  const {anchor, attach, parent: statusParent} = useMenuStatusParent(side);
  const noteRef = useRef<HTMLSpanElement>(null);
  useMenuResultBoundary(anchor, noteRef, result, side, statusParent);
  if (!isEnabled) {
    return children;
  }
  const noteSide = statusParent === undefined ? side : 'status';
  const note = (
    <span
      ref={noteRef}
      role="status"
      className={isCopied ? css({srOnly: true}) : actionResult({side: noteSide})}
    >
      {isCopied ? announcement : result !== undefined && <span className={resultText}>{result}</span>}
    </span>
  );
  return (
    <span
      ref={attach}
      className={resultAnchor}
      data-has-result={announcement === '' ? undefined : ''}
      data-copy-confirmed={isCopied ? '' : undefined}
    >
      {children}
      {statusParent === undefined ? note : createPortal(note, statusParent)}
    </span>
  );
}

/** The confirmation retires immediately while the shell keeps a failed removal visible. */
function NotebookDeletionDialog({
  notebookId,
  heading,
  consequence,
  isOpen,
  onOpenChange,
  onRemove
}: {
  notebookId: string;
  heading: string;
  consequence: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onRemove: NotebookMenuProps['onRemove'];
}) {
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
    setProblem(undefined);
    onOpenChange(false);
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
    if (hasFailed) {
      setProblem(failure instanceof Error ? failure.message : 'Could not delete this notebook. Try again.');
      return;
    }
  };

  return (
    <>
      {problem !== undefined && (
        <p className={deletionProblem} role="alert">
          {problem}
        </p>
      )}
      <AlertDialog
        title={heading}
        isOpen={isOpen}
        onOpenChange={isNextOpen => {
          setProblem(undefined);
          onOpenChange(isNextOpen);
        }}
        cancelLabel="Keep it"
        actionLabel="Delete"
        tone="danger"
        onAction={() => void remove()}
      >
        {consequence}
      </AlertDialog>
    </>
  );
}

/*
 * Styles.
 */

const deletionProblem = css({fontSize: 'hint', color: 'danger'});

/** Holds the trigger without a box of its own, so the trigger lays out as if it stood alone. */
const triggerSlotStyle = css({display: 'contents'});

const resultAnchor = css({
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  '&[data-has-result]': {gap: 'control.gap'},
  minWidth: 'none',
  maxWidth: 'fill'
});
const resultText = css({
  minWidth: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
});
const actionResult = cva({
  base: {
    display: 'flex',
    minWidth: 'none',
    alignItems: 'center',
    fontSize: 'caption',
    color: 'text.muted',
    whiteSpace: 'nowrap',
    pointerEvents: 'none'
  },
  variants: {
    side: {
      before: {order: -1},
      status: {
        position: 'absolute',
        insetInlineStart:
          'anchor(--save-status-word start, anchor(--save-status-start start, token(spacing.none)))',
        insetBlockStart:
          'anchor(--save-status-word top, anchor(--save-status-start top, token(spacing.none)))',
        maxWidth: 'var(--notebook-menu-result-room)',
        fontSize: 'status',
        zIndex: 'popup'
      },
      after: {
        position: 'absolute',
        insetBlock: 'none',
        insetInlineStart: 'below',
        marginInlineStart: 'pageBar.gap',
        maxWidth: 'var(--notebook-menu-result-room)',
        fontSize: 'status',
        zIndex: 'popup',
        narrowDown: {
          insetBlockStart: 'below',
          insetBlockEnd: 'auto',
          insetInlineStart: 'none',
          marginInlineStart: 'none',
          marginBlockStart: 'control.gap'
        }
      }
    }
  }
});

/*
 * Hooks.
 */

/** @sideEffect Places title feedback after the save status so CSS anchors resolve in both engines. */
function useMenuStatusParent(side: 'before' | 'after') {
  const anchor = useRef<HTMLSpanElement>(null);
  const [parent, setParent] = useState<HTMLElement>();
  const attach = (element: HTMLSpanElement | null): void => {
    anchor.current = element;
    const status =
      side === 'after' ? element?.closest('[data-page-bar]')?.querySelector('[data-save-state]') : undefined;
    setParent(status?.parentElement ?? undefined);
  };
  return {anchor, attach, parent};
}

/**
 * Keeps a title-menu note clear of the bar's controls.
 * @sideEffect Measures the bar's remaining room and observes its boundary.
 */
function useMenuResultBoundary(
  anchorRef: RefObject<HTMLSpanElement | null>,
  noteRef: RefObject<HTMLSpanElement | null>,
  result: string | undefined,
  side: 'before' | 'after',
  statusParent: HTMLElement | undefined
) {
  useLayoutEffect(() => {
    if (result === undefined || side === 'before') {
      return;
    }
    const anchor = anchorRef.current;
    const note = noteRef.current;
    if (anchor === null || note === null) {
      throw new Error('The notebook menu feedback anchor is missing.');
    }
    const boundary = statusParent ?? anchor.closest('[data-page-bar]') ?? document.documentElement;
    const update = (): void => {
      const bounds = boundary.getBoundingClientRect();
      const noteBounds = note.getBoundingClientRect();
      const boundaryStyle = window.getComputedStyle(boundary);
      const isRtl = boundaryStyle.direction === 'rtl';
      const boundaryEnd = isRtl ? -bounds.left : bounds.right;
      const noteStart = isRtl ? -noteBounds.right : noteBounds.left;
      const room = boundaryEnd - noteStart - Number.parseFloat(boundaryStyle.paddingInlineEnd);
      note.style.setProperty('--notebook-menu-result-room', `${Math.max(0, room)}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(boundary);
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [anchorRef, noteRef, result, side, statusParent]);
}

/** @sideEffect Retires dialogs and queued operations with their menu owner. */
function useNotebookMenuOwner(host: EditorHost, props: NotebookMenuProps) {
  const {store, ownerKey, notebook} = props;
  const [isOpen, setIsOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const confirmation = useCopyConfirmation();
  const result = confirmation.message === '' ? undefined : confirmation.message;
  const [shownOwner, setShownOwner] = useState(() => ({
    host,
    store,
    ownerKey,
    id: notebook.id,
    revision: 0
  }));
  const owner = useRef<object | undefined>(undefined);
  const deferred = useRef<number | undefined>(undefined);
  const request = useRef(0);
  if (!checkIsSameMenuOwner(shownOwner, host, props)) {
    setShownOwner({host, store, ownerKey, id: notebook.id, revision: shownOwner.revision + 1});
    setIsOpen(false);
    setIsMenuOpen(false);
    confirmation.clear();
  }
  useLayoutEffect(() => {
    owner.current = shownOwner;
    return () => {
      owner.current = undefined;
      window.cancelAnimationFrame(deferred.current ?? 0);
      request.current += 1;
    };
  }, [shownOwner]);
  // Let the menu restore focus before another action opens a focus scope.
  const defer = (act: () => NotebookActionResult): void => {
    const currentOwner = owner.current;
    const currentRequest = ++request.current;
    confirmation.clear();
    setIsMenuOpen(false);
    window.cancelAnimationFrame(deferred.current ?? 0);
    deferred.current = window.requestAnimationFrame(() => {
      deferred.current = window.requestAnimationFrame(() => {
        if (currentOwner !== undefined && owner.current === currentOwner) {
          const publish = (text: unknown): void => {
            if (
              typeof text !== 'string' ||
              owner.current !== currentOwner ||
              request.current !== currentRequest
            ) {
              return;
            }
            confirmation.show(text, text === LINK_COPIED ? 'copied' : 'failed');
          };
          const answer = act();
          if (typeof answer === 'string') {
            publish(answer);
          } else if (answer !== undefined) {
            void Promise.resolve(answer).then(publish);
          }
        }
      });
    });
  };
  const clearResult = (): void => {
    request.current += 1;
    confirmation.clear();
  };
  return {
    isOpen,
    setIsOpen,
    isMenuOpen,
    setIsMenuOpen,
    revision: shownOwner.revision,
    defer,
    result,
    confirmation,
    clearResult
  };
}

/** @sideEffect Subscribes host menu content to the store that owns its external state. */
function useNotebookMenuContent(
  host: EditorHost,
  notebook: NotebookMenuProps['notebook'],
  store: NotebookStore,
  access: DraftActionApi | undefined
) {
  const [source, setSource] = useState(() => createMenuSource(host, notebook, store, access));
  if (
    source.host !== host ||
    source.notebook !== notebook ||
    source.store !== store ||
    source.access !== access
  ) {
    setSource(createMenuSource(host, notebook, store, access));
  }
  const content = useSyncExternalStore(source.subscribe, source.read, source.read);
  return {content, refresh: () => setSource(createMenuSource(host, notebook, store, access))};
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

/*
 * Helpers.
 */

/** Host slots read external state, so their results change with store notifications, not just props. */
function createMenuSource(
  host: EditorHost,
  notebook: NotebookMenuProps['notebook'],
  store: NotebookStore,
  access: DraftActionApi | undefined
) {
  const readContent = () => ({
    actions: host.slots?.notebookMenuActions?.(notebook, store, access) ?? NO_ACTIONS,
    note: host.slots?.notebookMenuNote?.(notebook, store),
    heading: chooseHostWords(host.slots?.notebookDeletionHeading?.(notebook, store), DELETION_HEADING),
    consequence: chooseHostWords(
      host.slots?.notebookDeletionConsequence?.(notebook, store),
      DELETION_CONSEQUENCE
    )
  });
  const snapshot = {current: readContent()};
  return {
    host,
    notebook,
    store,
    access,
    read: () => snapshot.current,
    subscribe: (listener: () => void) => {
      const update = (): void => {
        snapshot.current = readContent();
        listener();
      };
      const stop = store.subscribe(update);
      update();
      return stop;
    }
  };
}

function renderRowTrigger(
  title: string,
  triggerId: string | undefined,
  earlyAction: string | undefined,
  confirmationGlyph: Glyph | undefined
) {
  return (
    <IconButton
      id={triggerId}
      data-early-action={earlyAction}
      glyph={confirmationGlyph ?? moreHorizontalGlyph}
      label={`More for ${title}`}
      tooltip="none"
      variant="quiet"
      size="sm"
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

function checkCanActivateAction<Action extends PageAction>(
  action: Action | undefined,
  actionId: string
): action is Action {
  return (
    action !== undefined && action.id === actionId && action.isDisabled !== true && action.isPending !== true
  );
}

/** @sideEffect Invokes the current operation rather than the item captured before focus restoration. */
function activateMenuAction(
  current: NotebookMenuActions,
  actionId: string,
  scope: 'host' | 'download',
  triggerSlot: HTMLSpanElement | null
): NotebookActionResult {
  if (scope === 'download') {
    if (checkCanActivateAction(current.download, actionId)) {
      current.download.onAction(readMenuTrigger(triggerSlot));
    }
    return;
  }
  const action = current.actions.find(candidate => candidate.id === actionId);
  if (checkCanActivateAction(action, actionId)) {
    return action.onAction();
  }
}

/** The menu's trigger, which stays mounted while its owner can still run a queued action. */
function readMenuTrigger(triggerSlot: HTMLSpanElement | null): HTMLElement {
  const trigger = triggerSlot?.querySelector('button');
  if (trigger === null || trigger === undefined) {
    throw new Error("The notebook menu's trigger is not mounted.");
  }
  return trigger;
}

function unsubscribeNothing(): void {}
