/*
 * Types.
 */

export type FrameShortcut = (typeof FRAME_SHORTCUTS)[number];

export type ShortcutBudget = {startedAt: number | undefined; count: number};

/*
 * Constants.
 */

export const FRAME_SHORTCUTS = ['Mod+B', 'Mod+E', 'Mod+Shift+Enter'] as const;

/** Bounds authored frame requests without interfering with ordinary user key presses. */
const MAX_FRAME_SHORTCUTS_PER_SECOND = 10;

const SECOND_MS = 1000;

/*
 * Helpers.
 */

/** @sideEffect Consumes the current frame's shortcut budget. */
export function consumeShortcutBudget(budget: ShortcutBudget, now: number): boolean {
  if (budget.startedAt === undefined || now - budget.startedAt >= SECOND_MS) {
    budget.startedAt = now;
    budget.count = 0;
  }
  budget.count += 1;
  return budget.count <= MAX_FRAME_SHORTCUTS_PER_SECOND;
}
