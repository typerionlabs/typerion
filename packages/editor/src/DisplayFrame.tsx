import {
  computeFrameUrl,
  followDisplayPointer,
  FRAME_SANDBOX,
  listenForChartLimits,
  listenForChartPick,
  listenForChartZoom,
  listenForDisplayFailure,
  listenForDisplayProgress,
  listenForFrameHeight,
  listenForFrameShortcuts,
  resetChartZoom,
  showChartPick,
  showDisplay
} from '@typerionlabs/runtime';
import type {
  ChartRedraw,
  ControlDescriptor,
  ControlValue,
  DeferredFigure,
  FigureValue,
  FrameTheme,
  RuntimeHost
} from '@typerionlabs/runtime';
import type {RecordedNativeDrawing} from '@typerionlabs/runtime/recording';
import {announce, Button, useIsHydrated} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {CSSProperties, ReactEventHandler, ReactNode, RefObject} from 'react';

import {useIsDrawingDestination} from '#/drawingDestination.tsx';
import {readFrameTheme, subscribeToFrameTheme} from '#/lib/colorScheme.ts';
import {HELD_OUTPUT, heldOutputStyles} from '#/lib/controlAnchors.ts';
import {createNearScreenObserver} from '#/lib/nearScreen.ts';
import type {LoadRecordedFigure} from '#/recordedFigures.ts';
import {DrawingPending, PendingBetweenCaptures, RecordedHeight} from '#/RecordedHeight.tsx';
import type {FrameSizing} from '#/RecordedHeight.tsx';
import {SavedCaptures} from '#/SavedCaptures.tsx';
import type {CaptureFit} from '#/SavedCaptures.tsx';
import {useReservedHeight} from '#/useReservedHeight.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** How the frame's chart library has loaded: first try, after its one fresh frame, or not at all. */
type LibraryLoad = 'loading' | 'retried' | 'failed';

type DrawingFailure = 'draw' | 'load' | 'timeout';

/**
 * How a recorded figure's live run stands against its recording: drawing from the same inputs, from
 * changed ones, or `ended` once it failed or was skipped, so a figure waiting for its drawing says it
 * couldn't be drawn rather than wait for one that won't come.
 */
export type LiveRun = 'matching' | 'changed' | 'ended';

type FrameAddress = {
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly url: string;
};

type FrameLoad = {
  readonly frame: HTMLIFrameElement;
  readonly sandboxOrigin: string;
  readonly generation: number;
};

/** The shared chart footer follows the drawing, rather than a library-specific button. */
export type ChartZoom = {
  readonly isZoomed: boolean;
  readonly reset: () => void;
};

type ZoomReport = {
  readonly frame: HTMLIFrameElement;
  readonly chartId: number | undefined;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly isZoomed: boolean;
};

type RedrawReport = {
  readonly frame: HTMLIFrameElement;
  readonly cellName: string;
  readonly display: FigureValue;
  readonly onRedrawChart: RuntimeHost['redrawChart'] | undefined;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly redraw: ChartRedraw;
};

/*
 * Constants.
 */

/** The height a figure's box holds before its frame reports, a minimum the frame grows past. */
const RESERVED_HEIGHT = '--reserved-frame-height';

/** How long a frame whose chart library failed to load waits before its one fresh try, as a CDN recovers. */
const RELOAD_DELAY_MS = 1500;

/** Bounds bootstrap and drawing separately from the library's own no-progress deadline. */
const DRAW_DEADLINE_MS = 30_000;

/** Edit and Preview reuse a result, so remounting its frame must not repeat its description. */
const SPOKEN_FIGURES = new WeakSet<FigureValue | DeferredFigure>();

/*
 * Components.
 */

/**
 * The frame a cell's figure draws in, on the notebook's sandbox origin, so markup and specs from notebook
 * code never enter the page. The figure is posted in once the frame loads, and again as it or the page's
 * theme changes, and the frame follows the height it reports. A chart library that fails to load gets one
 * fresh frame, then the reader's Retry. A figure its library throws drawing says so, since drawing it
 * again would throw again. A saved picture or a named stand-in covers a recorded drawing until its
 * frame nears the screen or the reader requests it. Live figures draw without waiting for scrolling.
 */
