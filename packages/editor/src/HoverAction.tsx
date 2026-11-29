import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {Button, EarlyButton, ShortcutHint} from '@typerionlabs/ui';
import type {ReactNode} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Keeps action labels and their shortcut hints in shared columns. */
export function HoverActionGroup({children}: {children: ReactNode}) {
  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) max-content',
        columnGap: 'menu.trailing',
        rowGap: 'tip.gap'
      })}
    >
      {children}
    </div>
  );
}

export function HoverAction({
  label,
  shortcut,
  onPress
}: {
  label: string;
  shortcut: HotkeyChord;
  onPress: () => void;
}) {
  return (
    <Button
      size="sm"
      variant="quiet"
      className={css({
        display: 'grid',
        gridColumn: '1 / -1',
        gridTemplateColumns: 'subgrid',
        columnGap: 'menu.trailing',
        textAlign: 'start',
        width: 'fill',
        _pointerCoarse: {minHeight: 'touchTarget'}
      })}
      onPress={onPress}
      render={props => <EarlyButton {...props} aria-keyshortcuts={shortcut} />}
    >
      <span className={css({minWidth: 'none', overflowWrap: 'anywhere'})}>{label}</span>
      <ShortcutHint shortcut={shortcut} className={css({color: 'text.muted', justifySelf: 'end'})} />
    </Button>
  );
}
