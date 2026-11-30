import {SIDEBAR_WIDTH} from '@typerionlabs/ui/sidebar-sizing';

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
