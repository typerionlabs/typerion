import {
  computeFrameUrl,
  computeViewFrameName,
  FRAME_SANDBOX,
  listenForFrameHeight,
  listenForFrameShortcuts
} from '@typerionlabs/runtime';
import {INK_COLORS, MORE_CONTRAST_INK_COLORS} from '@typerionlabs/runtime/theme';
import {PendingLabel, useMediaQuery} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {ComponentProps, CSSProperties, ReactNode} from 'react';

import {readFrameTheme} from '#/lib/colorScheme.ts';
import {readFrameHeight, rememberFrameHeight} from '#/lib/frameHeights.ts';
import type {FrameHeightPlace} from '#/lib/frameHeights.ts';
import type {PageText} from '#/runStates.ts';
import {ViewReadout} from '#/ViewReadout.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Surface = {
  readonly key: number;
  readonly cellName: string;
  readonly height: number | undefined;
  readonly pageText: PageText;
};
type SurfacePhase = 'live' | 'waiting' | 'previous';
type ViewPlaceholder = ComponentProps<typeof ViewFrame>['placeholder'];
type Surfaces = {
  readonly live: Surface;
  readonly previous: Surface | undefined;
  readonly completedRevision: number;
  readonly hasOutput: boolean;
};

/*
 * Constants.
 */

/** How a view says it hasn't drawn yet, in a box with no height of its own. */
const NOT_DRAWN = 'Run this cell to draw its view.';

/** A reader can't run a cell, so their view only says it is on its way. */
const LOADING = 'Loading the view…';

const MORE_CONTRAST = '(prefers-contrast: more)';

/** The height a view's box holds before its frame reports, a minimum the frame grows past. */
const RESERVED_HEIGHT = '--reserved-view-height';

/*
 * Components.
 */

/**
 * A view's sandbox frames and the page text under them: its legend, readout and caption. Rename stages a
 * distinct writable frame while the previous document stays readable until a successful output commit.
 * The previous document owns no active run. It is not an immutable snapshot, so raw authored references
 * can still change that retired document.
 */
export function ViewFrame({
  cellName,
  sandboxOrigin,
  pageText,
  controls,
  completedRevision,
  placeholder
}: {
  cellName: string;
  sandboxOrigin: string;
  pageText: PageText;
  /**
   * What the view says before it draws: the editor's hint to run it, a reader's loading status, or
   * nothing when a notice beside it already says why it won't draw.
   */
  placeholder: 'run-hint' | 'loading' | 'none';
  /** The cell's controls, under its readout and above its caption, as a figure's controls sit. */
  controls: ReactNode;
  completedRevision: number;
}) {
  const [surfaces, setSurfaces] = useState<Surfaces>(() => ({
    live: {key: 0, cellName, height: undefined, pageText},
    previous: undefined,
    completedRevision,
    hasOutput: false
  }));
  const current = computeSurfaces(surfaces, cellName, completedRevision, pageText);
  if (current !== surfaces) {
    setSurfaces(current);
  }
  const hasMoreContrast = useMediaQuery(MORE_CONTRAST);
  const inks = hasMoreContrast ? MORE_CONTRAST_INK_COLORS : INK_COLORS;
  const figureRef = useRef<HTMLElement>(null);
  const readPlace = (): FrameHeightPlace | undefined => {
    const columnWidth = figureRef.current?.clientWidth;
    if (columnWidth === undefined || columnWidth === 0) {
      return undefined;
    }
    const mode = placeholder === 'run-hint' ? 'edit' : 'read';
    return {kind: 'view', mode, page: window.location.pathname, cellName, columnWidth};
  };
  // A frame that hasn't reported holds the height it last drew at here, set on the figure as a style,
  // since it is layout alone.
  const reserveRemembered = useEffectEvent(() => {
    const place = readPlace();
    const height = place === undefined ? undefined : readFrameHeight(place);
    if (height !== undefined) {
      figureRef.current?.style.setProperty(RESERVED_HEIGHT, `${height}px`);
    }
  });
  useEffect(() => {
    reserveRemembered();
  }, [cellName]);
  const reportHeight = (key: number, height: number): void => {
    const place = readPlace();
    if (place !== undefined) {
      rememberFrameHeight(place, height);
    }
    setSurfaces(current =>
      current.live.key === key && current.live.height !== height
        ? {...current, live: {...current.live, height}}
        : current
    );
  };
  const previousHeight = surfaces.previous?.height;
  const {legend, readout, caption} = surfaces.previous?.pageText ?? pageText;
  const stackStyle = {
    '--previous-view-height': previousHeight === undefined ? undefined : `${previousHeight}px`
  } as CSSProperties;
  return (
    <figure ref={figureRef} className={figure}>
      <div className={surfaceStack} style={stackStyle}>
        {surfaces.previous !== undefined && (
          <ViewSurface
            key={surfaces.previous.key}
            surface={surfaces.previous}
            phase="previous"
            cellName={cellName}
            sandboxOrigin={sandboxOrigin}
            placeholder={placeholder}
            onHeight={reportHeight}
          />
        )}
        <ViewSurface
          key={surfaces.live.key}
          surface={surfaces.live}
          phase={surfaces.previous === undefined ? 'live' : 'waiting'}
          cellName={cellName}
          sandboxOrigin={sandboxOrigin}
          placeholder={placeholder}
          onHeight={reportHeight}
        />
      </div>
      {legend.length > 0 && (
        <ul className={legendList} aria-label={`Legend of cell ${cellName}`}>
          {legend.map(entry => (
            <li
              key={`${entry.ink}:${entry.label}`}
              className={legendEntry}
              style={
                {
                  '--ink': `light-dark(${inks[entry.ink].light}, ${inks[entry.ink].dark})`
                } as CSSProperties
              }
            >
              {entry.label}
            </li>
          ))}
        </ul>
      )}
      {readout !== undefined && <ViewReadout cellName={cellName} text={readout} />}
      {controls}
      {/* Held from the start, so a late caption never moves the page. */}
      <figcaption className={captionText}>{caption}</figcaption>
    </figure>
  );
}

