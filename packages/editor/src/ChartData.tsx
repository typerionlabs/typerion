import {checkIsControlValue} from '@typerionlabs/runtime';
import type {
  ChartPickPart,
  ControlDescriptor,
  ControlValue,
  DeferredFigure,
  FigureValue,
  RuntimeHost,
  TablePage,
  TableQuery
} from '@typerionlabs/runtime';
import {Checkbox, chevronDownGlyph, chevronRightGlyph, NativeButton, resetGlyph} from '@typerionlabs/ui';
import {useEffect, useId, useRef, useState} from 'react';
import type {ComponentProps} from 'react';

import {DataTable} from '#/DataTable.tsx';
import type {PickOutcome, TableDisplay} from '#/DataTable.tsx';
import {DisplayFrame} from '#/DisplayFrame.tsx';
import type {ChartZoom, LiveRun} from '#/DisplayFrame.tsx';
import type {LoadRecordedFigure} from '#/recordedFigures.ts';
import type {FrameSizing} from '#/RecordedHeight.tsx';
import type {TablePicks} from '#/runStates.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type ChartControl = Extract<ControlDescriptor, {kind: 'chartPick'}>;
type Point = Extract<ChartPickPart, {kind: 'point'}>['point'];
type Choice = 'follow' | 'off';

/**
 * Who the figure is shown to. A reader never sees why the chart's own details are missing, since that is
 * a limit of the description and not of the figure. The author sees it, so they can choose to change
 * their chart.
 */
export type FigureMode = 'edit' | 'read';
type ChartTablePick = {
  readonly control: ChartControl | undefined;
  readonly points: readonly Point[];
  readonly only: readonly Point[] | undefined;
  readonly mode: 'one' | 'many' | undefined;
  readonly chartChange: (value: ControlValue) => void;
  readonly sendRows: (ids: readonly string[]) => PickOutcome;
  readonly onOnlyChange: NonNullable<ComponentProps<typeof Checkbox>['onChange']>;
};

/*
 * Constants.
 */

const ANNOUNCE_DELAY_MS = 600;
const EMPTY_POINTS: readonly Point[] = [];

/**
 * One reader copy per figure and per loader. A frame tracks its drawing by the display it was given, so
 * a fresh copy on every render would restart its deadline and forget a failed drawing.
 */
const READER_FIGURES = new WeakMap<FigureValue, FigureValue>();
const READER_LOADS = new WeakMap<LoadRecordedFigure, LoadRecordedFigure>();

/*
 * Components.
 */

