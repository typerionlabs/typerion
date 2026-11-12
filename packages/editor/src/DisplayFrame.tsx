import {
  computeFrameUrl,
  FRAME_SANDBOX,
  listenForChartPick,
  listenForDisplayFailure,
  listenForFrameHeight,
  listenForFrameShortcuts,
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
import {Button} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {CSSProperties, RefObject} from 'react';

import {readFrameTheme, subscribeToFrameTheme} from '#/lib/colorScheme.ts';
import {useReservedHeight} from '#/useReservedHeight.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** How the frame's chart library has loaded: first try, after its one fresh frame, or not at all. */
type LibraryLoad = 'loading' | 'retried' | 'failed';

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
  picking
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
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  // Each fresh frame is a new document, the one way to load a library its last document failed to.
  const [generation, setGeneration] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [height, setHeight] = useState<number | undefined>(undefined);
  // A chart's height follows its width alone, so the editor and a reader share one remembered height.
  const figureRef = useReservedHeight({kind: 'display', mode: 'read', cellName}, RESERVED_HEIGHT, height);
  const [theme, setTheme] = useState<FrameTheme | undefined>(undefined);
  const reloadFrame = (): void => {
    setIsLoaded(false);
    setGeneration(current => current + 1);
  };
  const {load, undrawn, retry} = useDisplayFailure({
    frameRef,
    sandboxOrigin,
    generation,
    display,
    reloadFrame
  });

  useEffect(() => subscribeToFrameTheme(setTheme), []);

  // Each fresh frame loads the display page anew, and reports its own height.
  useEffect(() => {
    const frame = frameRef.current;
    // A figure that couldn't draw says so in the frame's place.
    if (frame === null) {
      return undefined;
    }
    frame.src = computeFrameUrl('display', sandboxOrigin, {
      appOrigin: window.location.origin,
      theme: readFrameTheme()
    });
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
  }, [sandboxOrigin, generation]);

  useEffect(() => {
    const frame = frameRef.current;
    if (isLoaded && frame !== null) {
      if (display.kind === 'vega-lite' && (display.data !== undefined || display.dataError !== undefined)) {
        const {data: _data, dataError: _dataError, ...figure} = display;
        showDisplay(frame, sandboxOrigin, figure, theme ?? readFrameTheme());
      } else {
        showDisplay(frame, sandboxOrigin, display, theme ?? readFrameTheme());
      }
    }
  }, [isLoaded, sandboxOrigin, display, theme]);
  useChartPicks({frameRef, sandboxOrigin, generation, isLoaded, picking});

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
  const frameStyle = {'--frame-height': height === undefined ? undefined : `${height}px`} as CSSProperties;
  return (
    <figure ref={figureRef} className={figure}>
      <iframe
        key={generation}
        ref={frameRef}
        className={frameBox}
        style={frameStyle}
        sandbox={FRAME_SANDBOX}
        title={`Figure of cell ${cellName}`}
        onLoad={() => setIsLoaded(true)}
      />
      {height === undefined && (
        <p className={placeholder} role="status">
          Loading the figure…
        </p>
      )}
    </figure>
  );
}

/*
 * Styles.
 */

/** The figure runs edge to edge in the output column, its frame stretched to the figure's width. */
const figure = css({display: 'grid', marginInline: '-output'});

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

/** @sideEffect Subscribes to frame picks and posts the current retained pick. */
function useChartPicks({
  frameRef,
  sandboxOrigin,
  generation,
  isLoaded,
  picking
}: {
  readonly frameRef: RefObject<HTMLIFrameElement | null>;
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
    const frame = frameRef.current;
    if (isLoaded && frame !== null && picking !== undefined) {
      showChartPick(frame, sandboxOrigin, picking.control.bindingId, picking.control.value);
    }
  }, [frameRef, isLoaded, sandboxOrigin, generation, picking]);
  useEffect(() => {
    const frame = frameRef.current;
    if (!isLoaded || frame === null || bindingId === undefined) {
      return undefined;
    }
    return subscribeToPicks(frame);
  }, [frameRef, isLoaded, sandboxOrigin, generation, bindingId]);
}

/** @sideEffect Owns the failed library's fresh-frame retry and listens for drawing failures. */
function useDisplayFailure({
  frameRef,
  sandboxOrigin,
  generation,
  display,
  reloadFrame
}: {
  readonly frameRef: RefObject<HTMLIFrameElement | null>;
  readonly sandboxOrigin: string;
  readonly generation: number;
  readonly display: FigureValue;
  readonly reloadFrame: () => void;
}) {
  const [load, setLoad] = useState<LibraryLoad>('loading');
  const [undrawn, setUndrawn] = useState<FigureValue | undefined>(undefined);
  const reloadCurrentFrame = useEffectEvent(reloadFrame);
  useEffect(() => {
    const frame = frameRef.current;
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
  }, [frameRef, sandboxOrigin, generation, display, load]);
  return {
    load,
    undrawn,
    retry: () => {
      setLoad('retried');
      reloadFrame();
    }
  };
}
