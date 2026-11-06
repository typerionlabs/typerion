import {computeAxesName} from '#/sandbox/display/chartName.ts';
import {parseSvgMarkup} from '#/sandbox/display/svgMarkup.ts';
import type {DisplayValue} from '#/schemas/displays.ts';

/**
 * Shows an SVG figure, named for a screen reader by the axes' titles its language wrote on it when its
 * author named nothing: Chart of High by Day.
 * @sideEffect Replaces `root`'s content.
 */
export function showSvg(root: HTMLElement, display: Extract<DisplayValue, {readonly kind: 'svg'}>): void {
  root.replaceChildren(parseSvgMarkup(display.markup, root.ownerDocument));
  const svg = root.querySelector('svg');
  if (svg !== null && !svg.hasAttribute('aria-label')) {
    svg.setAttribute('aria-label', computeAxesName(svg.dataset.axisX, svg.dataset.axisY));
  }
}
