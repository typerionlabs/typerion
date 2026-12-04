import {createContext, useContext, useEffect, useRef, useState} from 'react';

/*
 * Constants.
 */

/**
 * React Aria puts the page behind a sheet out of reach only once the sheet has slid in. An overlay
 * opened from inside the sheet before then is put out of reach with the page, shown but dead, and its
 * focus drops. So an overlay inside a sheet opens once the slide has ended, above the sheet. Outside a
 * sheet it opens at once.
 */
export const SheetEntryContext = createContext<(run: () => void) => () => void>(runAtOnce);

/*
 * Hooks.
 */

/** Defers an overlay's opening until its enclosing sheet can keep it above the page. */
export function useSheetTriggerState({
  isOpen,
  defaultOpen = false,
  onOpenChange
}: {
  isOpen?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
}) {
  const whenSheetEntered = useContext(SheetEntryContext);
  const [isOwnOpen, setIsOwnOpen] = useState(defaultOpen);
  const pendingOpen = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => pendingOpen.current?.(), []);
  return {
    isOpen: isOpen ?? isOwnOpen,
    onOpenChange: (isNextOpen: boolean) => {
      pendingOpen.current?.();
      pendingOpen.current = undefined;
      if (!isNextOpen) {
        setIsOwnOpen(false);
        onOpenChange?.(false);
        return;
      }
      pendingOpen.current = whenSheetEntered(() => {
        setIsOwnOpen(true);
        onOpenChange?.(true);
      });
    }
  };
}

/*
 * Helpers.
 */

function runAtOnce(run: () => void): () => void {
  run();
  return cancelNothing;
}

function cancelNothing(): void {}
