import {
  computeFrameUrl,
  computeViewFrameName,
  FRAME_SANDBOX,
  listenForFrameHeight
} from '@typerionlabs/runtime';
import type {LegendEntry} from '@typerionlabs/runtime';
import {INK_COLORS} from '@typerionlabs/runtime/theme';
import {useEffect, useRef, useState} from 'react';
import type {CSSProperties} from 'react';

import {readFrameTheme} from '#/lib/colorScheme.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** How a view says it hasn't drawn yet, in a box with no height of its own. */
const NOT_DRAWN = 'Run this cell to draw its view.';

/*
 * Components.
 */

/**
 * The frame a view cell renders into, on the notebook's sandbox origin, which the runtime reaches by name
 * and writes the cell's shell into. The shell reports its content's height and the frame follows it, so
 * the view shows whole and never scrolls inside its frame. Under it, the legend is page text, so it wraps
 * with the page.
 */
export function ViewFrame({
  cellName,
  sandboxOrigin,
  legend
}: {
  cellName: string;
  sandboxOrigin: string;
  legend: readonly LegendEntry[];
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) {
      throw new Error('A view rendered without its frame.');
    }
    // The theme it first paints in. The runtime moves every view to a later one itself.
    const theme = readFrameTheme();
    frame.src = computeFrameUrl('view', sandboxOrigin, {appOrigin: window.location.origin, theme});
    return listenForFrameHeight(frame, sandboxOrigin, reported => setHeight(reported));
  }, [sandboxOrigin]);
  const frameStyle = {'--view-height': height === undefined ? '0' : `${height}px`} as CSSProperties;
  return (
    <figure className={figure}>
      <iframe
        ref={frameRef}
        className={viewFrame}
        style={frameStyle}
        name={computeViewFrameName(cellName)}
        sandbox={FRAME_SANDBOX}
        title={`View of cell ${cellName}`}
      />
      {height === undefined && <p className={placeholder}>{NOT_DRAWN}</p>}
      {legend.length > 0 && (
        <ul className={legendList} aria-label={`Legend of cell ${cellName}`}>
          {legend.map(entry => (
            <li
              key={`${entry.ink}:${entry.label}`}
              className={legendEntry}
              style={
                {
                  '--ink': `light-dark(${INK_COLORS[entry.ink].light}, ${INK_COLORS[entry.ink].dark})`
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

/*
 * Styles.
 */

/** The view runs edge to edge in the output column, its frame stretched to the figure's width. */
const figure = css({display: 'flex', flexDirection: 'column', marginInline: '-output'});

const viewFrame = css({display: 'block', height: 'var(--view-height)', borderWidth: 'none'});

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
