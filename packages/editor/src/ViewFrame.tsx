import {
  computeFrameUrl,
  computeViewFrameName,
  FRAME_SANDBOX,
  listenForFrameHeight,
  listenForFrameShortcuts
} from '@typerionlabs/runtime';
import type {LegendEntry} from '@typerionlabs/runtime';
import {INK_COLORS, MORE_CONTRAST_INK_COLORS} from '@typerionlabs/runtime/theme';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {CSSProperties} from 'react';

import {readFrameTheme} from '#/lib/colorScheme.ts';
import {useMediaQuery} from '#/lib/mediaQuery.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Surface = {
  readonly key: number;
  readonly cellName: string;
  readonly height: number | undefined;
  readonly legend: readonly LegendEntry[];
};
type SurfacePhase = 'live' | 'waiting' | 'previous';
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

const MORE_CONTRAST = '(prefers-contrast: more)';

/*
 * Components.
 */

/**
 * A view's sandbox frames and legend. Rename stages a distinct writable frame while the previous
 * document stays readable until a successful output commit. The previous document owns no active run.
 * It is not an immutable snapshot, so raw authored references can still change that retired document.
 */
export function ViewFrame({
  cellName,
  sandboxOrigin,
  legend,
  completedRevision
}: {
  cellName: string;
  sandboxOrigin: string;
  legend: readonly LegendEntry[];
  completedRevision: number;
}) {
  const [surfaces, setSurfaces] = useState<Surfaces>(() => ({
    live: {key: 0, cellName, height: undefined, legend},
    previous: undefined,
    completedRevision,
    hasOutput: false
  }));
  const current = computeSurfaces(surfaces, cellName, completedRevision, legend);
  if (current !== surfaces) {
    setSurfaces(current);
  }
  const hasMoreContrast = useMediaQuery(MORE_CONTRAST);
  const inks = hasMoreContrast ? MORE_CONTRAST_INK_COLORS : INK_COLORS;
  const reportHeight = (key: number, height: number): void => {
    setSurfaces(current =>
      current.live.key === key && current.live.height !== height
        ? {...current, live: {...current.live, height}}
        : current
    );
  };
  const previousHeight = surfaces.previous?.height;
  const shownLegend = surfaces.previous?.legend ?? legend;
  const stackStyle = {
    '--previous-view-height': previousHeight === undefined ? undefined : `${previousHeight}px`
  } as CSSProperties;
  return (
    <figure className={figure}>
      <div className={surfaceStack} style={stackStyle}>
        {surfaces.previous !== undefined && (
          <ViewSurface
            key={surfaces.previous.key}
            surface={surfaces.previous}
            phase="previous"
            cellName={cellName}
            sandboxOrigin={sandboxOrigin}
            onHeight={reportHeight}
          />
        )}
        <ViewSurface
          key={surfaces.live.key}
          surface={surfaces.live}
          phase={surfaces.previous === undefined ? 'live' : 'waiting'}
          cellName={cellName}
          sandboxOrigin={sandboxOrigin}
          onHeight={reportHeight}
        />
      </div>
      {shownLegend.length > 0 && (
        <ul className={legendList} aria-label={`Legend of cell ${cellName}`}>
          {shownLegend.map(entry => (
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
    </figure>
  );
}

function ViewSurface({
  surface,
  phase,
  cellName,
  sandboxOrigin,
  onHeight
}: {
  surface: Surface;
  phase: SurfacePhase;
  cellName: string;
  sandboxOrigin: string;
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
  const frameStyle = {'--view-height': height === undefined ? '0' : `${height}px`} as CSSProperties;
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
      {phase === 'live' && height === undefined && <p className={placeholder}>{NOT_DRAWN}</p>}
    </>
  );
}

/*
 * Styles.
 */

/** The view runs edge to edge in the output column, its frame stretched to the figure's width. */
const figure = css({display: 'flex', flexDirection: 'column', marginInline: '-output'});

const surfaceStack = css({display: 'grid', height: 'var(--previous-view-height, auto)'});

const viewFrame = css({
  display: 'block',
  gridArea: '1 / 1',
  justifySelf: 'stretch',
  minWidth: 'none',
  height: 'var(--view-height)',
  borderWidth: 'none',
  '&[data-phase="waiting"]': {visibility: 'hidden', pointerEvents: 'none'},
  '&[data-phase="previous"]': {pointerEvents: 'none'}
});

const placeholder = css({paddingInline: 'output', fontSize: 'note', color: 'text.muted'});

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
  legend: readonly LegendEntry[]
): Surfaces {
  if (cellName !== surfaces.live.cellName) {
    return {
      live: {key: surfaces.live.key + 1, cellName, height: undefined, legend},
      previous: surfaces.hasOutput ? {...surfaces.live, legend} : surfaces.previous,
      completedRevision,
      hasOutput: false
    };
  }
  if (completedRevision <= surfaces.completedRevision) {
    return surfaces;
  }
  return {
    ...surfaces,
    live: {...surfaces.live, legend},
    previous: undefined,
    completedRevision,
    hasOutput: true
  };
}
