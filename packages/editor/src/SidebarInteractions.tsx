import {useMediaQuery} from '@typerionlabs/ui';
import {SIDEBAR_WIDTH} from '@typerionlabs/ui/sidebar-sizing';
import {lazy, Suspense, useEffect} from 'react';

import {connectSidebarPeek} from '#/lib/sidebarPeek.ts';
import {clampSidebarWidth, computeShouldCollapseSidebar} from '#/lib/sidebarPreference.ts';
import {SIDEBAR_CHROME} from '#/shellScript.ts';
import {useAppDispatch, useAppSelector, useAppStore} from '#/state/app.ts';
import {
  selectIsSidebarShown,
  selectSidebarWidth,
  sidebarPeekClosed,
  sidebarResized,
  sidebarToggled
} from '#/state/chrome.ts';

/*
 * Constants.
 */

const ResizeHandle = lazy(() =>
  import('@typerionlabs/ui/resize-handle').then(module => ({default: module.ResizeHandle}))
);

/*
 * Components.
 */

/** App-only interactions stay outside the published reader's first-load dependency graph. */
export function SidebarInteractions({
  currentId,
  preparation
}: {
  currentId: string | undefined;
  preparation: 'direct' | 'deferred';
}) {
  const store = useAppStore();
  const dispatch = useAppDispatch();
  const width = useAppSelector(selectSidebarWidth);
  const isShown = useAppSelector(selectIsSidebarShown);
  const canHover = useMediaQuery('(hover: hover) and (pointer: fine)');
  useEffect(() => {
    dispatch(sidebarPeekClosed());
  }, [currentId, dispatch]);
  useEffect(() => connectSidebarPeek(store, document, preparation), [store, preparation]);
  if (!isShown || !canHover) {
    return undefined;
  }
  return (
    <Suspense fallback={undefined}>
      <ResizeHandle
        label="Resize sidebar"
        controls={SIDEBAR_CHROME.sidebarId}
        value={width}
        min={SIDEBAR_WIDTH.min}
        max={SIDEBAR_WIDTH.max}
        step={SIDEBAR_WIDTH.step}
        onResize={(next, source) => {
          dispatch(sidebarResized(clampSidebarWidth(next)));
          if (source === 'pointer' && computeShouldCollapseSidebar(next)) {
            dispatch(sidebarToggled());
            document
              .querySelector<HTMLElement>('[data-page-bar] [data-sidebar-toggle]')
              ?.focus({preventScroll: true});
          }
        }}
      />
    </Suspense>
  );
}
