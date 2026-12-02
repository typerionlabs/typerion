import {writeModifierKeyHtml} from '#/keyboardPlatform.ts';

const MODIFIER_KEY_HTML = writeModifierKeyHtml();

/** Static key labels share one box. The page's head script selects the visible, spoken label. */
export function ModifierKey() {
  return <span dangerouslySetInnerHTML={{__html: MODIFIER_KEY_HTML}} />;
}
