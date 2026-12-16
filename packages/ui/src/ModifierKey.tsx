import {writeModifierKeyHtml} from '#/keyboardPlatform.ts';

const MODIFIER_KEY_HTML = writeModifierKeyHtml();

/** Static key labels for every platform. The page's head script selects the one that shows. */
export function ModifierKey() {
  return <span dangerouslySetInnerHTML={{__html: MODIFIER_KEY_HTML}} />;
}
