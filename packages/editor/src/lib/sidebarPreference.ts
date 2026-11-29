import {SIDEBAR_WIDTH} from '@typerionlabs/ui/sidebar-sizing';

/*
 * Helpers.
 */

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
