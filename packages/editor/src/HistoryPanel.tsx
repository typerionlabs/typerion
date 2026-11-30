import {useQuery} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {AlertNotice, announce, Button, PendingLabel, SidePanel, Tooltip} from '@typerionlabs/ui';
import {createContext, useContext, useId, useLayoutEffect, useRef, useState} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {createHistoryDates} from '#/historyDates.ts';
import type {HistoryDates} from '#/historyDates.ts';
import {ReadCodeBlock} from '#/ReadCodeBlock.tsx';
import type {DraftActionApi} from '#/types/draftActions.ts';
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
  const [previewedId, setPreviewedId] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [isReverting, setIsReverting] = useState(false);
  const rowsRef = useRef<HTMLDivElement>(null);
  const {previewRef, regionRef} = useHistoryPreviewFocus(selected);
  const dates = createHistoryDates(visit.now);
  const source = useQuery({
    queryKey: ['history-source', notebookId, selected?.id],
    queryFn: () => readHistorySource(store, notebookId, selected?.id),
    enabled: isOpen && selected !== undefined,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false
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
    setIsReverting(true);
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
          refresh: history.refresh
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
      setIsReverting(false);
    }
  };
  return (
    <SidePanel title="History" isOpen={isOpen} onClose={onClose}>
      <div className={layout} data-history>
        <div ref={regionRef} className={scrollRegion} data-history-region>
          {selected === undefined ? (
            <div ref={rowsRef}>
              <HistoryRows
                answer={visit.answer}
                draft={{notebookId, store}}
                dates={dates}
                previewedId={previewedId}
                onClose={onClose}
                onSelect={version => {
                  setSelected(version);
                  setPreviewedId(version.id);
                  setProblem(undefined);
                }}
              />
            </div>
          ) : (
            <section ref={previewRef} tabIndex={-1} aria-label="Version preview" className={preview}>
              <HistoryPreview
                version={selected}
                dates={dates}
                notebook={source.data}
                error={source.error ?? undefined}
              />
            </section>
          )}
          {problem !== undefined && <AlertNotice>{problem}</AlertNotice>}
        </div>
        <HistoryFooter
          selected={selected}
          isBusy={isReverting || source.isPending || api === undefined}
          hasError={source.isError}
          onClose={onClose}
          onRevert={() => void revert()}
          onBack={version => {
            setSelected(undefined);
            setProblem(undefined);
            requestAnimationFrame(() =>
              rowsRef.current
                ?.querySelector<HTMLElement>(`[data-history-version="${CSS.escape(version.id)}"]`)
                ?.focus()
            );
          }}
        />
      </div>
    </SidePanel>
  );
}

