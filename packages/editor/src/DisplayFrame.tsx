import {
  computeFrameUrl,
  FRAME_SANDBOX,
  listenForChartPick,
  listenForChartZoom,
  listenForDisplayFailure,
  listenForFrameHeight,
  listenForFrameShortcuts,
  resetChartZoom,
  showChartPick,
  showDisplay
} from '@typerionlabs/runtime';
import type {
  ChartPickPart,
  ControlDescriptor,
  ControlValue,
  FigureValue,
  FrameTheme
} from '@typerionlabs/runtime';
import {Button, useIsHydrated} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {CSSProperties, ReactEventHandler, ReactNode} from 'react';

import {readFrameTheme, subscribeToFrameTheme} from '#/lib/colorScheme.ts';
import {HELD_OUTPUT, heldOutputStyles} from '#/lib/controlAnchors.ts';
import {useReservedHeight} from '#/useReservedHeight.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** How the frame's chart library has loaded: first try, after its one fresh frame, or not at all. */
type LibraryLoad = 'loading' | 'retried' | 'failed';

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
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly isZoomed: boolean;
};

/*
 * Constants.
 */

/** The height a figure's box holds before its frame reports, a minimum the frame grows past. */
const RESERVED_HEIGHT = '--reserved-frame-height';

/** How long a frame whose chart library failed to load waits before its one fresh try, as a CDN recovers. */
const RELOAD_DELAY_MS = 1500;

/*
 * Components.
 */

/**
 * The frame a cell's figure draws in, on the notebook's sandbox origin, so markup and specs from notebook
 * code never enter the page. The figure is posted in once the frame loads, and again as it or the page's
 * theme changes, and the frame follows the height it reports. A chart library that fails to load gets one
 * fresh frame, then the reader's Retry. A figure its library throws drawing says so, since drawing it
 * again would throw again.
 */
export function DisplayFrame({
  cellName,
  sandboxOrigin,
  display,
  picking,
  renderFoot
}: {
  cellName: string;
  sandboxOrigin: string;
  display: FigureValue;
  picking:
    | {
        readonly control: Extract<ControlDescriptor, {readonly kind: 'chartPick'}>;
        readonly onChange: (value: ControlValue) => void;
      }
    | undefined;
  renderFoot: (zoom: ChartZoom) => ReactNode;
}) {
  const frameDocument = useFrameDocument(sandboxOrigin);
  const {frame, generation, isLoaded, reloadFrame} = frameDocument;
  const [height, setHeight] = useState<number | undefined>(undefined);
  // A chart's height follows its width alone, so the editor and a reader share one remembered height.
  const figureRef = useReservedHeight({kind: 'display', mode: 'read', cellName}, RESERVED_HEIGHT, height);
  const [theme, setTheme] = useState<FrameTheme | undefined>(undefined);
  const zoom = useChartZoom({frame, sandboxOrigin, generation});
  const {load, undrawn, retry} = useDisplayFailure({
    frame,
    sandboxOrigin,
    generation,
    display,
    reloadFrame
  });

  useEffect(() => subscribeToFrameTheme(setTheme), []);

  useEffect(() => {
    if (frame === null) {
      return undefined;
    }
    const stopHeight = listenForFrameHeight(frame, sandboxOrigin, (reported, {isPending}) => {
      // A box with a height keeps it while the frame draws, such as while a chart library loads, so it
      // doesn't shrink to the empty frame and grow back.
      setHeight(current => (isPending && current !== undefined ? current : reported));
    });
    const stopShortcuts = listenForFrameShortcuts(frame, sandboxOrigin);
    return () => {
      stopHeight();
      stopShortcuts();
    };
  }, [frame, sandboxOrigin, generation]);

  useEffect(() => {
    if (isLoaded && frame !== null) {
      // A chart's data is the page's to show under it, so the frame gets the drawing alone.
      const {data: _data, dataError: _dataError, ...figure} = display;
      showDisplay(frame, sandboxOrigin, figure, theme ?? readFrameTheme());
    }
  }, [frame, isLoaded, sandboxOrigin, display, theme]);
  useChartPicks({frame, sandboxOrigin, generation, isLoaded, picking});

  if (undrawn === display) {
    return (
      <div className={problem} role="alert">
        <p>The chart couldn’t be drawn.</p>
      </div>
    );
  }
  if (load === 'failed') {
    return (
      <div className={problem} role="alert">
        <p>The chart’s library couldn’t load.</p>
        <p>
          <Button size="sm" onPress={retry}>
            Retry
          </Button>
        </p>
      </div>
    );
  }
  return (
    <>
      <figure ref={figureRef} className={figure} {...HELD_OUTPUT}>
        <FrameContent
          cellName={cellName}
          frameDocument={frameDocument}
          frameKey={`${sandboxOrigin}:${generation}`}
          height={height}
        />
      </figure>
      {renderFoot(zoom)}
    </>
  );
}

