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

const EMPTY_DRAFT_SLOTS: DraftSlots = {};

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
    // A browser-kept version reads with no network, so the store, not the online flag, decides.
    networkMode: 'always',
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
  const slots = useApp().host.slots ?? EMPTY_DRAFT_SLOTS;
  const Marker = slots.historyVersionMarker?.checkHasColumn(draft)
    ? slots.historyVersionMarker.render
    : undefined;
  const {listRef, clockSizerRef} = useHistoryClockColumn(answer);
  if (answer === undefined) {
    return null;
  }
  if (answer.kind === 'refused') {
    return <AlertNotice>{answer.message}</AlertNotice>;
  }
  return (
    <div className={groups} ref={listRef}>
      <span className={clockSizer} ref={clockSizerRef} aria-hidden="true" data-history-clock-sizer>
        {dates.clockSamples.map((sample, hour) => (
          <span key={hour}>{sample}</span>
        ))}
      </span>
      <HistoryCurrentRow draft={draft} visit={visit} slots={slots} onClose={onClose} />
      {dates.groups(answer.value).map((group, groupIndex) => (
        <section key={`${group.key}:${groupIndex}`} aria-label={group.label}>
          <h3 className={dayHeading}>{group.label}</h3>
          <ul className={list}>
            {group.versions.map(version => (
              <li key={version.id}>
                <HistoryVersionRow
                  version={version}
                  dates={dates}
                  draft={draft}
                  visit={visit}
                  slots={slots}
                  Marker={Marker}
                  onSelect={onSelect}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function HistoryCurrentRow({
  draft,
  visit,
  slots,
  onClose
}: {
  readonly draft: DraftIdentity;
  readonly visit: number;
  readonly slots: DraftSlots;
  readonly onClose: () => void;
}) {
  const rowId = useId();
  const Status = slots.historyVersionStatus;
  const hint = slots.historyVersionTooltip?.({draft, versionId: undefined, visit});
  const names = `${rowId}-label ${rowId}-status`;
  const button = (
    <Button
      variant="quiet"
      className={row}
      aria-current="true"
      aria-labelledby={names}
      aria-describedby={hint === undefined ? undefined : `${rowId}-hint`}
      onPress={onClose}
    >
      <span className={rowTime}>
        <span className={rowHeading}>
          <span id={`${rowId}-label`}>Current draft</span>
          <span className={statusSlot} id={`${rowId}-status`} data-history-status>
            {Status !== undefined && <Status draft={draft} versionId={undefined} visit={visit} />}
          </span>
        </span>
      </span>
      {hint !== undefined && (
        <span hidden id={`${rowId}-hint`}>
          {hint}
        </span>
      )}
    </Button>
  );
  return hint === undefined ? button : <Tooltip label={hint}>{button}</Tooltip>;
}

function HistoryVersionRow({
  version,
  dates,
  draft,
  visit,
  slots,
  Marker,
  onSelect
}: {
  readonly version: NotebookVersion;
  readonly dates: HistoryDates;
  readonly draft: DraftIdentity;
  readonly visit: number;
  readonly slots: DraftSlots;
  readonly Marker: NonNullable<DraftSlots['historyVersionMarker']>['render'] | undefined;
  readonly onSelect: (version: NotebookVersion) => void;
}) {
  const rowId = useId();
  const time = dates.row(version.capturedAt);
  const Status = slots.historyVersionStatus;
  const extra = slots.historyVersionTooltip?.({draft, versionId: version.id, visit});
  const names = [
    `${rowId}-prefix`,
    `${rowId}-age`,
    `${rowId}-state`,
    `${rowId}-clock`,
    `${rowId}-actor`,
    `${rowId}-status`,
    Marker === undefined ? undefined : `${rowId}-marker`
  ]
    .filter(value => value !== undefined)
    .join(' ');
  return (
    <Tooltip label={formatHistoryHint(time.exact, extra, 'tooltip')}>
      <Button
        variant="quiet"
        className={row}
        data-history-version={version.id}
        aria-labelledby={names}
        aria-describedby={`${rowId}-exact`}
        onPress={() => onSelect(version)}
      >
        {/* Spaces preserve word boundaries for voice control without adding flex items. */}
        <time dateTime={time.datetime} className={rowTime}>
          <span className={rowHeading}>
            <span className={age} id={`${rowId}-age`}>
              {time.age}
            </span>{' '}
            <span className={statusSlot} id={`${rowId}-status`} data-history-status>
              {Status !== undefined && <Status draft={draft} versionId={version.id} visit={visit} />}
            </span>{' '}
            <span className={restoredState} id={`${rowId}-state`}>
              {version.reason === 'revert' && (
                <>
                  <span>·</span> <span>Restored</span>
                </>
              )}
            </span>
          </span>{' '}
          <span className={rowDetail} data-history-detail>
            <span className={clock} id={`${rowId}-clock`} data-history-clock>
              {time.clock}
            </span>{' '}
            {Marker !== undefined && (
              <span className={markerSlot} id={`${rowId}-marker`} data-history-marker>
                <Marker draft={draft} versionId={version.id} visit={visit} />
              </span>
            )}{' '}
            <span className={detailText} id={`${rowId}-actor`} data-history-actor>
              {version.displayLabel}
            </span>
          </span>
        </time>
        <span hidden id={`${rowId}-prefix`}>
          Version,
        </span>
        <span hidden id={`${rowId}-exact`}>
          {formatHistoryHint(time.exact, extra, 'description')}
        </span>
      </Button>
    </Tooltip>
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
const groups = css({position: 'relative', display: 'flex', flexDirection: 'column', gap: 'sidePanel'});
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
const note = css({fontSize: 'note', color: 'text.muted', _highContrast: {color: 'inherit'}});
const rowHeading = css({display: 'flex', alignItems: 'center', gap: 'control.gap', minWidth: 'none'});
const age = css({minWidth: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'});
const rowDetail = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'control.gap',
  fontSize: 'note',
  color: 'text.muted',
  minHeight: 'historyLine',
  _highContrast: {color: 'inherit'}
});
const clock = css({
  flex: 'none',
  width: 'var(--history-clock-width, {sizes.historyClock})',
  textAlign: 'start',
  fontVariantNumeric: 'tabular-nums'
});
const clockSizer = css({
  position: 'absolute',
  insetBlockStart: 'none',
  insetInlineStart: 'none',
  visibility: 'hidden',
  pointerEvents: 'none',
  display: 'grid',
  width: 'contentMax',
  fontSize: 'note',
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  '& > span': {gridArea: '1 / 1'}
});
const statusSlot = css({
  display: 'inline-flex',
  alignItems: 'center',
  flex: 'none',
  '&:empty': {display: 'none'}
});
const restoredState = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'control.gap',
  fontSize: 'note',
  color: 'text.muted',
  flex: 'none',
  '&:empty': {display: 'none'}
});
const detailText = css({
  minWidth: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  '&:empty': {display: 'none'}
});
const markerSlot = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flex: 'none',
  width: 'icon.xs',
  minWidth: 'icon.xs',
  overflow: 'hidden'
});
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

/** @sideEffect Sizes one shared clock column from the locale's hours and the actual font. */
function useHistoryClockColumn(answer: HistoryAnswer | undefined) {
  const listRef = useRef<HTMLDivElement>(null);
  const clockSizerRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const listElement = listRef.current;
    const sizingElement = clockSizerRef.current;
    if (listElement === null || sizingElement === null) {
      return;
    }
    const sizeColumn = () =>
      listElement.style.setProperty(
        '--history-clock-width',
        `${sizingElement.getBoundingClientRect().width}px`
      );
    sizeColumn();
    const observer = new ResizeObserver(sizeColumn);
    observer.observe(sizingElement);
    return () => observer.disconnect();
  }, [answer]);
  return {listRef, clockSizerRef};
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
