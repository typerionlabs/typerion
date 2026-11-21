import {createContext, use, useEffect, useRef} from 'react';
import type {ComponentProps} from 'react';
import {RouterProvider} from 'react-aria-components';
import type {LinkProps as AriaLinkProps} from 'react-aria-components';

/*
 * Types.
 */

export type LinkProviderProps = ComponentProps<typeof RouterProvider> & {
  /**
   * Readies an in-app `href` ahead of a likely visit: when the pointer rests on its link, or it takes
   * keyboard focus, or a press on it starts.
   */
  preload?: (href: string) => void;
};

/*
 * Constants.
 */

/**
 * How long the pointer rests on a link before its page is readied, the router's own default. A pointer
 * sweeping past a list of links readies none of them.
 */
export const HOVER_INTENT_MS = 50;

const PreloadContext = createContext<((href: string) => void) | undefined>(undefined);

/*
 * Components.
 */

/** The one place an app wires its router, so every `Link` and `ButtonLink` inside navigates client-side. */
export function LinkProvider({preload, ...props}: LinkProviderProps) {
  return (
    <PreloadContext value={preload}>
      <RouterProvider {...props} />
    </PreloadContext>
  );
}

/*
 * Hooks.
 */

/**
 * A link's own intent handlers, each also preloading `href` through the provider. A disabled link, or one
 * that leaves the app, preloads nothing.
 * @sideEffect Sets a timer while the pointer rests on the link.
 */
export function useLinkPreload({
  href,
  isDisabled,
  onHoverStart,
  onHoverEnd,
  onFocus,
  onPressStart
}: Pick<AriaLinkProps, 'isDisabled' | 'onHoverStart' | 'onHoverEnd' | 'onFocus' | 'onPressStart'> & {
  href: string;
}): Pick<AriaLinkProps, 'onHoverStart' | 'onHoverEnd' | 'onFocus' | 'onPressStart'> {
  const preload = use(PreloadContext);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  if (preload === undefined || isDisabled === true || !checkIsInAppHref(href)) {
    return {onHoverStart, onHoverEnd, onFocus, onPressStart};
  }
  return {
    onHoverStart: event => {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = setTimeout(() => preload(href), HOVER_INTENT_MS);
      onHoverStart?.(event);
    },
    onHoverEnd: event => {
      clearTimeout(hoverTimer.current);
      onHoverEnd?.(event);
    },
    onFocus: event => {
      // A pointer's press focuses the link too, and its press start has preloaded already.
      if (event.target.matches(':focus-visible')) {
        preload(href);
      }
      onFocus?.(event);
    },
    onPressStart: event => {
      preload(href);
      onPressStart?.(event);
    }
  };
}

/*
 * Helpers.
 */

/** A path on this app's own origin. `//host/…` names another site, so it doesn't count. */
function checkIsInAppHref(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//');
}