function FrameContent({
  cellName,
  frameDocument,
  frameKey,
  height
}: {
  cellName: string;
  frameDocument: ReturnType<typeof useFrameDocument>;
  frameKey: string;
  height: number | undefined;
}) {
  const {frameUrl, mountFrame, acknowledgeLoad} = frameDocument;
  const frameStyle = {'--frame-height': height === undefined ? undefined : `${height}px`} as CSSProperties;
  return (
    <>
      {frameUrl !== undefined && (
        <iframe
          key={frameKey}
          ref={mountFrame}
          src={frameUrl}
          className={frameBox}
          style={frameStyle}
          sandbox={FRAME_SANDBOX}
          title={`Figure of cell ${cellName}`}
          onLoad={acknowledgeLoad}
        />
      )}
      {height === undefined && (
        <p className={placeholder} role="status">
          Loading the figure…
        </p>
      )}
    </>
  );
}

/*
 * Styles.
 */

/** The figure runs edge to edge in the output column, its frame stretched to the figure's width. */
const figure = css({...heldOutputStyles, display: 'grid', marginInline: '-output'});

const frameBox = css({
  display: 'block',
  gridArea: '1 / 1',
  justifySelf: 'stretch',
  height: 'var(--frame-height, var(--reserved-frame-height, 0px))',
  borderWidth: 'none'
});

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
 * Helpers.
 */

/**
 * A repeated figure result keeps its drawing and zoom in the same frame document.
 * @sideEffect Observes that document's zoom and returns focus before reset.
 */
function useChartZoom({
  frame,
  sandboxOrigin,
  generation
}: {
  readonly frame: HTMLIFrameElement | null;
  readonly sandboxOrigin: string;
  readonly generation: number;
}): ChartZoom {
  const [zoomed, setZoomed] = useState<ZoomReport | undefined>();
  useEffect(() => {
    if (frame === null) {
      return undefined;
    }
    return listenForChartZoom(frame, sandboxOrigin, isZoomed => {
      setZoomed({frame, sandboxOrigin, generation, isZoomed});
    });
  }, [frame, sandboxOrigin, generation]);
  const isZoomed =
    zoomed?.frame === frame &&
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
  picking
}: {
  readonly frame: HTMLIFrameElement | null;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly isLoaded: boolean;
  readonly picking: Parameters<typeof DisplayFrame>[0]['picking'];
}): void {
  const bindingId = picking?.control.bindingId;
  const sendPick = useEffectEvent((pick: readonly ChartPickPart[], sourceBinding: string) => {
    if (picking?.control.bindingId === sourceBinding) {
      picking.onChange({bindingId: sourceBinding, pick});
    }
  });
  const readCurrentControl = useEffectEvent((binding: string) =>
    picking?.control.bindingId === binding ? picking.control : undefined
  );
  const subscribeToPicks = useEffectEvent((frame: HTMLIFrameElement) => {
    if (picking === undefined) {
      return undefined;
    }
    const control = picking.control;
    return listenForChartPick(
      frame,
      sandboxOrigin,
      () => readCurrentControl(control.bindingId),
      pick => sendPick(pick, control.bindingId)
    );
  });
  useEffect(() => {
    if (isLoaded && frame !== null && picking !== undefined) {
      showChartPick(frame, sandboxOrigin, picking.control.bindingId, picking.control.value);
    }
  }, [frame, isLoaded, sandboxOrigin, generation, picking]);
  useEffect(() => {
    if (!isLoaded || frame === null || bindingId === undefined) {
      return undefined;
    }
    return subscribeToPicks(frame);
  }, [frame, isLoaded, sandboxOrigin, generation, bindingId]);
}

/** @sideEffect Owns the failed library's fresh-frame retry and listens for drawing failures. */
function useDisplayFailure({
  frame,
  sandboxOrigin,
  generation,
  display,
  reloadFrame
}: {
  readonly frame: HTMLIFrameElement | null;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly display: FigureValue;
  readonly reloadFrame: () => void;
}) {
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
    undrawn,
    retry: () => {
      setLoad('retried');
      reloadFrame();
    }
  };
}
