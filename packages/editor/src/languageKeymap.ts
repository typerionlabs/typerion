import {Prec} from '@codemirror/state';
import type {Extension} from '@codemirror/state';
import {EditorView, keymap, runScopeHandlers} from '@codemirror/view';
import type {KeyBinding} from '@codemirror/view';

const LANGUAGE_SCOPE = 'typerion-language';

// CodeMirror's ordinary keymap handler also contains app keys, so it cannot precede Vim as a whole.
const languageKeys = Prec.highest(
  EditorView.domEventHandlers({
    keydown: (event, view) => {
      if (event.defaultPrevented || event.isComposing) {
        return false;
      }
      return runScopeHandlers(view, event, LANGUAGE_SCOPE);
    }
  })
);

export function languageKeymap(bindings: readonly KeyBinding[]): Extension {
  return [languageKeys, keymap.of(bindings.map(binding => ({...binding, scope: LANGUAGE_SCOPE})))];
}