function ViewSurface({
  surface,
  phase,
  cellName,
  sandboxOrigin,
  placeholder,
  onHeight
}: {
  surface: Surface;
  phase: SurfacePhase;
  cellName: string;
  sandboxOrigin: string;
  placeholder: ViewPlaceholder;
  onHeight: (key: number, height: number) => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const reportHeight = useEffectEvent(onHeight);
  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) {
      throw new Error('A view rendered without its frame.');
    }
    const theme = readFrameTheme();
    frame.src = computeFrameUrl('view', sandboxOrigin, {appOrigin: window.location.origin, theme});
    return listenForFrameHeight(frame, sandboxOrigin, reported => reportHeight(surface.key, reported));
  }, [sandboxOrigin, surface.key]);
  useEffect(() => {
    if (phase !== 'live') {
      return undefined;
    }
    const frame = frameRef.current;
    if (frame === null) {
      throw new Error('A view rendered without its frame.');
    }
    return listenForFrameShortcuts(frame, sandboxOrigin);
  }, [phase, sandboxOrigin]);
  const {height} = surface;
  const frameStyle = {'--view-height': height === undefined ? undefined : `${height}px`} as CSSProperties;
  const isPrevious = phase === 'previous';
  return (
    <>
      <iframe
        ref={frameRef}
        className={viewFrame}
        data-phase={phase}
        style={frameStyle}
        name={isPrevious ? '' : computeViewFrameName(surface.cellName)}
        sandbox={FRAME_SANDBOX}
        title={isPrevious ? `Previous view of cell ${cellName}` : `View of cell ${cellName}`}
        aria-disabled={isPrevious || undefined}
        aria-hidden={phase === 'waiting' || undefined}
        tabIndex={phase === 'live' ? undefined : -1}
      />
      {phase === 'live' && height === undefined && <NotDrawn placeholder={placeholder} />}
    </>
  );
}

function NotDrawn({placeholder}: {placeholder: ViewPlaceholder}) {
  if (placeholder === 'none') {
    return undefined;
  }
  if (placeholder === 'run-hint') {
    return <p className={notDrawn}>{NOT_DRAWN}</p>;
  }
  // A status, so a screen reader that reaches the box hears what is coming rather than nothing.
  return (
    <p className={notDrawn} role="status">
      <PendingLabel isPending placement="leading">
        {LOADING}
      </PendingLabel>
    </p>
  );
}

/*
 * Styles.
 */

/**
 * The view runs edge to edge in the output column, its frame stretched to the figure's width, with its
 * page text spaced under it as one figure.
 */
const figure = css({display: 'flex', flexDirection: 'column', gap: 'output.gap', marginInline: '-output'});

const surfaceStack = css({display: 'grid', height: 'var(--previous-view-height, auto)'});

const viewFrame = css({
  display: 'block',
  gridArea: '1 / 1',
  justifySelf: 'stretch',
  minWidth: 'none',
  height: 'var(--view-height, var(--reserved-view-height, 0px))',
  borderWidth: 'none',
  '&[data-phase="waiting"]': {visibility: 'hidden', pointerEvents: 'none'},
  '&[data-phase="previous"]': {pointerEvents: 'none'}
});

/** Over the frame's box, so a box held at a remembered height doesn't add the line below it. */
const notDrawn = css({
  gridArea: '1 / 1',
  alignSelf: 'start',
  paddingInline: 'output',
  fontSize: 'note',
  color: 'text.muted'
});

const legendList = css({
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'center',
  columnGap: 'legend.column',
  rowGap: 'legend.row',
  paddingInline: 'output',
  fontSize: 'legend',
  lineHeight: 'legend'
});

/**
 * Centred while it fits on one line, and set from the left once it wraps, as a figure's caption is. No
 * wider than the prose, so a wrapped line lines up with it.
 */
const captionText = css({
  width: 'contentFit',
  maxWidth: 'min({sizes.fill}, {sizes.readableColumn})',
  marginInline: 'auto',
  paddingInline: 'output',
  minHeight: 'readout.line',
  fontSize: 'note',
  lineHeight: 'body',
  color: 'text.muted',
  fontVariantNumeric: 'tabular-nums'
});

const legendEntry = css({
  color: 'var(--ink)',
  _before: {
    content: "''",
    display: 'inline-block',
    width: 'legendSwatch',
    height: 'swatch.stroke',
    marginRight: 'legend.swatch',
    verticalAlign: 'middle',
    background: 'currentColor',
    borderRadius: 'badge'
  }
});

/*
 * Helpers.
 */

/** A renamed cell gets a distinct window. Its previous document stays until a successful output commit. */
function computeSurfaces(
  surfaces: Surfaces,
  cellName: string,
  completedRevision: number,
  pageText: PageText
): Surfaces {
  if (cellName !== surfaces.live.cellName) {
    return {
      live: {key: surfaces.live.key + 1, cellName, height: undefined, pageText},
      previous: surfaces.hasOutput ? {...surfaces.live, pageText} : surfaces.previous,
      completedRevision,
      hasOutput: false
    };
  }
  if (completedRevision <= surfaces.completedRevision) {
    return surfaces;
  }
  return {
    ...surfaces,
    live: {...surfaces.live, pageText},
    previous: undefined,
    completedRevision,
    hasOutput: true
  };
}