export function DisplayFrame({
  cellName,
  sandboxOrigin,
  display,
  sizing,
  liveRun = 'matching',
  picking,
  onRedrawChart,
  onLoadFigure,
  renderFoot
}: {
  cellName: string;
  sandboxOrigin: string;
  display: FigureValue | DeferredFigure;
  /** The frame's recorded height against its width, which its box holds until the frame reports. */
  sizing?: FrameSizing | undefined;
  liveRun?: LiveRun;
  picking:
    | {
        readonly control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}>;
        readonly onChange: (value: ControlValue) => void;
      }
    | undefined;
  onRedrawChart?: RuntimeHost['redrawChart'];
  /** Loads a deferred figure's drawing, which a frame showing one needs. */
  onLoadFigure?: LoadRecordedFigure | undefined;
  renderFoot: (zoom: ChartZoom) => ReactNode;
}) {
  // A figure whose inputs a reader changed keeps its previous picture or drawing in view, as a cell
  // running again keeps its output, until its new drawing replaces it. Only a late recorded drawing is
  // never loaded for it.
  const hasChangedInputs = liveRun === 'changed';
  const shouldAwaitLive = checkShouldAwaitLive(display);
  const hasRecordedLegend = display.legendPick !== undefined;
  const {native, frameSizing} = useNativeReservation(display, sizing);
  const {
    frameDocument,
    frame,
    generation,
    isLoaded,
    reloadFrame,
    height,
    accessibleName,
    displayState,
    figureRef
  } = useFigureFrame({sandboxOrigin, cellName, display, sizing: frameSizing});
  const {
    src: imageSrc,
    description: imageDescription,
    widths: imageWidths,
    heights: imageHeights,
    loading: imageLoading,
    onError: onImageError
  } = useRecordedImage(display, height, shouldAwaitLive ? 'changed' : 'matching');
  const {canDraw, requestDrawing} = useFigureAdmission(figureRef, display, imageSrc);
  const {
    failure: liveFailure,
    retry,
    zoom
  } = useLiveDrawing({
    frame,
    sandboxOrigin,
    generation,
    isLoaded,
    cellName,
    display,
    canLoadFigure: canDraw && !hasChangedInputs && !shouldAwaitLive,
    height,
    onLoadFigure,
    onRedrawChart,
    reloadFrame
  });
  const failure = readShownFailure(liveFailure, shouldAwaitLive, liveRun);
  const shown = computeDrawingState({
    failure,
    displayState,
    height,
    imageSrc,
    hasRecordedLegend,
    shouldAwaitLive
  });
  const words = describeFigure(cellName, {
    height: shown.height,
    name: accessibleName,
    hasData: display.data !== undefined,
    imageDescription,
    isRecorded: display.kind === 'figure'
  });
  useChartPicks({
    frame,
    sandboxOrigin,
    generation,
    isLoaded,
    picking,
    hasRecordedLegend
  });

  if (shown.isFailureOnly && native === undefined) {
    return <NotDrawn cellName={cellName} failure={failure} onRetry={retry} />;
  }
  return (
    <>
      <figure
        ref={figureRef}
        className={figure}
        aria-label={words.name}
        aria-description={words.description}
        data-output-card=""
        data-display-cell={cellName}
        data-display-state={shown.state}
        data-pending={shown.isPending}
        {...HELD_OUTPUT}
      >
        <FrameContent
          cellName={cellName}
          frameDocument={frameDocument}
          frameKey={`${sandboxOrigin}:${generation}`}
          height={height}
          sizing={frameSizing}
          isNear={canDraw}
          isCovered={shown.isCovered}
          isInputBlocked={shown.isInputBlocked}
          hasNative={native !== undefined}
          hasImage={imageSrc !== undefined}
          shouldHoldReservation={native?.eligibility.isEligible === false}
          onShow={requestDrawing}
        />
        <SavedImage
          cellName={cellName}
          src={imageSrc}
          loading={imageLoading}
          height={height}
          native={native}
          widths={imageWidths}
          heights={imageHeights}
          shouldAwaitLive={shouldAwaitLive}
          isPending={failure === undefined}
          onError={onImageError}
        />
        <DrawingCover
          cellName={cellName}
          native={native}
          imageSrc={imageSrc}
          height={shown.height}
          failure={failure}
          onRetry={retry}
        />
      </figure>
      {renderFoot(zoom)}
      <NotDrawn cellName={cellName} failure={shown.footerFailure} onRetry={retry} savedImage={imageSrc} />
    </>
  );
}

function SavedImage({
  cellName,
  src,
  loading,
  height,
  native,
  widths,
  heights,
  shouldAwaitLive,
  isPending,
  onError
}: {
  cellName: string;
  src: string | undefined;
  loading: 'eager' | 'lazy';
  height: number | undefined;
  native: RecordedNativeDrawing | undefined;
  widths: readonly number[] | undefined;
  heights: readonly number[] | undefined;
  /** The live drawing waits for the reader's own run, so a box far from every capture would never fill. */
  shouldAwaitLive: boolean;
  isPending: boolean;
  onError: () => void;
}) {
  const load = useImageLoad(src);
  if (src === undefined || height !== undefined) {
    return undefined;
  }
  const image = {...load.image, loading, src, alt: '', 'data-recorded-figure': cellName, onError};
  const isLoading = isPending && !load.isLoaded;
  const isAwaitingLive = isPending && load.isLoaded;
  const strip = readCaptureStrip(native, widths, heights);
  const pending = isLoading && <DrawingPending />;
  if (strip !== undefined) {
    return (
      <>
        <SavedCaptures
          stripKey={`${cellName}:figure`}
          widths={strip.widths}
          heights={strip.heights}
          fit={computeCaptureFit(isAwaitingLive, shouldAwaitLive)}
          image={image}
        />
        {pending}
      </>
    );
  }
  return (
    <>
      <img {...image} className={recordedImage} data-native={native === undefined ? undefined : ''} />
      {pending}
      <PendingBetweenCaptures widths={isAwaitingLive ? widths : undefined} />
    </>
  );
}

function DrawingCover({
  cellName,
  native,
  imageSrc,
  height,
  failure,
  onRetry
}: {
  cellName: string;
  native: RecordedNativeDrawing | undefined;
  imageSrc: string | undefined;
  height: number | undefined;
  failure: DrawingFailure | undefined;
  onRetry: () => void;
}) {
  if (native === undefined || imageSrc !== undefined) {
    return undefined;
  }
  if (failure !== undefined) {
    return (
      <div className={reservedFailure}>
        <NotDrawn cellName={cellName} failure={failure} onRetry={onRetry} />
      </div>
    );
  }
  return height === undefined ? <DrawingPending /> : undefined;
}

