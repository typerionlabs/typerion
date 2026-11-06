import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {useState} from 'react';
import type {ReactNode} from 'react';
import {TooltipTrigger} from 'react-aria-components';

import type {TooltipPopup as TooltipPopupComponent} from '#/TooltipPopup.tsx';
import {tooltip} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type TooltipProps = {
  label: string;
  /** The key that does it too, which the tooltip writes as this computer does. */
  shortcut?: HotkeyChord;
  children: ReactNode;
};

/*
 * Constants.
 */

/**
 * Under about 150 ms a passing pointer opens tooltips,
 * and over about 250 ms a deliberate hover feels broken.
 */
const TOOLTIP_DELAY_MS = 200;

/** The page's one load of React Aria's tooltip, shared by every tooltip on it. */
const popupLoad: {popup: typeof TooltipPopupComponent | undefined; pending: Promise<void> | undefined} = {
  popup: undefined,
  pending: undefined
};

/*
 * Components.
 */

/**
 * Names `children`, a focusable React Aria control, on a resting mouse or keyboard focus, never a tap.
 * React Aria's tooltip loads as a pointer or focus first reaches the control, so a page no one points
 * at never needs it, and it lands before the hover delay ends. Until it lands, nothing shows.
 */
export function Tooltip({label, shortcut, children}: TooltipProps) {
  const [Popup, setPopup] = useState(() => popupLoad.popup);
  const startLoad = () => {
    if (Popup !== undefined) {
      return;
    }
    void loadPopup().then(() => setPopup(() => popupLoad.popup));
  };
  return (
    <span className={tooltip().anchor} onPointerEnter={startLoad} onFocus={startLoad}>
      <TooltipTrigger delay={TOOLTIP_DELAY_MS}>
        {children}
        {Popup !== undefined && <Popup label={label} shortcut={shortcut} />}
      </TooltipTrigger>
    </span>
  );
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
