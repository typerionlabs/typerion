import type {HotkeyChord} from '@tanstack/react-hotkeys';
import {Button, EarlyButton, KeyboardShortcut} from '@typerionlabs/ui';

import {SHORTCUTS} from '#/shortcuts.ts';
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
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) max-content',
        columnGap: 'menu.trailing',
        rowGap: 'tip.gap'
      })}
    >
      <HoverAction
        label={SHORTCUTS.definition.label}
        shortcut={SHORTCUTS.definition.keys[0]}
        onPress={onDefinition}
      />
      {mode === 'symbols' && (
        <>
          <HoverAction
            label={SHORTCUTS.references.label}
            shortcut={SHORTCUTS.references.keys[0]}
            onPress={onReferences}
          />
          <HoverAction
            label={SHORTCUTS.rename.label}
            shortcut={SHORTCUTS.rename.keys[0]}
            onPress={onRename}
          />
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
      <KeyboardShortcut shortcut={shortcut} className={css({color: 'text.muted', justifySelf: 'end'})} />
    </Button>
  );
}