/** A fresh frame can recover a load or timeout failure, unlike a drawing the library rejected. */
function NotDrawn({
  cellName,
  failure,
  onRetry,
  savedImage
}: {
  cellName: string;
  failure: DrawingFailure | undefined;
  onRetry: () => void;
  savedImage?: string;
}) {
  if (failure === undefined) {
    return undefined;
  }
  const isLoadFailure = failure === 'load';
  const canRetry = failure !== 'draw';
  const drawingMessage =
    savedImage !== undefined
      ? 'The live figure couldn’t be drawn. The saved figure is still shown.'
      : 'The figure couldn’t be drawn.';
  const message = isLoadFailure ? 'The chart’s library couldn’t load.' : drawingMessage;
  const label = isLoadFailure
    ? `Figure of cell ${cellName}: the chart’s library couldn’t load.`
    : `Figure of cell ${cellName} couldn’t be drawn.`;
  return (
    <div
      className={problem}
      role="alert"
      aria-label={label}
      data-display-cell={cellName}
      data-display-state="failed"
      data-display-error={message}
    >
      <p>{message}</p>
      {canRetry && (
        <p>
          <Button size="sm" onPress={onRetry}>
            Retry
          </Button>
        </p>
      )}
    </div>
  );
}

function FrameContent({
  cellName,
  frameDocument,
  frameKey,
  height,
  sizing,
  isNear,
  isCovered,
  isInputBlocked,
  hasNative,
  hasImage,
  shouldHoldReservation,
  onShow
}: {
  cellName: string;
  frameDocument: ReturnType<typeof useFrameDocument>;
  frameKey: string;
  height: number | undefined;
  sizing: FrameSizing | undefined;
  isNear: boolean;
  isCovered: boolean;
  isInputBlocked: boolean;
  hasNative: boolean;
  hasImage: boolean;
  shouldHoldReservation: boolean;
  onShow: (() => void) | undefined;
}) {
  const {frameUrl, mountFrame, acknowledgeLoad} = frameDocument;
  const isDestination = useIsDrawingDestination();
  const frameStyle = {'--frame-height': height === undefined ? undefined : `${height}px`} as CSSProperties;
  const tabIndex = isCovered ? -1 : undefined;
  return (
    <>
      <RecordedHeight
        sizingKey={`${cellName}:display`}
        sizing={sizing}
        reportedHeight={shouldHoldReservation ? undefined : height}
      />
      {isNear && frameUrl !== undefined && (
        <iframe
          key={frameKey}
          ref={mountFrame}
          src={frameUrl}
          className={frameBox}
          style={frameStyle}
          sandbox={FRAME_SANDBOX}
          data-covered={isCovered ? '' : undefined}
          aria-hidden={isCovered}
          inert={isInputBlocked}
          tabIndex={tabIndex}
          title={isDestination ? `Figure of cell ${cellName}` : `Previous figure of cell ${cellName}`}
          onLoad={acknowledgeLoad}
        />
      )}
      <FigurePlaceholder
        height={height}
        hasImage={hasImage}
        hasNative={hasNative}
        isNear={isNear}
        onShow={onShow}
      />
    </>
  );
}

/** The same action row keeps live and deferred placeholders at their first-paint height. */
function FigurePlaceholder({
  height,
  hasImage,
  hasNative,
  isNear,
  onShow
}: {
  height: number | undefined;
  hasImage: boolean;
  hasNative: boolean;
  isNear: boolean;
  onShow: (() => void) | undefined;
}) {
  if (height !== undefined || hasImage || hasNative) {
    return undefined;
  }
  return (
    <div className={placeholder}>
      <Button variant="quiet" size="sm" onPress={onShow} isDisabled={isNear || onShow === undefined}>
        {isNear ? 'Drawing figure…' : 'Show figure'}
      </Button>
    </div>
  );
}

/*
 * Styles.
 */

/** The figure runs edge to edge in the output column, its frame stretched to the figure's width. */
const figure = css({
  ...heldOutputStyles,
  display: 'grid',
  marginInline: '-output',
  '&[data-pending="true"]': {minHeight: 'var(--reserved-frame-height, 0px)'}
});

/**
 * A frame with no height yet keeps the least height a browser won't throttle it for, which a matching
 * negative margin takes back out of the box. A throttled frame can hold back the very drawing that
 * would give it a height. Its viewport stays that short, so a drawing that fills its viewport measures
 * what it would with none.
 */
const frameBox = css({
  display: 'block',
  gridArea: '1 / 1',
  justifySelf: 'stretch',
  minWidth: 0,
  height: 'max({sizes.pendingFrame}, var(--frame-height, var(--reserved-frame-height, 0px)))',
  marginBlockEnd:
    'calc(min({sizes.pendingFrame}, var(--frame-height, var(--reserved-frame-height, 0px))) - {sizes.pendingFrame})',
  '&[data-covered]': {opacity: 0},
  borderWidth: 'none'
});

const recordedImage = css({
  display: 'block',
  gridArea: '1 / 1',
  justifySelf: 'stretch',
  alignSelf: 'stretch',
  contain: 'size',
  objectFit: 'contain',
  minWidth: 0,
  '&[data-native]': {padding: 'output', objectFit: 'scale-down', objectPosition: 'center top'},
  minHeight: 0
});

const reservedFailure = css({gridArea: '1 / 1', alignSelf: 'center', padding: 'output'});

/** Over the frame's box, so a box held at a remembered height doesn't add the line below it. */
const placeholder = css({
  gridArea: '1 / 1',
  alignSelf: 'start',
  paddingInline: 'output',
  fontSize: 'note',
  color: 'text.muted'
});

const problem = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'output.gap',
  paddingBlock: 'notice.block',
  paddingInline: 'notice.inline',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'danger',
  borderRadius: 'notice',
  backgroundColor: 'surface',
  color: 'text'
});

/*
 * Hooks.
 */

