import {useQuery, useQueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {
  AlertNotice,
  announce,
  Button,
  Icon,
  PendingLabel,
  resetGlyph,
  SidePanel,
  Tooltip
} from '@typerionlabs/ui';
import {backGlyph} from '@typerionlabs/ui/history-glyph';
import {createContext, useContext, useEffectEvent, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode, RefObject} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {createHistoryDates} from '#/historyDates.ts';
import type {HistoryDates} from '#/historyDates.ts';
import {ReadCodeBlock} from '#/ReadCodeBlock.tsx';
import type {DraftActionApi, DraftSlots} from '#/types/draftActions.ts';
import type {
  DraftIdentity,
  NotebookStore,
  NotebookVersion,
  NotebookVersionAnswer,
  NotebookVersions
} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** The same mounted panel and focus, carried between replacement editor frames. */
export type HistorySurface = {
  readonly element: HTMLElement;
  readonly attach: (target: HTMLDivElement | null) => void;
};

type HistoryAnswer = NotebookVersionAnswer<readonly NotebookVersion[]>;

/*
 * Constants.
 */

export const HistoryContext = createContext<
  | {
      readonly answer: NotebookVersionAnswer<readonly NotebookVersion[]> | undefined;
      readonly surface: HistorySurface | undefined;
      readonly visit: number;
      readonly startVisit: () => void;
      readonly refresh: () => Promise<NotebookVersionAnswer<readonly NotebookVersion[]>>;
    }
  | undefined
>(undefined);

/*
 * Components.
 */

/** Attaches the notebook-scoped view to the current editor frame. */
export function HistoryMount() {
  const surface = useContext(HistoryContext)?.surface;
  return surface === undefined ? null : (
    <div className={mountSlot} ref={element => surface.attach(element)} />
  );
}

/** Source-only previews leave the live notebook and its runtime untouched. */
export function HistoryPanel({
  draft,
  store,
  isOpen,
  onClose
}: {
  readonly draft: {readonly notebookId: string; readonly api: DraftActionApi | undefined};
  readonly store: NotebookStore;
  readonly isOpen: boolean;
  readonly onClose: () => void;
}) {
  const {api, notebookId} = draft;
  const history = useContext(HistoryContext);
  const [visit, setVisit] = useState(() => ({answer: history?.answer, now: Date.now()}));
  const [selected, setSelected] = useState<NotebookVersion>();
  const [problem, setProblem] = useState<string>();
  const [restoreStatus, setRestoreStatus] = useState<'settled' | 'pending' | 'complete'>('settled');
  const isReverting = restoreStatus !== 'settled';
  const rowsRef = useRef<HTMLDivElement>(null);
  const {backRef, regionRef} = useHistoryPreviewFocus(selected);
  const dates = createHistoryDates(visit.now);
  const source = useQuery({
    queryKey: ['history-source', notebookId, selected?.id],
    queryFn: ({signal}) => readHistorySource(store, notebookId, selected?.id, signal),
    enabled: isOpen && selected !== undefined,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false
  });
  useHistoryUnavailable(notebookId, store.versions, message => {
    setSelected(undefined);
    setProblem(undefined);
    setVisit({answer: {kind: 'refused', message}, now: Date.now()});
  });
  const revert = async (): Promise<void> => {
    if (
      selected === undefined ||
      api === undefined ||
      store.versions === undefined ||
      history === undefined ||
      isReverting ||
      source.data === undefined
    ) {
      return;
    }
    setRestoreStatus('pending');
    setProblem(undefined);
    announce('Restoring version.');
    try {
      await api.save();
      await api.replaceSaved(async expected => {
        const reverted = await revertSavedVersion({
          versions: store.versions!,
          notebookId,
          versionId: selected.id,
          over: expected.version,
          refresh: history.refresh,
          onSaved: () => setRestoreStatus('complete')
        });
        setVisit({answer: reverted.history, now: Date.now()});
        return {version: reverted.version};
      });
      setSelected(undefined);
      requestAnimationFrame(() => {
        regionRef.current?.scrollTo({top: 0});
        rowsRef.current?.querySelector<HTMLElement>('[data-history-version]')?.focus({preventScroll: true});
      });
      announce('Version restored.');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setRestoreStatus('settled');
    }
  };
  const back = (): void => {
    returnHistoryFocus(rowsRef, selected?.id);
    setSelected(undefined);
    setProblem(undefined);
  };
  const view = selected === undefined ? 'list' : 'preview';
  const content =
    selected === undefined ? (
      <div ref={rowsRef}>
        <HistoryRows
          answer={visit.answer}
          draft={{notebookId, store}}
          dates={dates}
          visit={history?.visit}
          onClose={onClose}
          onSelect={version => {
            setSelected(version);
            setProblem(undefined);
          }}
        />
      </div>
    ) : (
      <section aria-label="Version preview" className={preview}>
        <HistoryPreview
          version={selected}
          dates={dates}
          notebook={source.data}
          error={source.error ?? undefined}
        />
      </section>
    );
  return (
    <HistoryFrame isOpen={isOpen} view={view} onClose={onClose} onBack={back} backRef={backRef}>
      <div className={layout} data-history>
        <div ref={regionRef} className={scrollRegion} data-history-region>
          {content}
          {problem !== undefined && <AlertNotice>{problem}</AlertNotice>}
        </div>
        <HistoryFooter
          view={view}
          status={restoreStatus}
          canRestore={!source.isPending && !source.isError && api !== undefined}
          onRevert={() => void revert()}
        />
      </div>
    </HistoryFrame>
  );
}

function HistoryFrame({
  isOpen,
  view,
  onClose,
  onBack,
  backRef,
  children
}: {
  readonly isOpen: boolean;
  readonly view: 'list' | 'preview';
  readonly onClose: () => void;
  readonly onBack: () => void;
  readonly backRef: RefObject<HTMLButtonElement | null>;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={mountSlot}
      onKeyDownCapture={event => {
        if (event.key === 'Escape' && view === 'preview') {
          event.preventDefault();
          event.stopPropagation();
          onBack();
        }
      }}
    >
      <SidePanel
        title="History"
        isOpen={isOpen}
        onClose={onClose}
        heading={
          view === 'list' ? undefined : (
            <Button
              ref={backRef}
              variant="quiet"
              className={backControl}
              aria-label="Back to history"
              onPress={onBack}
            >
              <Icon glyph={backGlyph} /> History
            </Button>
          )
        }
      >
        {children}
      </SidePanel>
    </div>
  );
}

function HistoryFooter({
  view,
  status,
  canRestore,
  onRevert
}: {
  readonly view: 'list' | 'preview';
  readonly status: 'settled' | 'pending' | 'complete';
  readonly canRestore: boolean;
  readonly onRevert: () => void;
}) {
  return (
    <footer className={footer} data-history-footer aria-busy={view === 'preview' && status !== 'settled'}>
      {view === 'preview' && (
        <Button
          aria-label="Restore this version"
          isDisabled={!canRestore || status !== 'settled'}
          onPress={onRevert}
        >
          <PendingLabel status={status} glyph={resetGlyph}>
            Restore this version
          </PendingLabel>
        </Button>
      )}
    </footer>
  );
}

function HistoryRows({
  answer,
  dates,
  draft,
  visit = 0,
  onClose,
  onSelect
}: {
  readonly answer: HistoryAnswer | undefined;
  readonly dates: HistoryDates;
  readonly draft: DraftIdentity;
  readonly visit: number | undefined;
  readonly onClose: () => void;
  readonly onSelect: (version: NotebookVersion) => void;
}) {
  const slots = useApp().host.slots;
  const Marker = slots?.historyVersionMarker;
  const descriptionId = useId();
  const rowsRef = useRef<HTMLDivElement>(null);
  useHistoryActorFit(rowsRef, answer, Marker);
  if (answer === undefined) {
    return null;
  }
  if (answer.kind === 'refused') {
    return <AlertNotice>{answer.message}</AlertNotice>;
  }
  const currentTooltip = slots?.historyVersionTooltip?.({draft, versionId: undefined, visit});
  const currentRow = (
    <Button
      variant="quiet"
      className={row}
      aria-current="true"
      aria-labelledby={`${descriptionId}-current-label`}
      aria-describedby={Marker === undefined ? undefined : `${descriptionId}-current`}
      onPress={onClose}
    >
      <span className={rowTime} id={`${descriptionId}-current-label`}>
        <span>Current draft</span>
        {Marker !== undefined && (
          <span className={`${note} ${markerSlot}`} id={`${descriptionId}-current`} data-history-marker>
            <Marker draft={draft} versionId={undefined} visit={visit} />
          </span>
        )}
      </span>
    </Button>
  );
  return (
    <div ref={rowsRef} className={groups}>
      {currentTooltip === undefined ? currentRow : <Tooltip label={currentTooltip}>{currentRow}</Tooltip>}
      {dates.groups(answer.value).map((group, groupIndex) => (
        <section key={`${group.key}:${groupIndex}`} aria-label={group.label}>
          <h3 className={dayHeading}>{group.label}</h3>
          <ul className={list}>
            {group.versions.map(version => {
              const time = dates.row(version.capturedAt);
              const extra = slots?.historyVersionTooltip?.({draft, versionId: version.id, visit});
              return (
                <li key={version.id}>
                  <Tooltip label={formatHistoryHint(time.exact, extra, 'tooltip')}>
                    <Button
                      variant="quiet"
                      className={row}
                      data-history-version={version.id}
                      aria-labelledby={`${descriptionId}-${version.id}-prefix ${descriptionId}-${version.id}-age ${descriptionId}-${version.id}-detail`}
                      aria-describedby={
                        extra === undefined
                          ? `${descriptionId}-${version.id}-exact ${descriptionId}-${version.id}-detail`
                          : `${descriptionId}-${version.id}-exact`
                      }
                      onPress={() => onSelect(version)}
                    >
                      <time dateTime={time.datetime} className={rowTime}>
                        <span className={age} id={`${descriptionId}-${version.id}-age`}>
                          {time.age}
                        </span>{' '}
                        <span
                          className={rowDetail}
                          id={`${descriptionId}-${version.id}-detail`}
                          data-history-detail
                        >
                          <span className={detailText}>
                            {time.clock}
                            {version.reason === 'revert' ? ' · Restored' : ''}
                          </span>
                          {version.displayLabel !== undefined && (
                            <span className={detailText} data-history-actor>
                              {version.displayLabel}
                            </span>
                          )}
                          {Marker !== undefined && (
                            <span className={markerSlot} data-history-marker>
                              <Marker draft={draft} versionId={version.id} visit={visit} />
                            </span>
                          )}
                          {Marker !== undefined && version.displayLabel !== undefined && (
                            <span className={omittedActorName}>{version.displayLabel}</span>
                          )}
                        </span>
                      </time>
                      <span hidden id={`${descriptionId}-${version.id}-prefix`}>
                        Version,
                      </span>
                      <span hidden id={`${descriptionId}-${version.id}-exact`}>
                        {formatHistoryHint(time.exact, extra, 'description')}
                      </span>
                    </Button>
                  </Tooltip>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function HistoryPreview({
  version,
  dates,
  notebook,
  error
}: {
  readonly version: NotebookVersion;
  readonly dates: HistoryDates;
  readonly notebook: Notebook | undefined;
  readonly error: Error | undefined;
}) {
  const time = dates.row(version.capturedAt);
  return (
    <>
      <div className={previewHeading}>
        <p>
          <PendingLabel status={notebook === undefined && error === undefined ? 'pending' : 'settled'}>
            Earlier version
          </PendingLabel>
        </p>
        <time dateTime={time.datetime} className={note}>
          {time.exact}
        </time>
      </div>
      {error !== undefined && <AlertNotice>{error.message}</AlertNotice>}
      {notebook !== undefined && (
        <>
          <div className={previewHeading}>
            <h3 className={title} title={notebook.title}>
              {notebook.title}
            </h3>
            {notebook.summary !== '' && <p className={note}>{notebook.summary}</p>}
          </div>
          {notebook.cells.map(cell => (
            <section key={cell.name} aria-label={cell.name} className={previewCell}>
              <h4 className={cellHeading} title={cell.name}>
                {cell.name}
              </h4>
              <ReadCodeBlock source={cell.source} language={cell.language} />
              {cell.shell !== undefined && (
                <>
                  <ReadCodeBlock source={cell.shell.html} language="html" />
                  <ReadCodeBlock source={cell.shell.css} language="css" />
                </>
              )}
            </section>
          ))}
          {notebook.references !== '' && (
            <section aria-label="Sources" className={previewCell}>
              <h4 className={cellHeading}>Sources</h4>
              <ReadCodeBlock source={notebook.references} language="md" />
            </section>
          )}
        </>
      )}
    </>
  );
}

/*
 * Styles.
 */

const mountSlot = css({display: 'contents'});
const layout = css({
  '--history-frame': 'calc({sizes.pageBar} + 2 * {spacing.sidePanel} + {spacing.sidePanel.gap})',
  '--history-heading': '{sizes.control.md}',
  display: 'grid',
  gridTemplateRows: 'minmax(0, 1fr) auto',
  minWidth: 'none',
  gap: 'sidePanel.gap',
  height: 'calc({sizes.fullHeight} - var(--history-frame) - var(--history-heading))',
  _pointerCoarse: {'--history-heading': '{sizes.touchTarget}'},
  panelSheetDown: {'--history-frame': 'calc(2 * {spacing.sheet} + {spacing.sidePanel.gap})'}
});
const scrollRegion = css({
  minHeight: 'none',
  minWidth: 'none',
  overflowY: 'auto',
  overflowX: 'hidden',
  scrollbarGutter: 'stable',
  overflowAnchor: 'none'
});
const groups = css({display: 'flex', flexDirection: 'column', gap: 'sidePanel'});
const list = css({
  listStyle: 'none',
  margin: 'none',
  padding: 'none',
  display: 'flex',
  flexDirection: 'column',
  gap: 'sidebar.rowGap',
  '& > li > span': {display: 'flex', width: 'fill'}
});
const row = css({
  width: 'fill',
  height: 'calc(2 * {sizes.control.md})',
  minHeight: 'calc(2 * {sizes.control.md})',
  justifyContent: 'flex-start',
  textAlign: 'start',
  borderRadius: 'row',
  borderWidth: 'none',
  paddingInline: 'row.inline',
  paddingBlock: 'row.block',
  fontSize: 'row',
  fontWeight: 'inherit',
  lineHeight: 'body',
  _focusVisible: {outlineOffset: 'calc(-1 * {spacing.focusRing.offset})'},
  _focus: {bgGradient: 'hoverTint'},
  overflow: 'hidden',
  '& > span': {width: 'fill'}
});
const rowTime = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'control.gap',
  minWidth: 'none',
  width: 'fill',
  '& > span': {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    _highContrast: {color: 'inherit'}
  }
});
const age = css({overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'});
const rowDetail = css({
  display: 'flex',
  alignItems: 'baseline',
  gap: 'control.gap',
  fontSize: 'note',
  color: 'text.muted',
  _highContrast: {color: 'inherit'},
  '& > :first-child': {flexShrink: '0'},
  '&[data-history-actor-fit=omitted] > [data-history-actor]': {display: 'none'},
  '&:has(> [data-history-marker]:not(:empty))': {
    _after: {content: '""', position: 'absolute', width: 'historyActorFloor', visibility: 'hidden'},
    '& > [data-history-actor]': {flex: '1', maxWidth: 'contentMax'},
    '&[data-history-actor-fit=whole] > [data-history-actor]': {flex: 'none'}
  }
});
// Keep the visible words contiguous for voice control before naming the omitted actor.
const omittedActorName = css({
  display: 'none',
  '[data-history-actor-fit=omitted] > &': {display: 'block', srOnly: true}
});
const detailText = css({
  minWidth: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  '&:empty': {display: 'none'}
});
const markerSlot = css({
  minWidth: 'icon.xs',
  maxWidth: 'fill',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  '&:empty': {display: 'none'}
});
const note = css({fontSize: 'note', color: 'text.muted', margin: 'none'});
const dayHeading = css({
  fontSize: 'note',
  fontWeight: 'sectionHeading',
  color: 'text.muted',
  marginBlockEnd: 'sidePanel.gap',
  paddingInline: 'row.inline'
});
const footer = css({
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 'control.gap',
  height: 'touchTarget',
  flex: 'none',
  boxSizing: 'content-box',
  '&:not(:empty)': {
    borderBlockStartWidth: 'control',
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: 'border'
  },
  paddingBlockStart: 'sidePanel.gap',
  borderBlockStartWidth: 'control',
  borderBlockStartStyle: 'solid',
  borderBlockStartColor: 'transparent',
  '& > button': {minWidth: 'none', flexShrink: '1', panelSheetDown: {width: 'fill'}},
  '& button > span': {minWidth: 'none', color: 'inherit'}
});
const backControl = css({
  marginInlineStart: 'calc(-1 * {spacing.control.inline})',
  fontSize: 'inherit',
  fontWeight: 'inherit',
  _focusVisible: {outlineOffset: 'calc(-1 * {spacing.focusRing.offset})'}
});

const preview = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'sidePanel',
  minWidth: 'none'
});
const previewCell = css({display: 'flex', flexDirection: 'column', gap: 'field.gap', minWidth: 'none'});
const cellHeading = css({
  fontFamily: 'code',
  fontSize: 'code',
  fontWeight: 'name',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
});
const previewHeading = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'field.gap',
  '& p': {margin: 'none'},
  '& time': {display: 'block'}
});
const title = css({
  fontSize: 'sidePanelHeading',
  fontWeight: 'sidePanelHeading',
  margin: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
});

/*
 * Hooks.
 */

/** @sideEffect Observes metadata geometry and updates actor visibility. */
function useHistoryActorFit(
  rowsRef: RefObject<HTMLDivElement | null>,
  answer: HistoryAnswer | undefined,
  marker: DraftSlots['historyVersionMarker']
) {
  useLayoutEffect(() => {
    const root = rowsRef.current;
    if (root === null || marker === undefined) {
      return;
    }
    const range = document.createRange();
    const details = root.querySelectorAll<HTMLElement>('[data-history-detail]');
    const refit = () => {
      for (const detail of details) {
        fitHistoryActor(detail, range);
      }
    };
    const observer = new ResizeObserver(refit);
    const contents = new MutationObserver(records => {
      const changed = new Set<HTMLElement>();
      for (const record of records) {
        const element = record.target instanceof Element ? record.target : record.target.parentElement;
        const detail = element?.closest<HTMLElement>('[data-history-detail]');
        if (detail !== undefined && detail !== null) {
          changed.add(detail);
        }
      }
      for (const detail of changed) {
        fitHistoryActor(detail, range);
      }
    });
    refit();
    observer.observe(root);
    contents.observe(root, {childList: true, subtree: true, characterData: true});
    document.fonts.addEventListener('loadingdone', refit);
    return () => {
      observer.disconnect();
      contents.disconnect();
      for (const detail of details) {
        delete detail.dataset.historyActorFit;
      }
      document.fonts.removeEventListener('loadingdone', refit);
    };
  }, [answer, marker, rowsRef]);
}

/** @sideEffect Focuses the back control so layered source cannot cover its ring. */
function useHistoryPreviewFocus(selected: NotebookVersion | undefined) {
  const backRef = useRef<HTMLButtonElement>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (selected !== undefined) {
      regionRef.current?.scrollTo({top: 0});
      backRef.current?.focus({preventScroll: true});
    }
  }, [selected]);
  return {backRef, regionRef};
}

/** @sideEffect Drops retained source when its store revokes access, including reads still in flight. */
function useHistoryUnavailable(
  notebookId: string,
  versions: NotebookVersions | undefined,
  onUnavailable: (message: string) => void
) {
  const client = useQueryClient();
  const hearUnavailable = useEffectEvent(onUnavailable);
  useLayoutEffect(
    () =>
      versions?.subscribeUnavailable?.(notebookId, message => {
        const queries = {queryKey: ['history-source', notebookId]};
        void client.cancelQueries(queries);
        client.removeQueries(queries);
        hearUnavailable(message);
      }),
    [client, notebookId, versions]
  );
}

/*
 * Helpers.
 */

/** @sideEffect Returns focus after the preview's opening row mounts again. */
function returnHistoryFocus(rows: RefObject<HTMLDivElement | null>, versionId: string | undefined): void {
  if (versionId === undefined) {
    return;
  }
  requestAnimationFrame(() =>
    rows.current?.querySelector<HTMLElement>(`[data-history-version="${CSS.escape(versionId)}"]`)?.focus()
  );
}

/** @sideEffect Reads retained source without opening or running its notebook. */
async function readHistorySource(
  store: NotebookStore,
  notebookId: string,
  versionId: string | undefined,
  signal: AbortSignal
): Promise<Notebook> {
  if (versionId === undefined || store.versions === undefined) {
    throw new Error('Choose a version to preview.');
  }
  const answer = await store.versions.read(notebookId, versionId);
  signal.throwIfAborted();
  if (answer.kind === 'refused') {
    throw new Error(answer.message);
  }
  if (answer.value === undefined) {
    throw new Error('This version is no longer available. Close History and try again.');
  }
  const read = readNotebookFile(answer.value);
  if (read.notebook === undefined) {
    throw new Error('This version cannot be opened. Choose another version.');
  }
  return read.notebook;
}

/**
 * @sideEffect Commits the restore before reading its new
 * metadata, without hiding a committed write on a list failure.
 */
async function revertSavedVersion({
  versions,
  notebookId,
  versionId,
  over,
  refresh,
  onSaved
}: {
  readonly versions: NotebookVersions;
  readonly notebookId: string;
  readonly versionId: string;
  readonly over: string;
  readonly refresh: () => Promise<HistoryAnswer>;
  readonly onSaved: () => void;
}) {
  const answer = await versions.revert(notebookId, versionId, over);
  if (answer.kind !== 'saved') {
    throw new Error(
      answer.kind === 'refused'
        ? answer.message
        : 'The notebook changed elsewhere. Close History and try again.'
    );
  }
  onSaved();
  const history = await refresh().catch((error: unknown): HistoryAnswer => ({
    kind: 'refused',
    message: error instanceof Error ? error.message : String(error)
  }));
  return {version: answer.version, history};
}

function formatHistoryHint(
  exact: string,
  contribution: string | undefined,
  kind: 'tooltip' | 'description'
): string {
  if (contribution === undefined) {
    return exact;
  }
  const separator = kind === 'tooltip' ? '\n' : '. ';
  return `${exact}${separator}${contribution}`;
}

/** @sideEffect Updates the actor's content-fit attributes without changing its row box. */
function fitHistoryActor(detail: HTMLElement, range: Range): void {
  const actor = detail.querySelector<HTMLElement>('[data-history-actor]');
  const marker = detail.querySelector<HTMLElement>('[data-history-marker]');
  if (actor === null || marker === null || !marker.hasChildNodes()) {
    delete detail.dataset.historyActorFit;
    return;
  }
  const measuredActor = getComputedStyle(actor).display === 'none' ? marker.nextElementSibling! : actor;
  range.selectNodeContents(measuredActor);
  const actorWidth = Math.max(measuredActor.scrollWidth, range.getBoundingClientRect().width);
  range.selectNodeContents(marker);
  const markerWidth = range.getBoundingClientRect().width;
  const style = getComputedStyle(detail);
  const room =
    detail.getBoundingClientRect().width -
    actor.previousElementSibling!.getBoundingClientRect().width -
    2 * Number.parseFloat(style.columnGap);
  const floor = Math.min(actorWidth, Number.parseFloat(getComputedStyle(detail, '::after').width));
  const canFitWholeActor = actorWidth <= room - Number.parseFloat(getComputedStyle(marker).minWidth);
  let fit = 'truncated';
  if (canFitWholeActor) {
    fit = 'whole';
  } else if (room - markerWidth < floor) {
    fit = 'omitted';
  }
  if (detail.dataset.historyActorFit !== fit) {
    detail.dataset.historyActorFit = fit;
  }
}
