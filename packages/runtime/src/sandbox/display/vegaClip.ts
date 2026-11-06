/*
 * A Vega-Lite spec whose marks stay inside their plot where the author set an axis's domain. Vega-Lite
 * draws a mark past its scale's domain outside the plot, over the axis and beside the chart, where
 * Plotly, Matplotlib and ggplot2 cut it at the plot's edge. Clipping only there keeps a point on the
 * edge of a domain Vega-Lite chose whole, which clipping every chart would cut in half.
 */

/*
 * Constants.
 */

/** The channels that place a mark in the plot, whose set domain bounds where it draws. */
const POSITION_CHANNELS = ['x', 'y', 'x2', 'y2'] as const;

/** A scale's keys that bound its domain, which `domainMid` does not. */
const DOMAIN_KEYS = ['domain', 'domainMin', 'domainMax'] as const;

/** The keys under which a view holds the views it draws. */
const VIEW_KEYS = ['layer', 'hconcat', 'vconcat', 'concat'] as const;

/*
 * Helpers.
 */

/**
 * `spec` with `clip: true` on each mark whose position, or its layer's, sets a scale's domain. An
 * author's own `clip` wins.
 */
export function clipSetDomains(spec: Record<string, unknown>): Record<string, unknown> {
  return clipView(spec, false);
}

function clipView(node: Record<string, unknown>, isInherited: boolean): Record<string, unknown> {
  const isSet = isInherited || checkSetsDomain(node.encoding);
  const views = Object.fromEntries(
    VIEW_KEYS.flatMap(key => {
      const children = node[key];
      return Array.isArray(children)
        ? [[key, children.map(child => (checkIsRecord(child) ? clipView(child, isSet) : child))]]
        : [];
    })
  );
  const inner = checkIsRecord(node.spec) ? {spec: clipView(node.spec, isSet)} : {};
  return {...node, ...views, ...inner, ...computeClippedMark(node.mark, isSet)};
}

/** The view's mark with `clip` set, as a key to spread, or nothing to change. */
function computeClippedMark(mark: unknown, isSet: boolean): {readonly mark?: Record<string, unknown>} {
  if (!isSet) {
    return {};
  }
  if (typeof mark === 'string') {
    return {mark: {type: mark, clip: true}};
  }
  if (checkIsRecord(mark) && mark.clip === undefined) {
    return {mark: {...mark, clip: true}};
  }
  return {};
}

function checkSetsDomain(encoding: unknown): boolean {
  if (!checkIsRecord(encoding)) {
    return false;
  }
  return POSITION_CHANNELS.some(channel => {
    const entry = encoding[channel];
    const scale = checkIsRecord(entry) ? entry.scale : undefined;
    return checkIsRecord(scale) && DOMAIN_KEYS.some(key => scale[key] !== undefined);
  });
}

function checkIsRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
