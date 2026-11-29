import {HoverAction, HoverActionGroup} from '#/HoverAction.tsx';
import {SHORTCUTS} from '#/shortcuts.ts';

/** Definition, reference and rename commands shared by pointer, keyboard and touch documentation. */
export function SymbolHoverActions({
  onDefinition,
  onReferences,
  onRename
}: {
  onDefinition: () => void;
  onReferences: () => void;
  onRename: () => void;
}) {
  return (
    <HoverActionGroup>
      <HoverAction
        label={SHORTCUTS.definition.label}
        shortcut={SHORTCUTS.definition.keys[0]}
        onPress={onDefinition}
      />
      <HoverAction
        label={SHORTCUTS.references.label}
        shortcut={SHORTCUTS.references.keys[0]}
        onPress={onReferences}
      />
      <HoverAction label={SHORTCUTS.rename.label} shortcut={SHORTCUTS.rename.keys[0]} onPress={onRename} />
    </HoverActionGroup>
  );
}
