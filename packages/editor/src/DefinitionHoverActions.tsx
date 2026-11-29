import {HoverAction, HoverActionGroup} from '#/HoverAction.tsx';
import {SHORTCUTS} from '#/shortcuts.ts';

/** Definition navigation for languages without reference or rename actions. */
export function DefinitionHoverActions({onDefinition}: {onDefinition: () => void}) {
  return (
    <HoverActionGroup>
      <HoverAction
        label={SHORTCUTS.definition.label}
        shortcut={SHORTCUTS.definition.keys[0]}
        onPress={onDefinition}
      />
    </HoverActionGroup>
  );
}
