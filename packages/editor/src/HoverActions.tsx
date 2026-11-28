import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {Button, EarlyButton, KeyboardShortcut} from '@typerionlabs/ui';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** Symbol commands shared by pointer, keyboard and touch documentation. */
export function HoverActions({
  mode,
  onDefinition,
  onReferences,
  onRename
}: {
  mode: 'symbols' | 'definition';
  onDefinition: () => void;
  onReferences: () => void;
  onRename: () => void;
}) {
  return (
    <div className={css({display: 'grid', gap: 'tip.gap'})}>
      <HoverAction label="Go to definition" shortcut="F12" onPress={onDefinition} />
      {mode === 'symbols' && (
        <>
          <HoverAction label="Find references" shortcut="Shift+F12" onPress={onReferences} />
          <HoverAction label="Rename…" shortcut="F2" onPress={onRename} />
        </>
      )}
    </div>
  );
}

function HoverAction({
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
        justifyContent: 'space-between',
        width: 'fill',
        _pointerCoarse: {minHeight: 'touchTarget'}
      })}
      onPress={onPress}
      render={props => <EarlyButton {...props} aria-keyshortcuts={shortcut} />}
    >
      {label}
      <KeyboardShortcut shortcut={shortcut} className={css({color: 'text.muted'})} />
    </Button>
  );
}
