import {createServerFn} from '@tanstack/react-start';
import {getRequest} from '@tanstack/react-start/server';
import {readKeyboardPlatform} from '@typerionlabs/ui/keyboard-platform';

/** Carries the first document's platform through the root loader and hydration. */
export const readRequestKeyboardPlatform = createServerFn({method: 'GET'}).handler(() =>
  readKeyboardPlatform(getRequest())
);