export function ChartData({
  cellName,
  sandboxOrigin,
  figure,
  sizing,
  liveRun = 'matching',
  figureMode,
  control,
  queryPhase,
  onQuery,
  onControlChange,
  onRedrawChart,
  onLoadFigure
}: {
  cellName: string;
  sandboxOrigin: string;
  /** The figure, or a recorded one deferred, whose data shows here while its drawing loads. */
  figure: FigureValue | DeferredFigure;
  sizing?: FrameSizing | undefined;
  liveRun?: LiveRun;
  figureMode?: FigureMode;
  control: Extract<ControlDescriptor, {kind: 'chartPick'}> | undefined;
  queryPhase?: ComponentProps<typeof DataTable>['queryPhase'];
  onQuery: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  onControlChange: (controlId: number, value: ControlValue) => void;
  onRedrawChart?: RuntimeHost['redrawChart'];
  onLoadFigure?: LoadRecordedFigure | undefined;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const tableId = useId();
  const data = figure.data;
  const hasDetails = checkHasDetails(figure, figureMode);
  const pick = useChartTablePick(control, data?.rowCount ?? 0, onControlChange);
  const {points, mode, chartChange} = pick;
  const count = points.length;
  const announcement = usePickAnnouncement(points, data?.rowCount ?? 0);
  const label = disclosureLabel(isOpen, count);
  const glyph = isOpen ? chevronDownGlyph : chevronRightGlyph;

  const picking = readPicking(control, chartChange);
  return (
    <div className={chartData}>
      <DisplayFrame
        cellName={cellName}
        sandboxOrigin={sandboxOrigin}
        display={computeShownDisplay(figure, figureMode)}
        sizing={sizing}
        liveRun={liveRun}
        picking={picking}
        onRedrawChart={onRedrawChart}
        onLoadFigure={readShownLoad(onLoadFigure, figureMode)}
        renderFoot={zoom => {
          if (!hasDetails && !zoom.isZoomed) {
            return undefined;
          }
          return (
            <>
              {mode === 'many' && (
                <span className={srOnly} role="status">
                  {announcement}
                </span>
              )}
              <div className={chartFoot}>
                {hasDetails && (
                  <NativeButton
                    className={disclosure}
                    variant="quiet"
                    size="sm"
                    glyph={glyph}
                    aria-expanded={isOpen}
                    aria-controls={tableId}
                    onPress={() => setIsOpen(current => !current)}
                  >
                    {label}
                  </NativeButton>
                )}
                <ResetZoom zoom={zoom} />
              </div>
              {hasDetails && (
                <div id={tableId} hidden={!isOpen} className={tableBox}>
                  {isOpen && (
                    <ChartDataTable
                      cellName={cellName}
                      figure={figure}
                      pick={pick}
                      queryPhase={queryPhase}
                      onQuery={onQuery}
                    />
                  )}
                </div>
              )}
            </>
          );
        }}
      />
    </div>
  );
}

/**
 * Keeps its footer space when hidden. Native clicks survive a cross-origin pinch even when the browser
 * loses its pointer stream.
 */
function ResetZoom({zoom}: {zoom: ChartZoom}) {
  return (
    <NativeButton
      className={resetZoomButton}
      size="sm"
      glyph={resetGlyph}
      data-shown={zoom.isZoomed}
      onPress={zoom.reset}
    >
      Reset zoom
    </NativeButton>
  );
}

function ChartDataTable({
  cellName,
  figure,
  pick,
  queryPhase,
  onQuery
}: {
  cellName: string;
  figure: FigureValue | DeferredFigure;
  pick: ChartTablePick;
  queryPhase: ComponentProps<typeof DataTable>['queryPhase'];
  onQuery: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
}) {
  const data = figure.data;
  if (data === undefined) {
    return <p role="alert">{figure.dataError}</p>;
  }
  const table: TableDisplay = {
    kind: 'table',
    columns: data.columns,
    rows: data.rows,
    rowCount: data.rowCount,
    tableId: data.tableId
  };
  const {points, mode, only, onOnlyChange} = pick;
  const count = points.length;
  const picks: TablePicks = {rowIds: points.map(pointId), revision: 0, dropped: 0};
  const source = readPickSource(pick.control, mode, data.tableId, only);
  return (
    <DataTable
      cellName={cellName}
      table={table}
      picks={picks}
      pickSource={source}
      queryPhase={queryPhase}
      onQuery={onQuery}
      onPick={pick.sendRows}
      onMatch={() => 'refused'}
      besideSearch={
        mode === 'many' && (
          <span className={pickedBar}>
            <span>
              {formatCount(count)} of {formatCount(data.rowCount)} picked
            </span>
            <Checkbox isSelected={only !== undefined} isDisabled={count === 0} onChange={onOnlyChange}>
              Picked only
            </Checkbox>
          </span>
        )
      }
    />
  );
}

/*
 * Styles.
 */

const chartData = css({display: 'flex', flexDirection: 'column', gap: 'authorControl.gap', minWidth: 'none'});
const chartFoot = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'authorControl.gap',
  minWidth: 'none'
});
const resetZoomButton = css({
  marginInlineStart: 'auto',
  '&[data-shown="false"]': {visibility: 'hidden'}
});
const tableBox = css({minWidth: 'none', maxWidth: 'fill'});
const disclosure = css({color: 'accent', alignSelf: 'flex-start', paddingInline: 'none'});
const pickedBar = css({display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 'control.gap'});
const srOnly = css({srOnly: true});