/** @sideEffect Retains the first drawing's envelope while the notebook's live run starts. */
function useNativeReservation(display: FigureValue | DeferredFigure, sizing: FrameSizing | undefined) {
  const offeredNative = display.kind === 'figure' ? display.native : undefined;
  const offeredImage = display.kind === 'figure' ? display.image : undefined;
  const [held, setHeld] = useState({native: offeredNative, image: offeredImage});
  const native = display.kind === 'figure' ? offeredNative : held.native;
  const image = display.kind === 'figure' ? offeredImage : held.image;
  if (display.kind === 'figure' && (offeredNative !== held.native || offeredImage !== held.image)) {
    setHeld({native: offeredNative, image: offeredImage});
  }
  return {native, frameSizing: computeFigureSizing(native, sizing, image)};
}

/** @sideEffect Owns a figure's frame and reserved space. */
function useFigureFrame({
  sandboxOrigin,
  cellName,
  display,
  sizing
}: {
  sandboxOrigin: string;
  cellName: string;
  display: FigureValue | DeferredFigure;
  sizing: FrameSizing | undefined;
}) {
  const frameDocument = useFrameDocument(sandboxOrigin);
  const {frame, generation, isLoaded, reloadFrame} = frameDocument;
  const {
    height,
    accessibleName,
    state: displayState
  } = useDisplayHeight({frame, sandboxOrigin, generation, cellName, display});
  const figureRef = useReservedHeight(
    {kind: 'display', mode: 'read', cellName},
    RESERVED_HEIGHT,
    height,
    sizing
  );
  return {
    frameDocument,
    frame,
    generation,
    isLoaded,
    reloadFrame,
    height,
    accessibleName,
    displayState,
    figureRef
  };
}

/** @sideEffect Owns drawing, redraw and failure handling for the current frame generation. */
function useLiveDrawing({
  frame,
  sandboxOrigin,
  generation,
  isLoaded,
  cellName,
  display,
  canLoadFigure,
  height,
  onLoadFigure,
  onRedrawChart,
  reloadFrame
}: {
  frame: HTMLIFrameElement | null;
  sandboxOrigin: string;
  generation: number;
  isLoaded: boolean;
  cellName: string;
  display: FigureValue | DeferredFigure;
  canLoadFigure: boolean;
  height: number | undefined;
  onLoadFigure: LoadRecordedFigure | undefined;
  onRedrawChart: RuntimeHost['redrawChart'] | undefined;
  reloadFrame: () => void;
}) {
  const {figure: drawing, isUnavailable} = useDrawing(display, canLoadFigure, onLoadFigure);
  const redrawReport = useChartRedraw({
    frame,
    sandboxOrigin,
    generation,
    isLoaded,
    cellName,
    display: drawing,
    onRedrawChart
  });
  const zoom = useChartZoom({frame, sandboxOrigin, generation, display: drawing});
  const {load, isUndrawn, hasExpired, retry} = useDisplayFailure({
    frame,
    sandboxOrigin,
    generation,
    display: drawing,
    pending: {display, isNear: canLoadFigure, height},
    reloadFrame
  });
  useShownDrawing({
    frame,
    isLoaded,
    sandboxOrigin,
    generation,
    cellName,
    drawing,
    redrawReport,
    onRedrawChart
  });
  return {failure: readFailure({isUndrawn, isUnavailable, hasExpired, load}), retry, zoom};
}

/** @sideEffect Holds the saved picture only while its recorded inputs still match. */
function useRecordedImage(
  display: FigureValue | DeferredFigure,
  height: number | undefined,
  inputs: 'matching' | 'changed'
) {
  const offered = readSavedImage(display);
  const [held, setHeld] = useState(offered);
  const [failed, setFailed] = useState<string>();
  const image = selectSavedImage(display, offered, held, inputs);
  const nextHeld = computeHeldImage(display, height, image);
  if (held !== nextHeld) {
    setHeld(nextHeld);
  }
  const url = image?.imageURL;
  const src = url === failed ? undefined : url;
  return {
    src,
    ...readShownPicture(image, src),
    loading: image?.imageLoading ?? 'eager',
    onError: () => setFailed(src)
  };
}

/** Whether the saved picture at `src` has loaded, and the image props that tell. */
function useImageLoad(src: string | undefined) {
  const [loadedSrc, setLoadedSrc] = useState<string>();
  return {
    isLoaded: src !== undefined && loadedSrc === src,
    image: {
      ref: (element: HTMLImageElement | null) => {
        if (element?.complete === true && element.naturalWidth > 0) {
          setLoadedSrc(src);
        }
      },
      onLoad: () => setLoadedSrc(src)
    }
  };
}

/** What a reader is told of the saved picture, and the widths it draws at, while one shows. */
function readShownPicture(
  image: DeferredFigure | undefined,
  src: string | undefined
): {
  readonly description: string | undefined;
  readonly widths: readonly number[] | undefined;
  readonly heights: readonly number[] | undefined;
} {
  const picture = src === undefined ? undefined : image?.image;
  return {description: picture?.description, widths: picture?.widths, heights: picture?.heights};
}

function computeHeldImage(
  display: FigureValue | DeferredFigure,
  height: number | undefined,
  image: DeferredFigure | undefined
): DeferredFigure | undefined {
  if (display.kind === 'figure' || height === undefined) {
    return image;
  }
  return undefined;
}

