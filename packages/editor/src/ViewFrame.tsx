import {
  addressViewFrame,
  computeFrameUrl,
  computeViewFrameName,
  FRAME_SANDBOX,
  listenForFrameHeight,
  listenForFrameShortcuts
} from '@typerionlabs/runtime';
import {INK_COLORS, MORE_CONTRAST_INK_COLORS} from '@typerionlabs/runtime/theme';
import {useMediaQuery} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {ComponentProps, CSSProperties} from 'react';

import {useIsDrawingDestination} from '#/drawingDestination.tsx';
import {RunHint} from '#/EditorKeyboardHint.tsx';
import {readFrameTheme} from '#/lib/colorScheme.ts';
import {HELD_OUTPUT, heldOutputStyles} from '#/lib/controlAnchors.ts';
import {DrawingPending, PendingBetweenCaptures, RecordedHeight} from '#/RecordedHeight.tsx';
import type {FrameSizing} from '#/RecordedHeight.tsx';
import type {CellRun, PageText} from '#/runStates.ts';
import {SavedCaptures} from '#/SavedCaptures.tsx';
import type {NotebookMode} from '#/types/chrome.ts';
import {useReservedHeight} from '#/useReservedHeight.ts';
import {ViewReadout} from '#/ViewReadout.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Surface = {
  readonly key: number;
  readonly cellName: string;
  readonly height: number | undefined;
  readonly accessibleName?: string | undefined;
  readonly pageText: PageText;
};
type SurfacePhase = 'live' | 'waiting' | 'previous';
type ViewPlaceholder = ComponentProps<typeof ViewFrame>['placeholder'];
type Surfaces = {
  readonly viewIdentity: number;
  readonly live: Surface;
  readonly previous: Surface | undefined;
  readonly completedRevision: number;
  readonly hasOutput: boolean;
};

/*
 * Constants.
 */

const MORE_CONTRAST = '(prefers-contrast: more)';

/** The height a view's box holds before its frame reports, a minimum the frame grows past. */
const RESERVED_HEIGHT = '--reserved-view-height';

/*
 * Components.
 */

/**
 * A view's sandbox frames and the page text under them: its legend, readout and caption. A rename that
 * keeps the cell's run readdresses its frame. One that retires the run stages a distinct writable frame
 * while the previous document stays readable until a successful output commit.
 * The previous document owns no active run. It is not an immutable snapshot, so raw authored references
 * can still change that retired document.
 */
export function ViewFrame({
  cellName,
  sandboxOrigin,
  pageText,
  completedRevision,
  mode,
  placeholder,
  sizing,
  image,
  viewIdentity
}: {
  cellName: string;
  /** The runtime incarnation that draws the view, which a retiring rename changes. */
  viewIdentity: number;
  sandboxOrigin: string;
  pageText: PageText;
  mode: NotebookMode;
  /**
   * What the view says before it draws: the editor's hint to run it, a reader's loading status, or
   * nothing when a notice beside it already says why it won't draw.
   */
  placeholder: 'run-hint' | 'loading' | 'none';
  completedRevision: number;
  /** The frame's recorded height against its width, which its box holds until the frame reports. */
  sizing?: FrameSizing | undefined;
  image?: CellRun['viewImage'];
}) {
  const [surfaces, setSurfaces] = useViewSurfaces(cellName, viewIdentity, completedRevision, pageText);
  const savedImage = selectSavedViewImage(surfaces, completedRevision, image);
  const live = selectShownLiveSurface(surfaces.live, savedImage);
  const figureRef = useReservedHeight({kind: 'view', mode, cellName}, RESERVED_HEIGHT, live.height, sizing);
  const reportHeight = (key: number, height: number, accessibleName: string | undefined): void => {
    setSurfaces(current => retainViewReport(current, {key, height, accessibleName}));
  };
  const previousHeight = surfaces.previous?.height;
  const {legend, readout, caption} = surfaces.previous?.pageText ?? pageText;
  const stackStyle = {
    '--previous-view-height': previousHeight === undefined ? undefined : `${previousHeight}px`
  } as CSSProperties;
  const figureName = `${surfaces.live.accessibleName ?? 'View'}. Cell ${cellName}.`;
  return (
    <figure
      ref={figureRef}
      className={figure}
      aria-label={figureName}
      data-view-cell={cellName}
      data-view-ready={live.height !== undefined}
    >
      <div className={picture} data-output-card="" {...HELD_OUTPUT}>
        <div className={surfaceStack} style={stackStyle}>
          <RecordedHeight sizingKey={`${cellName}:view`} sizing={sizing} reportedHeight={live.height} />
          {savedImage !== undefined && <SavedView cellName={cellName} image={savedImage} />}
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
            key={live.key}
            surface={live}
            phase={surfaces.previous === undefined ? 'live' : 'waiting'}
            cellName={cellName}
            sandboxOrigin={sandboxOrigin}
            placeholder={savedImage === undefined ? placeholder : 'none'}
            onHeight={reportHeight}
          />
        </div>
        <ViewLegend cellName={cellName} entries={legend} />
      </div>
      {readout !== undefined && <ViewReadout cellName={cellName} text={readout} />}
      {/* Held from the start, so a late caption never moves the page. */}
      <figcaption className={captionText}>{caption}</figcaption>
    </figure>
  );
}