/*
 * Hooks.
 */

/** @sideEffect Announces settled pick changes after their controls have spoken. */
function usePickAnnouncement(points: readonly Point[], rowCount: number): string {
  const [announcement, setAnnouncement] = useState('');
  const pointKey = JSON.stringify(points);
  const heard = useRef(pointKey);
  const count = points.length;
  useEffect(() => {
    if (heard.current === pointKey) {
      return undefined;
    }
    heard.current = pointKey;
    const message = describePick(count, rowCount);
    const timer = window.setTimeout(() => setAnnouncement(message), ANNOUNCE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pointKey, count, rowCount]);
  return announcement;
}

/** @sideEffect Keeps the view restriction and submits checked chart-control moves. */
function useChartTablePick(
  control: ChartControl | undefined,
  rowCount: number,
  onControlChange: (controlId: number, value: ControlValue) => void
): ChartTablePick {
  const [choice, setChoice] = useState<Choice>('follow');
  const [kept, setKept] = useState<readonly Point[] | undefined>();
  const partIndex = findPointAxis(control);
  const points = readControlPoints(control, partIndex);
  const mode = readMode(control, partIndex);
  const only = readRestriction(points.length, choice, kept, rowCount);
  if (points.length === 0 && kept !== undefined) {
    setKept(undefined);
  }
  const chartChange = (value: ControlValue): void => {
    if (control === undefined) {
      return;
    }
    if (choice !== 'off' && typeof value === 'object' && 'pick' in value) {
      setKept(readNonempty(readPartPoints(value.pick[partIndex])));
    }
    onControlChange(control.id, value);
  };
  const sendRows = (ids: readonly string[]): PickOutcome => {
    if (control === undefined) {
      return 'refused';
    }
    const value = computeRowPick(control, partIndex, ids, mode);
    if (value === undefined) {
      return 'refused';
    }
    if (ids.length === 0) {
      setKept(undefined);
    }
    onControlChange(control.id, value);
    return 'sent';
  };
  const onOnlyChange: NonNullable<ComponentProps<typeof Checkbox>['onChange']> = isSelected => {
    if (isSelected) {
      setChoice('follow');
      setKept(readNonempty(points));
      return;
    }
    setChoice('off');
    setKept(undefined);
  };
  return {control, points, only, mode, chartChange, sendRows, onOnlyChange};
}

/*
 * Helpers.
 */

function computeRowPick(
  control: ChartControl,
  partIndex: number,
  ids: readonly string[],
  mode: 'one' | 'many' | undefined
): ControlValue | undefined {
  if (mode === undefined || partIndex < 0) {
    return undefined;
  }
  const part = makePart(ids.map(parsePointId), mode);
  const value = {
    bindingId: control.bindingId,
    pick: control.value.map((current, index) => {
      if (index === partIndex) {
        return part;
      }
      return current;
    })
  };
  if (!checkIsControlValue(control, value)) {
    return undefined;
  }
  return value;
}

/** A figure, or a recorded one deferred, as `figureMode` shows it. */
function computeShownDisplay(
  figure: FigureValue | DeferredFigure,
  figureMode: FigureMode | undefined
): FigureValue | DeferredFigure {
  return figure.kind === 'figure' ? figure : computeShownFigure(figure, figureMode);
}

/**
 * A figure without its marks note for a reader. Its accessible name still comes from its axes.
 * @sideEffect Caches the reader copy in `READER_FIGURES`.
 */
function computeShownFigure(figure: FigureValue, figureMode: FigureMode | undefined): FigureValue {
  if (figureMode !== 'read' || figure.kind !== 'svg' || figure.marksError === undefined) {
    return figure;
  }
  const held = READER_FIGURES.get(figure);
  if (held !== undefined) {
    return held;
  }
  const {marksError: _marksError, ...shown} = figure;
  READER_FIGURES.set(figure, shown);
  return shown;
}

/**
 * A recorded figure's drawing, loaded without its marks note for a reader.
 * @sideEffect Caches the reader loader in `READER_LOADS`.
 */
function readShownLoad(
  onLoadFigure: LoadRecordedFigure | undefined,
  figureMode: FigureMode | undefined
): LoadRecordedFigure | undefined {
  if (figureMode !== 'read' || onLoadFigure === undefined) {
    return onLoadFigure;
  }
  const held = READER_LOADS.get(onLoadFigure);
  if (held !== undefined) {
    return held;
  }
  const load: LoadRecordedFigure = async hash => {
    const figure = await onLoadFigure(hash);
    return figure === undefined ? undefined : computeShownFigure(figure, figureMode);
  };
  READER_LOADS.set(onLoadFigure, load);
  return load;
}

/** A reader gets the data control only with data to show. The author also gets it to read why not. */
function checkHasDetails(figure: FigureValue | DeferredFigure, figureMode: FigureMode | undefined): boolean {
  if (figure.data !== undefined) {
    return true;
  }
  return figureMode !== 'read' && figure.dataError !== undefined;
}

function readPicking(control: ChartControl | undefined, onChange: (value: ControlValue) => void) {
  if (control === undefined) {
    return undefined;
  }
  return {control, onChange};
}

function findPointAxis(control: ChartControl | undefined): number {
  if (control === undefined) {
    return -1;
  }
  return control.axes.findIndex(axis => axis.kind === 'point' || axis.kind === 'points');
}

function readMode(control: ChartControl | undefined, index: number): 'one' | 'many' | undefined {
  const axis = control?.axes[index];
  if (axis?.kind === 'point') {
    return 'one';
  }
  if (axis?.kind === 'points') {
    return 'many';
  }
  return undefined;
}

function readControlPoints(control: ChartControl | undefined, index: number): readonly Point[] {
  return readPartPoints(control?.value[index]);
}

function readPartPoints(part: ChartPickPart | undefined): readonly Point[] {
  if (part?.kind === 'point') {
    return [part.point];
  }
  if (part?.kind === 'points') {
    return part.points;
  }
  return EMPTY_POINTS;
}

function readNonempty(points: readonly Point[]): readonly Point[] | undefined {
  if (points.length === 0) {
    return undefined;
  }
  return points;
}

function readRestriction(
  count: number,
  choice: Choice,
  kept: readonly Point[] | undefined,
  rowCount: number
): readonly Point[] | undefined {
  if (count === 0 || choice === 'off' || kept === undefined) {
    return undefined;
  }
  if (kept.every(point => point.index < rowCount)) {
    return kept;
  }
  return kept.filter(point => point.index < rowCount);
}

function readPickSource(
  control: ChartControl | undefined,
  mode: 'one' | 'many' | undefined,
  tableId: number,
  only: readonly Point[] | undefined
) {
  if (control === undefined || mode === undefined) {
    return undefined;
  }
  return {mode, pointProjection: {tableId, controlId: control.id, bindingId: control.bindingId, only}};
}

function pointId(point: Point): string {
  return `${point.series}:${point.index}`;
}

function parsePointId(id: string): Point {
  const separator = id.indexOf(':');
  return {series: Number(id.slice(0, separator)), index: Number(id.slice(separator + 1))};
}

function makePart(points: readonly Point[], mode: 'one' | 'many'): ChartPickPart {
  const first = points[0];
  if (first === undefined) {
    return {kind: 'all'};
  }
  if (mode === 'one') {
    return {kind: 'point', point: first};
  }
  return {kind: 'points', points};
}

function disclosureLabel(isOpen: boolean, count: number): string {
  if (isOpen) {
    return 'Hide data';
  }
  if (count === 0) {
    return 'Show data';
  }
  return `Show ${formatCount(count)} picked`;
}

function describePick(count: number, total: number): string {
  if (count === 0) {
    return 'Pick cleared, showing everything';
  }
  return `${formatCount(count)} of ${formatCount(total)} picked`;
}

function formatCount(count: number): string {
  return count.toLocaleString();
}