/** A saved picture does not prove that the current run's drawing finished. */
function computeDrawingState({
  failure,
  displayState,
  height: reportedHeight,
  imageSrc,
  hasRecordedLegend,
  shouldAwaitLive
}: {
  failure: DrawingFailure | undefined;
  displayState: ReturnType<typeof useDisplayHeight>['state'];
  height: number | undefined;
  imageSrc: string | undefined;
  hasRecordedLegend: boolean;
  shouldAwaitLive: boolean;
}) {
  const height = shouldAwaitLive ? undefined : reportedHeight;
  const isCovered = height === undefined;
  // A pending handoff must not swallow the rest of a native legend gesture.
  const isInputBlocked = isCovered && !hasRecordedLegend;
  if (failure !== undefined) {
    return {
      state: 'failed',
      height,
      isPending: false,
      isFailureOnly: imageSrc === undefined,
      isCovered,
      isInputBlocked,
      footerFailure: imageSrc === undefined ? undefined : failure
    };
  }
  return {
    state: shouldAwaitLive ? 'pending' : displayState,
    height,
    isPending: height === undefined,
    isFailureOnly: false,
    isCovered,
    isInputBlocked,
    footerFailure: undefined
  };
}

/** @sideEffect Bounds a missing payload, silent frame or stalled draw once its box is admitted. */
function useDrawingDeadline({
  frame,
  sandboxOrigin,
  display,
  generation,
  isNear,
  height
}: {
  readonly frame: HTMLIFrameElement | null;
  readonly sandboxOrigin: string;
  readonly display: FigureValue | DeferredFigure;
  readonly generation: number;
  readonly isNear: boolean;
  readonly height: number | undefined;
}): boolean {
  const [expired, setExpired] = useState<
    {readonly display: FigureValue | DeferredFigure; readonly generation: number} | undefined
  >();
  useEffect(() => {
    if (!isNear || height !== undefined) {
      return undefined;
    }
    const expire = () => setExpired({display, generation});
    const timer = {id: window.setTimeout(expire, DRAW_DEADLINE_MS)};
    const stop =
      frame === null
        ? undefined
        : listenForDisplayProgress(frame, sandboxOrigin, phase => {
            window.clearTimeout(timer.id);
            if (phase === 'drawing') {
              timer.id = window.setTimeout(expire, DRAW_DEADLINE_MS);
            }
          });
    return () => {
      window.clearTimeout(timer.id);
      stop?.();
    };
  }, [frame, sandboxOrigin, display, generation, isNear, height]);
  return isNear && height === undefined && expired?.display === display && expired.generation === generation;
}

/** @sideEffect Admits recorded drawings on approach, cell focus or an explicit reader request. */
function useFigureAdmission(
  boxRef: RefObject<HTMLElement | null>,
  display: FigureValue | DeferredFigure,
  imageSrc: string | undefined
) {
  const [isNear, setIsNear] = useState(false);
  useEffect(() => {
    const box = boxRef.current;
    if (box === null) {
      return undefined;
    }
    const cell = box.closest('[data-cell]') ?? box;
    const admit = () => {
      setIsNear(true);
      observer.disconnect();
      cell.removeEventListener('focusin', admit);
    };
    const observer = createNearScreenObserver(box.ownerDocument, admit);
    observer.observe(box);
    cell.addEventListener('focusin', admit);
    // A native lane may finish after earlier output has pushed its focused cell's figure off screen.
    if (cell.contains(box.ownerDocument.activeElement)) {
      admit();
    }
    return () => {
      observer.disconnect();
      cell.removeEventListener('focusin', admit);
    };
  }, [boxRef]);
  return {
    canDraw: isNear || (display.kind !== 'figure' && imageSrc === undefined),
    requestDrawing: display.kind === 'figure' ? () => setIsNear(true) : undefined
  };
}

/**
 * The drawing to post once admitted. A live figure wins over a deferred one's late load.
 * @sideEffect Loads a deferred figure's drawing.
 */
function useDrawing(
  display: FigureValue | DeferredFigure,
  isNear: boolean,
  onLoadFigure: LoadRecordedFigure | undefined
): {readonly figure: FigureValue | undefined; readonly isUnavailable: boolean} {
  const [loaded, setLoaded] = useState<
    {readonly hash: string; readonly figure: FigureValue | undefined} | undefined
  >();
  const hash = display.kind === 'figure' ? display.hash : undefined;
  if (hash !== undefined && onLoadFigure === undefined) {
    throw new Error('A deferred recorded figure needs a way to load its drawing.');
  }
  useEffect(() => {
    if (hash === undefined || !isNear || onLoadFigure === undefined) {
      return undefined;
    }
    // Cleared when the figure changes or the frame leaves, so a stale answer is dropped.
    const request = {isCurrent: true};
    void onLoadFigure(hash).then(
      figure => {
        if (request.isCurrent) {
          setLoaded({hash, figure});
        }
      },
      () => {
        if (request.isCurrent) {
          setLoaded({hash, figure: undefined});
        }
      }
    );
    return () => {
      request.isCurrent = false;
    };
  }, [hash, isNear, onLoadFigure]);
  if (display.kind !== 'figure') {
    return {figure: display, isUnavailable: false};
  }
  if (!isNear || loaded?.hash !== display.hash) {
    return {figure: undefined, isUnavailable: false};
  }
  return {figure: loaded.figure, isUnavailable: loaded.figure === undefined};
}

