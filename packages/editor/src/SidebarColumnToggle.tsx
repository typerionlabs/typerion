import {closeGlyph, ScriptIconButton, sidebarHideGlyph} from '@typerionlabs/ui';

import {useSidebarTrigger} from '#/lib/sidebarTrigger.ts';
import {SIDEBAR_CHROME, SIDEBAR_HOTKEY} from '#/shellScript.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** The column toggle doubles as the phone drawer's trigger before and after hydration. */
export function SidebarColumnToggle() {
  const trigger = useSidebarTrigger();
  if (trigger === undefined) {
    return undefined;
  }
  return (
    <>
      <span className={outsideEarlyDrawer}>
        <ScriptIconButton
          glyph={sidebarHideGlyph}
          label={trigger.isExpanded ? SIDEBAR_CHROME.closeLabel : SIDEBAR_CHROME.openLabel}
          shortcut={SIDEBAR_HOTKEY}
          isTooltipDisabled={!trigger.isExpanded}
          variant="quiet"
          {...trigger.buttonProps}
        />
      </span>
      <span className={earlyDrawerOnly}>
        <ScriptIconButton
          glyph={closeGlyph}
          label={SIDEBAR_CHROME.closeLabel}
          shortcut={SIDEBAR_HOTKEY}
          variant="quiet"
          {...{[SIDEBAR_CHROME.closeAttribute]: ''}}
          onPress={trigger.shell.closeDrawer}
        />
      </span>
    </>
  );
}

/*
 * Styles.
 */

const outsideEarlyDrawer = css({':root[data-sidebar-drawer] &': {display: 'none'}});
const earlyDrawerOnly = css({
  display: 'none',
  ':root[data-sidebar-drawer] &': {display: 'inline-flex'}
});
