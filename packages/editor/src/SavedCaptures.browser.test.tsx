import '#/index.css';
import {
  computeRecordedPictureRange,
  RECORDED_PICTURE_WIDTHS
} from '@typerionlabs/format/recorded-picture-widths';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {SavedCaptures} from '#/SavedCaptures.tsx';
import type {CaptureFit} from '#/SavedCaptures.tsx';

/*
 * Constants.
 */

/** A canvas painted at a fixed aspect under the view's padding, as the ray tracer's pictures are. */
const CANVAS_ASPECT = 150 / 240;
const CANVAS_PADDING = 9.6;

/** The narrowest phone and the widest window a reader's box is checked across. */
const NARROWEST_BOX = 320;
const WIDEST_BOX = 1920;
const BOX_WIDTHS = Array.from({length: WIDEST_BOX - NARROWEST_BOX + 1}, (_, index) => NARROWEST_BOX + index);

/** Sub-pixel layout rounding, in CSS pixels. */
const LAYOUT_SLACK = 0.5;

/*
 * Tests.
 */

test('a view shows a capture, never squeezed or stretched and inside its box, at every width from a phone to a wide window', async () => {
  const heights = RECORDED_PICTURE_WIDTHS.map(computeCanvasHeight);
  const {box, image} = await renderStrip('nearest', heights);
  const stripWidth = RECORDED_PICTURE_WIDTHS.reduce((sum, width) => sum + width, 0);
  const stripHeight = Math.max(...heights);
  for (const width of BOX_WIDTHS) {
    const boxHeight = computeCanvasHeight(width);
    box.style.width = `${width}px`;
    box.style.height = `${boxHeight}px`;
    const shown = readShownCapture(box, image, stripWidth);
    expect(getComputedStyle(image).visibility, `${width}px`).toBe('visible');
    // Scaled evenly: its height is its width's share, to within layout rounding.
    const drawn = image.getBoundingClientRect();
    expect(
      Math.abs(drawn.height - (drawn.width * stripHeight) / stripWidth),
      `${width}px`
    ).toBeLessThanOrEqual(LAYOUT_SLACK);
    expect(shown.left, `${width}px`).toBeGreaterThanOrEqual(-LAYOUT_SLACK);
    expect(shown.right, `${width}px`).toBeLessThanOrEqual(width + LAYOUT_SLACK);
    expect(shown.height, `${width}px`).toBeLessThanOrEqual(boxHeight + LAYOUT_SLACK);
    // Scaled to fit: it fills the box's width or its height.
    expect(Math.min(width - shown.width, boxHeight - shown.height), `${width}px`).toBeLessThanOrEqual(
      LAYOUT_SLACK
    );
    // A canvas keeps its aspect at every width, so its picture leaves at most a sliver of the box unfilled:
    // its padding doesn't scale with the canvas, so another width's capture differs by up to the padding.
    expect(Math.max(width - shown.width, boxHeight - shown.height), `${width}px`).toBeLessThanOrEqual(
      CANVAS_PADDING * Math.max(1, shown.scale)
    );
  }
});

test('a drawing that lays itself out again shows a capture only near its width, and the pending form elsewhere', async () => {
  const heights = RECORDED_PICTURE_WIDTHS.map(() => 300);
  const {box, image, screen} = await renderStrip('matching', heights);
  const status = screen.container.querySelector('[role="status"]')!;
  for (const width of BOX_WIDTHS) {
    box.style.width = `${width}px`;
    const isNear = RECORDED_PICTURE_WIDTHS.some(captured => {
      const range = computeRecordedPictureRange(captured);
      return width >= range.minWidth && width <= range.maxWidth;
    });
    expect(getComputedStyle(image).visibility, `${width}px`).toBe(isNear ? 'visible' : 'hidden');
    expect(status.getBoundingClientRect().height > 0, `${width}px`).toBe(!isNear);
  }
});

/*
 * Helpers.
 */

function computeCanvasHeight(width: number): number {
  return width * CANVAS_ASPECT + CANVAS_PADDING;
}

/** @sideEffect Renders a picture's strip in a box the test resizes. */
async function renderStrip(fit: CaptureFit, heights: readonly number[]) {
  const screen = await render(
    <div data-box="" style={{display: 'grid', height: 300}}>
      <SavedCaptures
        stripKey="figure"
        widths={RECORDED_PICTURE_WIDTHS}
        heights={heights}
        fit={fit}
        image={{
          src: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`,
          alt: ''
        }}
      />
    </div>
  );
  const box = screen.container.querySelector<HTMLElement>('[data-box]')!;
  const image = screen.container.querySelector<HTMLImageElement>('img')!;
  return {box, image, screen};
}

/** Where the capture the box shows lands, relative to the box, from the strip's own scale and offset. */
function readShownCapture(box: HTMLElement, image: HTMLImageElement, stripWidth: number) {
  const boxRect = box.getBoundingClientRect();
  const imageRect = image.getBoundingClientRect();
  const scale = imageRect.width / stripWidth;
  const style = getComputedStyle(image);
  const captureX = Number(style.getPropertyValue('--capture-x'));
  const captureWidth = Number(style.getPropertyValue('--capture-width'));
  const captureHeight = Number(style.getPropertyValue('--capture-height'));
  const left = imageRect.left - boxRect.left + captureX * scale;
  return {
    left,
    right: left + captureWidth * scale,
    width: captureWidth * scale,
    height: captureHeight * scale,
    scale
  };
}
