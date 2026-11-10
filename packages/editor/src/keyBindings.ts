import {useAppSelector} from '#/state/app.ts';
import {selectKeyBindings} from '#/state/preferences.ts';

export const VIM_MODE_BAR_ATTRIBUTE = 'data-vim-mode-bar';

export function useKeyBindings() {
  return useAppSelector(selectKeyBindings);
}