/** @sideEffect Posts the drawing again on activation so its destination receives a fresh ready report. */
function useShownDrawing({
  frame,
  isLoaded,
  sandboxOrigin,
  generation,
  cellName,
  drawing,
  redrawReport,
  onRedrawChart
}: {
  readonly frame: HTMLIFrameElement | null;
  readonly isLoaded: boolean;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly cellName: string;
  readonly drawing: FigureValue | undefined;
  readonly redrawReport: RefObject<RedrawReport | undefined>;
  readonly onRedrawChart: RuntimeHost['redrawChart'] | undefined;
}): void {
  const isDestination = useIsDrawingDestination();
  const [theme, setTheme] = useState<FrameTheme | undefined>(undefined);
  useEffect(() => subscribeToFrameTheme(setTheme), []);
  useEffect(() => {
    if (!isLoaded || frame === null || drawing === undefined) {
      return;
    }
    // A chart's data is the page's to show under it, so the frame gets the drawing alone.
    const currentFigure = computeRedrawnFigure(
      drawing,
      redrawReport.current,
      frame,
      sandboxOrigin,
      generation,
      cellName,
      onRedrawChart
    );
    const {data: _data, dataError: _dataError, ...figure} = currentFigure;
    showDisplay(frame, sandboxOrigin, figure, theme ?? readFrameTheme());
  }, [
    frame,
    isLoaded,
    sandboxOrigin,
    drawing,
    theme,
    generation,
    redrawReport,
    cellName,
    onRedrawChart,
    isDestination
  ]);
}

/** @sideEffect Follows the figure's size, speaks its first description and relays frame input. */
function useDisplayHeight({
  frame,
  sandboxOrigin,
  generation,
  cellName,
  display
}: {
  readonly frame: HTMLIFrameElement | null;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly cellName: string;
  readonly display: FigureValue | DeferredFigure;
}): {
  readonly height: number | undefined;
  readonly accessibleName: string | undefined;
  readonly state: 'pending' | 'ready';
} {
  const [height, setHeight] = useState<number | undefined>(undefined);
  const [accessibleName, setAccessibleName] = useState<string | undefined>();
  const hasSpoken = useRef(false);
  const isDestination = useIsDrawingDestination();
  const checkIsDestination = useEffectEvent(() => isDestination);
  useEffect(() => {
    if (frame === null) {
      return undefined;
    }
    const stopHeight = listenForFrameHeight(frame, sandboxOrigin, (reported, {isPending, accessibleName}) => {
      // Only a drawn figure replaces the remembered box and becomes the next visit's height.
      if (checkIsDestination() && !isPending) {
        setHeight(reported);
        setAccessibleName(accessibleName);
        if (accessibleName !== undefined) {
          const shouldSpeak = !hasSpoken.current && !SPOKEN_FIGURES.has(display);
          hasSpoken.current = true;
          SPOKEN_FIGURES.add(display);
          if (shouldSpeak) {
            announce(`${accessibleName}. Cell ${cellName}.`);
          }
        }
      }
    });
    const stopShortcuts = listenForFrameShortcuts(frame, sandboxOrigin);
    const stopPointer = followDisplayPointer(frame, sandboxOrigin);
    return () => {
      stopHeight();
      stopShortcuts();
      stopPointer();
    };
  }, [frame, sandboxOrigin, generation, cellName, display]);
  return {height, accessibleName, state: height === undefined ? 'pending' : 'ready'};
}

/** @sideEffect Retains only the current live figure's successful redraw and frame listener. */
function useChartRedraw({
  frame,
  sandboxOrigin,
  generation,
  isLoaded,
  cellName,
  display,
  onRedrawChart
}: {
  readonly frame: HTMLIFrameElement | null;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly isLoaded: boolean;
  readonly cellName: string;
  readonly display: FigureValue | undefined;
  readonly onRedrawChart: RuntimeHost['redrawChart'] | undefined;
}): RefObject<RedrawReport | undefined> {
  const report = useRef<RedrawReport | undefined>(undefined);
  const chartId = display?.kind === 'svg' && display.zoom !== undefined ? display.chartId : undefined;
  // Read as each request arrives, so a rerun's new figure retires the requests its old one sent.
  const readFigure = useEffectEvent(() =>
    display?.kind === 'svg' && display.zoom !== undefined ? display : undefined
  );
  useEffect(() => {
    if (!isLoaded || frame === null || chartId === undefined) {
      return undefined;
    }
    return listenForChartLimits(
      frame,
      sandboxOrigin,
      readFigure,
      (requestedChartId, limits) => {
        if (onRedrawChart === undefined) {
          throw new Error('Only a live notebook can redraw this chart.');
        }
        return onRedrawChart(cellName, requestedChartId, limits);
      },
      redraw => {
        const display = readFigure();
        if (display === undefined) {
          return;
        }
        report.current = {
          frame,
          cellName,
          display,
          onRedrawChart,
          sandboxOrigin,
          generation,
          redraw
        };
      }
    );
  }, [frame, sandboxOrigin, generation, isLoaded, cellName, chartId, onRedrawChart]);
  return report;
}

/** @sideEffect Observes the current drawing's zoom and returns focus before its reset. */
function useChartZoom({
  frame,
  sandboxOrigin,
  generation,
  display
}: {
  readonly frame: HTMLIFrameElement | null;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly display: FigureValue | undefined;
}): ChartZoom {
  const [zoomed, setZoomed] = useState<ZoomReport | undefined>();
  const chartId = display?.kind === 'svg' ? display.chartId : undefined;
  const receiveZoom = useEffectEvent((owner: HTMLIFrameElement, isZoomed: boolean) => {
    setZoomed({frame: owner, chartId, sandboxOrigin, generation, isZoomed});
  });
  useEffect(() => {
    if (frame === null) {
      return undefined;
    }
    return listenForChartZoom(frame, sandboxOrigin, isZoomed => receiveZoom(frame, isZoomed));
  }, [frame, sandboxOrigin, generation]);
  const isZoomed =
    zoomed?.frame === frame &&
    zoomed.chartId === chartId &&
    zoomed.sandboxOrigin === sandboxOrigin &&
    zoomed.generation === generation &&
    zoomed.isZoomed;
  return {
    isZoomed,
    reset: () => {
      if (frame !== null) {
        frame.focus();
        resetChartZoom(frame, sandboxOrigin);
      }
    }
  };
}

