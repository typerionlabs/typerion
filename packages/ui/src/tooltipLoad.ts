/*
 * React Aria's tooltip loads when a pointer or focus first reaches a control that has one, so a page no
 * one points at never pays for it. It lands before the hover delay ends.
 */

import {useState} from 'react';

import type {TooltipPopup} from '#/TooltipPopup.tsx';

/*
 * Constants.
 */

/** A normal click passes before a resting pointer asks for the control's name. */
export const TOOLTIP_DELAY_MS = 300;

/** A short gap between neighboring controls keeps their shared hover sequence open. */
export const TOOLTIP_CLOSE_DELAY_MS = 200;

/** The page's one load, shared by every tooltip and toggletip on it. */
const popupLoad: {popup: typeof TooltipPopup | undefined; pending: Promise<void> | undefined} = {
  popup: undefined,
  pending: undefined
};

/*
 * Hooks.
 */

/**
 * The tooltip once loaded, and what starts its load.
 * @sideEffect `startLoad` imports a module and rerenders with it.
 */
export function useTooltipPopup(): {Popup: typeof TooltipPopup | undefined; startLoad: () => void} {
  const [Popup, setPopup] = useState(() => popupLoad.popup);
  const startLoad = () => {
    if (Popup !== undefined) {
      return;
    }
    void loadPopup().then(() => setPopup(() => popupLoad.popup));
  };
  return {Popup, startLoad};
}

/*
 * Helpers.
 */

/**
 * Loads React Aria's tooltip once. A load that fails, as a stale deploy's missing chunk does, leaves
 * the page as it was, and the next hover or focus tries again.
 * @sideEffect Imports a module and records it in `popupLoad`.
 */
function loadPopup(): Promise<void> {
  popupLoad.pending ??= import('#/TooltipPopup.tsx').then(
    module => {
      popupLoad.popup = module.TooltipPopup;
    },
    () => {
      popupLoad.pending = undefined;
    }
  );
  return popupLoad.pending;
}
