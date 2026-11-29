import {SIDEBAR_WIDTH} from '@typerionlabs/ui/sidebar-sizing';

/*
 * Helpers.
 */

/** Accepts legacy visibility-only values and the extended `open:288` form. */
export function parseSidebarPreference(
  stored: string | undefined,
  fallback: 'open' | 'closed',
  widths: {readonly min: number; readonly max: number; readonly default: number} = SIDEBAR_WIDTH
): {sidebar: 'open' | 'closed'; width: number} {
  const match = /^(open|closed)(?::(\d+(?:\.\d+)?))?$/.exec(stored ?? '');
  const width = match?.[2] === undefined ? widths.default : Number(match[2]);
  return {
    sidebar: match === null ? fallback : (match[1] as 'open' | 'closed'),
    width: Number.isFinite(width) ? Math.min(widths.max, Math.max(widths.min, width)) : widths.default
  };
}

export function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, Math.round(width)));
}

/** The column holds at its floor until two thirds of that floor have been dragged past. */
export function computeShouldCollapseSidebar(width: number): boolean {
  return width < SIDEBAR_WIDTH.min / 3;
}

/** Legacy visibility-only values stay compact until a non-default width is chosen. */
export function formatSidebarPreference(sidebar: 'open' | 'closed', width: number): string {
  return width === SIDEBAR_WIDTH.default ? sidebar : `${sidebar}:${width}`;
}