/** @sideEffect Owns the configured frame document and its mounted load acknowledgement. */
function useFrameDocument(sandboxOrigin: string) {
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  // The live mount fences queued load events across replacements.
  const mountedOwner = useRef<FrameLoad | undefined>(undefined);
  // Each fresh frame is a new document, the one way to load a library its last document failed to.
  const [generation, setGeneration] = useState(0);
  const frameUrl = useFrameUrl(sandboxOrigin, generation);
  const [loadedFrame, setLoadedFrame] = useState<FrameLoad | undefined>(undefined);
  const isLoaded =
    loadedFrame?.frame === frame &&
    loadedFrame?.sandboxOrigin === sandboxOrigin &&
    loadedFrame?.generation === generation;
  const reloadFrame = (): void => {
    setLoadedFrame(undefined);
    setGeneration(current => current + 1);
  };
  const mountFrame = (node: HTMLIFrameElement | null) => {
    if (node === null) {
      return undefined;
    }
    const owner = {frame: node, sandboxOrigin, generation};
    mountedOwner.current = owner;
    setFrame(node);
    return () => {
      if (mountedOwner.current === owner) {
        mountedOwner.current = undefined;
        setFrame(current => (current === node ? null : current));
      }
    };
  };
  const acknowledgeLoad: ReactEventHandler<HTMLIFrameElement> = event => {
    const owner = mountedOwner.current;
    if (
      owner?.frame === event.currentTarget &&
      owner.sandboxOrigin === sandboxOrigin &&
      owner.generation === generation
    ) {
      setLoadedFrame(owner);
    }
  };
  return {frame, generation, isLoaded, frameUrl, mountFrame, acknowledgeLoad, reloadFrame};
}

/** @sideEffect Tracks the client-only configured URL for one frame document. */
function useFrameUrl(sandboxOrigin: string, generation: number): string | undefined {
  const [address, setAddress] = useState<FrameAddress | undefined>(undefined);
  const isHydrated = useIsHydrated();
  const isAddressCurrent = address?.sandboxOrigin === sandboxOrigin && address?.generation === generation;
  if (isHydrated && !isAddressCurrent) {
    setAddress({
      sandboxOrigin,
      generation,
      url: computeFrameUrl('display', sandboxOrigin, {
        appOrigin: window.location.origin,
        theme: readFrameTheme()
      })
    });
  }
  return isHydrated && isAddressCurrent ? address.url : undefined;
}

/** @sideEffect Subscribes to frame picks and posts the current retained pick. */
function useChartPicks({
  frame,
  sandboxOrigin,
  generation,
  isLoaded,
  picking,
  hasRecordedLegend
}: {
  readonly frame: HTMLIFrameElement | null;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly isLoaded: boolean;
  readonly picking: Parameters<typeof DisplayFrame>[0]['picking'];
  readonly hasRecordedLegend: boolean;
}): void {
  const source = hasRecordedLegend ? 'recorded' : 'live';
  const bindingId = picking?.control.bindingId;
  const readPicking = useEffectEvent((binding: string) =>
    picking?.control.bindingId === binding ? picking : undefined
  );
  useEffect(() => {
    if (isLoaded && frame !== null && picking !== undefined) {
      showChartPick(frame, sandboxOrigin, picking.control, source);
    }
  }, [frame, isLoaded, sandboxOrigin, generation, picking, source]);
  useEffect(() => {
    if (!isLoaded || frame === null || bindingId === undefined) {
      return undefined;
    }
    return listenForChartPick(
      frame,
      sandboxOrigin,
      () => readPicking(bindingId)?.control,
      pick => readPicking(bindingId)?.onChange({bindingId, pick}),
      source
    );
  }, [frame, isLoaded, sandboxOrigin, generation, bindingId, source]);
}

/** @sideEffect Owns the failed library's fresh-frame retry and listens for drawing failures. */
function useDisplayFailure({
  frame,
  sandboxOrigin,
  generation,
  display,
  pending,
  reloadFrame
}: {
  readonly frame: HTMLIFrameElement | null;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly display: FigureValue | undefined;
  readonly pending: {
    readonly display: FigureValue | DeferredFigure;
    readonly isNear: boolean;
    readonly height: number | undefined;
  };
  readonly reloadFrame: () => void;
}) {
  const hasExpired = useDrawingDeadline({...pending, frame, sandboxOrigin, generation});
  const [load, setLoad] = useState<LibraryLoad>('loading');
  const [undrawn, setUndrawn] = useState<FigureValue | undefined>(undefined);
  const reloadCurrentFrame = useEffectEvent(reloadFrame);
  useEffect(() => {
    if (frame === null) {
      return undefined;
    }
    const timer: {id: number | undefined} = {id: undefined};
    const stopListening = listenForDisplayFailure(frame, sandboxOrigin, failure => {
      if (failure === 'draw') {
        setUndrawn(display);
        reloadCurrentFrame();
        return;
      }
      if (load === 'retried') {
        setLoad('failed');
        return;
      }
      timer.id = window.setTimeout(() => {
        setLoad('retried');
        reloadCurrentFrame();
      }, RELOAD_DELAY_MS);
    });
    return () => {
      stopListening();
      window.clearTimeout(timer.id);
    };
  }, [frame, sandboxOrigin, generation, display, load]);
  return {
    load,
    hasExpired,
    // A drawing still loading has failed nothing.
    isUndrawn: display !== undefined && undrawn === display,
    retry: () => {
      setLoad('retried');
      reloadFrame();
    }
  };
}

/*
 * Helpers.
 */