/**
 * A view's saved picture. One whose page crops its captures shows the nearest in every box, since a view
 * may wait for a reader's action before it draws live.
 */
function SavedView({cellName, image}: {cellName: string; image: NonNullable<CellRun['viewImage']>}) {
  const {widths, heights} = image;
  if (widths !== undefined && heights !== undefined) {
    return (
      <SavedCaptures
        stripKey={`${cellName}:view`}
        widths={widths}
        heights={heights}
        fit="nearest"
        image={{src: image.url, alt: image.description}}
      />
    );
  }
  return (
    <>
      <PendingBetweenCaptures widths={widths} />
      <img className={savedView} src={image.url} alt={image.description} />
    </>
  );
}

function ViewLegend({cellName, entries}: {cellName: string; entries: PageText['legend']}) {
  const hasMoreContrast = useMediaQuery(MORE_CONTRAST);
  const inks = hasMoreContrast ? MORE_CONTRAST_INK_COLORS : INK_COLORS;
  if (entries.length === 0) {
    return undefined;
  }
  return (
    <ul className={legendList} aria-label={`Legend of cell ${cellName}`}>
      {entries.map(entry => (
        <li
          key={`${entry.ink}:${entry.label}`}
          className={legendEntry}
          style={{'--ink': `light-dark(${inks[entry.ink].light}, ${inks[entry.ink].dark})`} as CSSProperties}
        >
          {entry.label}
        </li>
      ))}
    </ul>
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
  onHeight: (key: number, height: number, accessibleName: string | undefined) => void;
}) {
  const {frameRef, isRetired} = useViewSurfaceFrame(surface, phase, sandboxOrigin, onHeight);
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
        name={isRetired ? '' : computeViewFrameName(surface.cellName)}
        sandbox={FRAME_SANDBOX}
        title={isRetired ? `Previous view of cell ${cellName}` : `View of cell ${cellName}`}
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
    return (
      <p className={notDrawn}>
        <RunHint />
      </p>
    );
  }
  return <DrawingPending />;
}

/*
 * Styles.
 */

/**
 * The view runs edge to edge in the output column, its frame stretched to the figure's width, with its
 * page text spaced under it as one figure.
 */
const figure = css({display: 'flex', flexDirection: 'column', gap: 'output.gap', marginInline: '-output'});

const picture = css({...heldOutputStyles, display: 'flex', flexDirection: 'column', gap: 'output.gap'});

const surfaceStack = css({
  position: 'relative',
  display: 'grid',
  height: 'var(--previous-view-height, auto)'
});

const savedView = css({
  position: 'absolute',
  inset: 'none',
  width: 'fill',
  height: 'fill',
  objectFit: 'contain',
  zIndex: 'lifted'
});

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
 * Hooks.
 */

