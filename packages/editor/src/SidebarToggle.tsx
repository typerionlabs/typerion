import {closeGlyph, IconButton, NativeIconButton, sidebarHideGlyph, sidebarShowGlyph} from '@typerionlabs/ui';
import {useContext, useRef} from 'react';

import {ShellContext} from '#/shellContext.ts';
import {SIDEBAR_CHROME, SIDEBAR_HOTKEY} from '#/shellScript.ts';
import {css} from '#styled-system/css/index.js';

/** The column toggle doubles as the phone drawer's trigger before and after hydration. */
export function SidebarToggle({placement}: {placement: 'page' | 'sidebar' | 'drawer'}) {
  const shell = useContext(ShellContext);
  const button = useRef<HTMLButtonElement | undefined>(undefined);
  if (shell === undefined) {
    return undefined;
  }
  if (placement === 'drawer') {
    return <IconButton glyph={closeGlyph} label={SIDEBAR_CHROME.closeLabel} slot="close" variant="quiet" />;
  }
  const isColumn = shell.mode === 'column';
  const isExpanded = isColumn ? shell.isSidebarShown : shell.isDrawerOpen;
  const toggle = (
    <NativeIconButton
      glyph={placement === 'sidebar' ? sidebarHideGlyph : sidebarShowGlyph}
      label={placement === 'sidebar' || isExpanded ? SIDEBAR_CHROME.closeLabel : SIDEBAR_CHROME.openLabel}
      shortcut={SIDEBAR_HOTKEY}
      variant={placement === 'sidebar' ? 'secondary' : 'quiet'}
      beforeHydration="external"
      data-sidebar-toggle=""
      aria-controls={isColumn ? SIDEBAR_CHROME.sidebarId : undefined}
      aria-haspopup={isColumn ? undefined : 'dialog'}
      aria-expanded={isColumn ? isExpanded : undefined}
      aria-pressed={isExpanded}
      suppressHydrationWarning
      ref={element => {
        button.current = element ?? undefined;
      }}
      onPress={() => {
        if (shell.mode === 'drawer') {
          // Safari otherwise leaves focus behind, so the sheet would return it to the wrong control.
          if (button.current === undefined) {
            throw new Error('The sidebar trigger must stay mounted while opening its drawer.');
          }
          button.current.focus({preventScroll: true});
        }
        shell.toggleSidebar();
      }}
    />
  );
  if (placement === 'page') {
    return (
      <span
        className={pageToggle}
        onPointerEnter={shell.prepareSidebar}
        onFocus={shell.prepareSidebar}
        onTouchStart={shell.prepareSidebar}
      >
        {toggle}
      </span>
    );
  }
  return (
    <>
      <span className={outsideEarlyDrawer}>{toggle}</span>
      <span className={earlyDrawerOnly}>
        <NativeIconButton
          glyph={closeGlyph}
          label={SIDEBAR_CHROME.closeLabel}
          variant="quiet"
          beforeHydration="external"
          {...{[SIDEBAR_CHROME.closeAttribute]: ''}}
          onPress={shell.closeDrawer}
        />
      </span>
    </>
  );
}

const pageToggle = css({
  _sidebarOpen: {sidebar: {display: 'none'}}
});
const outsideEarlyDrawer = css({':root[data-sidebar-drawer] &': {display: 'none'}});
const earlyDrawerOnly = css({
  display: 'none',
  ':root[data-sidebar-drawer] &': {display: 'inline-flex'}
});
