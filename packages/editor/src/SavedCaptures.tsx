import {computeRecordedPictureRange} from '@typerionlabs/format/recorded-picture-widths';
import type {ComponentProps} from 'react';

import {DrawingPending} from '#/RecordedHeight.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

/**
 * Which boxes show a capture. A box within reach of a capture's width always shows that capture. Beyond
 * every reach, `nearest` shows the capture whose shape is nearest the box's, and `matching` shows the
 * pending form, since its drawing lays itself out again at other widths and will soon replace it.
 */
export type CaptureFit = 'nearest' | 'matching';

/*
 * Constants.
 */

/** The denominator an aspect ratio is written over, fine enough for a pixel in the widest box. */
const ASPECT_SCALE = 10_000;

/*
 * Components.
 */

/**
 * A saved picture whose captures sit side by side in one image. The box shows one capture, cropped out
 * and scaled evenly to fit, centred at the top, so it is never squeezed or stretched. The page chooses the
 * capture from the box's width in CSS pixels, which a picture's own queries can't read in every browser.
 * A box that shows no capture shows the pending form instead.
 */
export function SavedCaptures({
  stripKey,
  widths,
  heights,
  fit,
  image
}: {
  /** Unique on the page, since each picture's rules apply to its own image only. */
  stripKey: string;
  widths: readonly number[];
  heights: readonly number[];
  fit: CaptureFit;
  image: ComponentProps<'img'>;
}) {
  const key = JSON.stringify(stripKey);
  const xs = widths.map((_, index) => widths.slice(0, index).reduce((sum, width) => sum + width, 0));
  const show = (capture: number): string =>
    `[data-capture-strip=${key}]{--capture-width:${widths[capture]};--capture-height:${heights[capture]};--capture-x:${xs[capture]};visibility:visible}[data-between-captures=${key}]{display:none}`;
  // Later rules win, so a box within reach of a capture's width shows it whatever its shape.
  const byShape = fit === 'nearest' ? computeShapeQueries(widths, heights) : [];
  const byWidth = widths.map((width, capture) => {
    const {minWidth, maxWidth} = computeRecordedPictureRange(width);
    return {query: `(width >= ${minWidth}px) and (width < ${maxWidth + 1}px)`, capture};
  });
  const rules = [...byShape, ...byWidth]
    .map(({query, capture}) => `@container ${query}{${show(capture)}}`)
    .join('');
  const stripWidth = widths.reduce((sum, width) => sum + width, 0);
  // Scaled so the chosen capture fits the box, and moved so only that capture shows, centred.
  const fitted = [
    'visibility:hidden',
    'max-width:none',
    '--capture-scale:min(100cqw / var(--capture-width), 100cqh / var(--capture-height))',
    'left:calc((100cqw - var(--capture-width) * var(--capture-scale)) / 2 - var(--capture-x) * var(--capture-scale))',
    `width:calc(${stripWidth} * var(--capture-scale))`,
    `height:calc(${Math.max(...heights)} * var(--capture-scale))`
  ].join(';');
  return (
    <div className={strip}>
      <style>{`[data-capture-strip=${key}]{${fitted}}${rules}`}</style>
      <img {...image} className={stripImage} data-capture-strip={stripKey} />
      {fit === 'matching' && (
        <div className={betweenCaptures} data-between-captures={stripKey}>
          <DrawingPending />
        </div>
      )}
    </div>
  );
}

/*
 * Styles.
 */

/** The box the picture fills, and the size container its rules read the box's width and height from. */
const strip = css({
  gridArea: '1 / 1',
  position: 'relative',
  zIndex: 'lifted',
  containerType: 'size',
  overflow: 'hidden',
  minWidth: 'none',
  minHeight: 'none',
  pointerEvents: 'none'
});

/** The whole strip, which the picture's own rules scale and move. */
const stripImage = css({position: 'absolute', top: 'none'});

const betweenCaptures = css({position: 'absolute', inset: 'none', display: 'grid'});

/*
 * Helpers.
 */

/**
 * The capture each box shape shows: the one whose aspect is nearest the box's, so its picture leaves the
 * least of the box unfilled. Each query holds from the midpoint between two neighbouring aspects up.
 */
function computeShapeQueries(
  widths: readonly number[],
  heights: readonly number[]
): readonly {readonly query: string; readonly capture: number}[] {
  const byAspect = widths
    .map((width, capture) => ({aspect: width / (heights[capture] ?? width), capture}))
    .toSorted((first, second) => first.aspect - second.aspect);
  return byAspect.map(({aspect, capture}, index) => {
    const below = byAspect[index - 1];
    if (below === undefined) {
      return {query: '(width >= 0px)', capture};
    }
    const midpoint = (below.aspect + aspect) / 2;
    return {query: `(aspect-ratio >= ${Math.round(midpoint * ASPECT_SCALE)} / ${ASPECT_SCALE})`, capture};
  });
}
