import {createContext, use, useEffect, useRef} from 'react';
import type {ComponentProps, RefCallback} from 'react';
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
  /**
   * Prepares a destination only while it is being activated, including keyboard and new-tab visits.
   * The rendered and copied address stays unchanged.
   */
  prepareHref?: (href: string) => string;
  /** Chooses new-tab destinations for `Link`, including its visible and spoken hint. */
  shouldOpenInNewTab?: (href: string) => boolean;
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
const PrepareHrefContext = createContext<((href: string) => string) | undefined>(undefined);
const NewTabContext = createContext<((href: string) => boolean) | undefined>(undefined);

/*
 * Components.
 */

/** The one place an app wires its router, so every `Link` and `ButtonLink` inside navigates client-side. */
export function LinkProvider({preload, prepareHref, shouldOpenInNewTab, ...props}: LinkProviderProps) {
  return (
    <PreloadContext value={preload}>
      <PrepareHrefContext value={prepareHref}>
        <NewTabContext value={shouldOpenInNewTab}>
          <RouterProvider {...props} />
        </NewTabContext>
      </PrepareHrefContext>
    </PreloadContext>
  );
}

/*
 * Hooks.
 */

export function useLinkNewTab(href: string): boolean {
  return use(NewTabContext)?.(href) === true;
}

/**
 * Keeps native navigation, including modified clicks, while preparing its address at activation.
 * @sideEffect Temporarily writes the anchor's `href` and registers activation listeners.
 */
export function useLinkActivation({
  href,
  isDisabled
}: Pick<AriaLinkProps, 'isDisabled'> & {href: string}): RefCallback<HTMLAnchorElement> {
  const prepareHref = use(PrepareHrefContext);
  return anchor => {
    if (anchor === null || isDisabled === true || prepareHref === undefined) {
      return;
    }
    const pending: {timer?: ReturnType<typeof setTimeout>} = {};
    const restore = () => anchor.setAttribute('href', href);
    const activate = (event: MouseEvent) => {
      if (event.defaultPrevented || (event.type === 'auxclick' && event.button !== 1)) {
        return;
      }
      anchor.setAttribute('href', prepareHref(href));
      // Native navigation reads the address after dispatch. A microtask can run before that read.
      clearTimeout(pending.timer);
      pending.timer = setTimeout(restore, 0);
    };
    anchor.addEventListener('click', activate, true);
    anchor.addEventListener('auxclick', activate, true);
    return () => {
      clearTimeout(pending.timer);
      restore();
      anchor.removeEventListener('click', activate, true);
      anchor.removeEventListener('auxclick', activate, true);
    };
  };
}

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