/** The view's live and previous frames, kept in step with the cell's name, incarnation and output. */
function useViewSurfaces(
  cellName: string,
  viewIdentity: number,
  completedRevision: number,
  pageText: PageText
) {
  const [surfaces, setSurfaces] = useState<Surfaces>(() => ({
    viewIdentity,
    live: {key: 0, cellName, height: undefined, pageText},
    previous: undefined,
    completedRevision,
    hasOutput: false
  }));
  const current = computeSurfaces(surfaces, cellName, viewIdentity, completedRevision, pageText);
  if (current !== surfaces) {
    setSurfaces(current);
  }
  return [surfaces, setSurfaces] as const;
}

/** @sideEffect Boots the view frame and binds its address, height and app shortcuts. */
function useViewSurfaceFrame(
  surface: Surface,
  phase: SurfacePhase,
  sandboxOrigin: string,
  onHeight: (key: number, height: number, accessibleName: string | undefined) => void
) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const hasLoaded = useRef(false);
  const isDestination = useIsDrawingDestination();
  const reportHeight = useEffectEvent((key: number, height: number, name: string | undefined) => {
    if (isDestination) {
      onHeight(key, height, name);
    }
  });
  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) {
      throw new Error('A view rendered without its frame.');
    }
    const theme = readFrameTheme();
    hasLoaded.current = false;
    frame.src = computeFrameUrl('view', sandboxOrigin, {appOrigin: window.location.origin, theme});
    return listenForFrameHeight(frame, sandboxOrigin, (reported, {accessibleName}) =>
      reportHeight(surface.key, reported, accessibleName)
    );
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
  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) {
      throw new Error('A view rendered without its frame.');
    }
    const address = (): void => {
      hasLoaded.current = true;
      addressViewFrame(
        frame,
        sandboxOrigin,
        isDestination && phase !== 'previous' ? surface.cellName : undefined
      );
    };
    frame.addEventListener('load', address);
    if (hasLoaded.current) {
      address();
    }
    return () => frame.removeEventListener('load', address);
  }, [isDestination, phase, sandboxOrigin, surface.cellName]);
  return {frameRef, isRetired: phase === 'previous' || !isDestination};
}

/*
 * Helpers.
 */

/** A live document replaces its saved image only after it commits and reports its height. */
function selectSavedViewImage(
  surfaces: Surfaces,
  completedRevision: number,
  image: CellRun['viewImage']
): CellRun['viewImage'] {
  if (surfaces.previous !== undefined) {
    return undefined;
  }
  if (completedRevision > 0 && surfaces.live.height !== undefined) {
    return undefined;
  }
  return image;
}

/**
 * A view document reports its size before its cell's code draws, such as while its imports load, so a
 * saved image's box holds until the live view replaces it.
 */
function selectShownLiveSurface(live: Surface, savedImage: CellRun['viewImage']): Surface {
  return savedImage === undefined ? live : {...live, height: undefined};
}

function retainViewReport(
  surfaces: Surfaces,
  report: Pick<Surface, 'key' | 'height' | 'accessibleName'>
): Surfaces {
  const current = surfaces.live;
  if (
    current.key !== report.key ||
    (current.height === report.height && current.accessibleName === report.accessibleName)
  ) {
    return surfaces;
  }
  return {...surfaces, live: {...current, ...report}};
}

/**
 * A cell whose run a rename retired gets a distinct window. Its previous document stays until a
 * successful output commit. A cell whose run the rename kept keeps its window under the new name.
 */
function computeSurfaces(
  surfaces: Surfaces,
  cellName: string,
  viewIdentity: number,
  completedRevision: number,
  pageText: PageText
): Surfaces {
  if (viewIdentity !== surfaces.viewIdentity) {
    return {
      viewIdentity,
      live: {key: surfaces.live.key + 1, cellName, height: undefined, pageText},
      previous: surfaces.hasOutput ? {...surfaces.live, pageText} : surfaces.previous,
      completedRevision,
      hasOutput: false
    };
  }
  if (cellName !== surfaces.live.cellName) {
    return {...surfaces, live: {...surfaces.live, cellName}};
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