function HistoryRows({
  answer,
  dates,
  draft,
  previewedId,
  onClose,
  onSelect
}: {
  readonly answer: HistoryAnswer | undefined;
  readonly dates: HistoryDates;
  readonly draft: DraftIdentity;
  readonly previewedId: string | undefined;
  readonly onClose: () => void;
  readonly onSelect: (version: NotebookVersion) => void;
}) {
  const Marker = useApp().host.slots?.historyVersionMarker;
  const descriptionId = useId();
  if (answer === undefined) {
    return null;
  }
  if (answer.kind === 'refused') {
    return <AlertNotice>{answer.message}</AlertNotice>;
  }
  if (answer.value.length === 0) {
    return <p className={note}>No versions yet</p>;
  }
  return (
    <div className={groups}>
      <Button
        variant="quiet"
        className={row}
        aria-current="true"
        aria-labelledby={`${descriptionId}-current-label`}
        aria-describedby={Marker === undefined ? undefined : `${descriptionId}-current`}
        data-selected
        onPress={onClose}
      >
        <span className={rowTime} id={`${descriptionId}-current-label`}>
          <span>Current draft</span>
          {Marker !== undefined && (
            <span className={`${note} ${detailText}`} id={`${descriptionId}-current`}>
              <Marker draft={draft} versionId={undefined} />
            </span>
          )}
        </span>
      </Button>
      {dates.groups(answer.value).map((group, groupIndex) => (
        <section key={`${group.key}:${groupIndex}`} aria-label={group.label}>
          <h3 className={dayHeading}>{group.label}</h3>
          <ul className={list}>
            {group.versions.map(version => {
              const time = dates.row(version.capturedAt);
              const state =
                (version.reason === 'revert' ? ' · Restored' : '') +
                (version.id === previewedId ? ' · Previewed' : '');
              return (
                <li key={version.id}>
                  <Tooltip label={time.exact}>
                    <Button
                      variant="quiet"
                      className={row}
                      data-history-version={version.id}
                      aria-pressed={version.id === previewedId}
                      aria-labelledby={`${descriptionId}-${version.id}-prefix ${descriptionId}-${version.id}-age ${descriptionId}-${version.id}-detail`}
                      aria-describedby={`${descriptionId}-${version.id}-exact ${descriptionId}-${version.id}-detail`}
                      onPress={() => onSelect(version)}
                    >
                      <time dateTime={time.datetime} className={rowTime}>
                        <span className={age} id={`${descriptionId}-${version.id}-age`}>
                          {time.age}
                        </span>{' '}
                        <span className={rowDetail} id={`${descriptionId}-${version.id}-detail`}>
                          <span className={detailText}>
                            {time.clock}
                            {state}
                          </span>
                          {version.displayLabel !== undefined && (
                            <span className={detailText}>{version.displayLabel}</span>
                          )}
                          {Marker !== undefined && (
                            <span className={detailText}>
                              <Marker draft={draft} versionId={version.id} />
                            </span>
                          )}
                        </span>
                      </time>
                      <span hidden id={`${descriptionId}-${version.id}-prefix`}>
                        Version,
                      </span>
                      <span hidden id={`${descriptionId}-${version.id}-exact`}>
                        {time.exact}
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

function HistoryFooter({
  selected,
  isBusy,
  hasError,
  onClose,
  onBack,
  onRevert
}: {
  readonly selected: NotebookVersion | undefined;
  readonly isBusy: boolean;
  readonly hasError: boolean;
  readonly onClose: () => void;
  readonly onBack: (version: NotebookVersion) => void;
  readonly onRevert: () => void;
}) {
  return (
    <footer className={footer} data-history-footer aria-busy={selected !== undefined && isBusy}>
      {selected === undefined ? (
        <Button variant="quiet" onPress={onClose}>
          Close history
        </Button>
      ) : (
        <>
          <Button variant="quiet" onPress={() => onBack(selected)}>
            Back to history
          </Button>
          <Button aria-label="Restore this version" isDisabled={isBusy || hasError} onPress={onRevert}>
            <PendingLabel status={isBusy ? 'pending' : 'settled'}>Restore this version</PendingLabel>
          </Button>
        </>
      )}
    </footer>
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
  _highContrast: {
    '&:is([aria-pressed="true"], [data-selected])': {
      backgroundColor: 'accent',
      color: 'onAccent',
      _focusVisible: {outlineColor: 'onAccent'}
    }
  },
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
  '& > :first-child': {flexShrink: '0'}
});
const detailText = css({
  minWidth: 'none',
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
  borderBlockStartWidth: 'control',
  borderBlockStartStyle: 'solid',
  borderBlockStartColor: 'border',
  paddingBlockStart: 'sidePanel.gap',
  boxSizing: 'content-box',
  '& > button': {minWidth: 'none', flexShrink: '1'},
  '& button > span': {minWidth: 'none', color: 'inherit'}
});

const preview = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'sidePanel',
  minWidth: 'none',
  _focusVisible: {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'focusRing',
    outlineOffset: 'calc(-1 * {spacing.focusRing.offset})'
  }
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

/** @sideEffect Starts each source preview at its heading without moving the panel. */
function useHistoryPreviewFocus(selected: NotebookVersion | undefined) {
  const previewRef = useRef<HTMLElement>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (selected !== undefined) {
      regionRef.current?.scrollTo({top: 0});
      previewRef.current?.focus({preventScroll: true});
    }
  }, [selected]);
  return {previewRef, regionRef};
}

/*
 * Helpers.
 */

/** @sideEffect Reads retained source without opening or running its notebook. */
async function readHistorySource(
  store: NotebookStore,
  notebookId: string,
  versionId: string | undefined
): Promise<Notebook> {
  if (versionId === undefined || store.versions === undefined) {
    throw new Error('Choose a version to preview.');
  }
  const answer = await store.versions.read(notebookId, versionId);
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
  refresh
}: {
  readonly versions: NotebookVersions;
  readonly notebookId: string;
  readonly versionId: string;
  readonly over: string;
  readonly refresh: () => Promise<HistoryAnswer>;
}) {
  const answer = await versions.revert(notebookId, versionId, over);
  if (answer.kind !== 'saved') {
    throw new Error(
      answer.kind === 'refused'
        ? answer.message
        : 'The notebook changed elsewhere. Close History and try again.'
    );
  }
  const history = await refresh().catch((error: unknown): HistoryAnswer => ({
    kind: 'refused',
    message: error instanceof Error ? error.message : String(error)
  }));
  return {version: answer.version, history};
}
