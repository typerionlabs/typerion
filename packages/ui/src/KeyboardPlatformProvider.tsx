import {createContext, useContext} from 'react';
import type {ReactNode} from 'react';

import {readKeyboardPlatform} from '#/keyboardPlatform.ts';
import type {KeyboardPlatform} from '#/keyboardPlatform.ts';
import {useIsHydrated} from '#/useIsHydrated.ts';

/*
 * Constants.
 */

const KeyboardPlatformContext = createContext<KeyboardPlatform | undefined>(undefined);

/*
 * Components.
 */

/** Keeps request-rendered shortcut attributes identical through hydration. */
export function KeyboardPlatformProvider({
  platform,
  children
}: {
  readonly platform: KeyboardPlatform;
  readonly children: ReactNode;
}) {
  return <KeyboardPlatformContext value={platform}>{children}</KeyboardPlatformContext>;
}

/*
 * Hooks.
 */

/** Static pages retain their server snapshot until hydration. Visible static keys reserve both labels. */
export function useKeyboardPlatform(): KeyboardPlatform {
  const requested = useContext(KeyboardPlatformContext);
  const isHydrated = useIsHydrated();
  if (requested !== undefined) {
    return requested;
  }
  return isHydrated ? readKeyboardPlatform() : 'linux';
}