function describeFigure(
  cellName: string,
  report: {
    readonly height: number | undefined;
    readonly name: string | undefined;
    readonly hasData: boolean;
    readonly imageDescription: string | undefined;
    readonly isRecorded: boolean;
  }
): {readonly name: string; readonly description: string | undefined} {
  const description = report.hasData ? 'Use Show data to read the chart’s values.' : undefined;
  if (report.height === undefined) {
    if (report.imageDescription !== undefined) {
      return {name: report.imageDescription, description};
    }
    // A recorded figure stands in for the drawing, so it reads as the figure it shows.
    if (report.isRecorded) {
      return {name: `Figure. Cell ${cellName}.`, description};
    }
    return {name: `Loading figure of cell ${cellName}`, description};
  }
  return {name: `${report.name ?? 'Figure'}. Cell ${cellName}.`, description};
}

function computeRedrawnFigure(
  display: FigureValue,
  report: RedrawReport | undefined,
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  generation: number,
  cellName: string,
  onRedrawChart: RuntimeHost['redrawChart'] | undefined
): FigureValue {
  if (report === undefined || report.display !== display) {
    return display;
  }
  if (!checkIsRedrawOwner(report, {frame, sandboxOrigin, generation, cellName, onRedrawChart})) {
    return display;
  }
  const {redraw} = report;
  return {...display, ...redraw, marks: redraw.marks, marksError: redraw.marksError, pickMap: redraw.pickMap};
}

function checkIsRedrawOwner(
  report: RedrawReport,
  owner: Pick<RedrawReport, 'frame' | 'sandboxOrigin' | 'generation' | 'cellName' | 'onRedrawChart'>
): boolean {
  return (
    report.frame === owner.frame &&
    report.sandboxOrigin === owner.sandboxOrigin &&
    report.generation === owner.generation &&
    report.cellName === owner.cellName &&
    report.onRedrawChart === owner.onRedrawChart
  );
}

/** A figure waiting for a live run that ended without drawing won't be drawn by it. */
function readShownFailure(
  failure: DrawingFailure | undefined,
  shouldAwaitLive: boolean,
  liveRun: LiveRun
): DrawingFailure | undefined {
  if (failure !== undefined || !shouldAwaitLive || liveRun !== 'ended') {
    return failure;
  }
  return 'draw';
}

function readFailure({
  isUndrawn,
  isUnavailable,
  hasExpired,
  load
}: {
  readonly isUndrawn: boolean;
  readonly isUnavailable: boolean;
  readonly hasExpired: boolean;
  readonly load: LibraryLoad;
}): DrawingFailure | undefined {
  if (isUndrawn || isUnavailable) {
    return 'draw';
  }
  if (load === 'failed') {
    return 'load';
  }
  return hasExpired ? 'timeout' : undefined;
}

function readSavedImage(display: FigureValue | DeferredFigure): DeferredFigure | undefined {
  if (
    display.kind !== 'figure' ||
    display.image === undefined ||
    display.imageURL === undefined ||
    display.native?.eligibility.isEligible === false
  ) {
    return undefined;
  }
  return display;
}

/** Whether a recorded figure shows nothing until its live run draws it: one recorded from live data. */
export function checkShouldAwaitLive(display: FigureValue | DeferredFigure): boolean {
  if (display.kind !== 'figure') {
    return false;
  }
  const native = display.native;
  if (native === undefined || native.eligibility.isEligible) {
    return false;
  }
  return native.eligibility.reason === 'live-data' || native.eligibility.reason === 'unverified-execution';
}

function selectSavedImage(
  display: FigureValue | DeferredFigure,
  offered: DeferredFigure | undefined,
  held: DeferredFigure | undefined,
  inputs: 'matching' | 'changed'
): DeferredFigure | undefined {
  if (inputs === 'changed') {
    return undefined;
  }
  if (display.kind === 'figure' && display.native !== undefined) {
    return offered;
  }
  return offered ?? held;
}

function computeFigureSizing(
  native: RecordedNativeDrawing | undefined,
  sizing: FrameSizing | undefined,
  image: DeferredFigure['image']
): FrameSizing | undefined {
  if (native === undefined) {
    return sizing;
  }
  const hasCertifiedEnvelope =
    native.eligibility.isEligible ||
    native.layout === 'fixed' ||
    (native.eligibility.reason === 'drawing-mismatch' && image !== undefined);
  if (!hasCertifiedEnvelope) {
    if (sizing === undefined) {
      throw new Error('A pending recorded figure needs a reserved height.');
    }
    // The recorder measured this frame across every column width, so the reader's own width has its
    // drawn height. A chart whose legend moves under it at narrow widths is shorter when wide.
    return sizing;
  }
  const {envelope} = native;
  const padding = 2 * envelope.padding;
  return [
    {fromWidth: padding, height: padding, slope: envelope.intrinsicHeight / envelope.intrinsicWidth},
    {fromWidth: padding + envelope.intrinsicWidth, height: padding + envelope.intrinsicHeight, slope: 0}
  ];
}

/** A picture that isn't native, which the page crops to one capture, once its record names their sizes. */
function readCaptureStrip(
  native: RecordedNativeDrawing | undefined,
  widths: readonly number[] | undefined,
  heights: readonly number[] | undefined
): {readonly widths: readonly number[]; readonly heights: readonly number[]} | undefined {
  if (native !== undefined || widths === undefined || heights === undefined) {
    return undefined;
  }
  return {widths, heights};
}

/**
 * A box far from every capture waits for the live drawing with the pending form, as long as one is on its
 * way. Otherwise it shows the nearest capture rather than an empty box.
 */
function computeCaptureFit(isAwaitingLive: boolean, shouldAwaitLive: boolean): CaptureFit {
  return isAwaitingLive && !shouldAwaitLive ? 'matching' : 'nearest';
}
