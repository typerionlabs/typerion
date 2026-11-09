import {selectKeyBindings} from '#/state/preferences.ts';
import {useEditorSelector} from '#/state/store.ts';

export const VIM_MODE_BAR_ATTRIBUTE = 'data-vim-mode-bar';

export function useKeyBindings() {
  return useEditorSelector(selectKeyBindings);
}
