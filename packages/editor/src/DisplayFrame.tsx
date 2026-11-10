import {
  computeFrameUrl,
  FRAME_SANDBOX,
  listenForDisplayFailure,
  listenForFrameHeight,
  listenForFrameShortcuts,
  showDisplay
} from '@typerionlabs/runtime';
import type {FigureValue, FrameTheme} from '@typerionlabs/runtime';
import {Button} from '@typerionlabs/ui';
import {useEffect, useRef, useState} from 'react';
import type {CSSProperties} from 'react';

import {readFrameTheme, subscribeToFrameTheme} from '#/lib/colorScheme.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/** How the frame's chart library has loaded: first try, after its one fresh frame, or not at all. */
type LibraryLoad = 'loading' | 'retried' | 'failed';

/*
 * Constants.
 */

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
  display
}: {
  cellName: string;
  sandboxOrigin: string;
  display: FigureValue;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  // Each fresh frame is a new document, the one way to load a library its last document failed to.
  const [generation, setGeneration] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [height, setHeight] = useState<number | undefined>(undefined);
  const [theme, setTheme] = useState<FrameTheme | undefined>(undefined);
  const [load, setLoad] = useState<LibraryLoad>('loading');
  // The figure the chart's library threw drawing. A run's next figure draws in a fresh frame.
  const [undrawn, setUndrawn] = useState<FigureValue | undefined>(undefined);
  const reloadFrame = (): void => {
    setIsLoaded(false);
    setGeneration(current => current + 1);
  };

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
    if (frame === null) {
      return undefined;
    }
    const timer: {id: number | undefined} = {id: undefined};
    const stopListening = listenForDisplayFailure(frame, sandboxOrigin, failure => {
      if (failure === 'draw') {
        setUndrawn(display);
        reloadFrame();
        return;
      }
      if (load === 'retried') {
        setLoad('failed');
        return;
      }
      timer.id = window.setTimeout(() => {
        setLoad('retried');
        reloadFrame();
      }, RELOAD_DELAY_MS);
    });
    return () => {
      stopListening();
      window.clearTimeout(timer.id);
    };
  }, [sandboxOrigin, generation, display, load]);

  useEffect(() => {
    const frame = frameRef.current;
    if (isLoaded && frame !== null) {
      showDisplay(frame, sandboxOrigin, display, theme ?? readFrameTheme());
    }
  }, [isLoaded, sandboxOrigin, display, theme]);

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
          <Button
            size="sm"
            onPress={() => {
              setLoad('retried');
              reloadFrame();
            }}
          >
            Retry
          </Button>
        </p>
      </div>
    );
  }
  const frameStyle = {'--frame-height': height === undefined ? '0' : `${height}px`} as CSSProperties;
  return (
    <figure className={figure}>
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
const figure = css({display: 'flex', flexDirection: 'column', marginInline: '-output'});

const frameBox = css({display: 'block', height: 'var(--frame-height)', borderWidth: 'none'});

const placeholder = css({paddingInline: 'output', fontSize: 'note', color: 'text.muted'});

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
