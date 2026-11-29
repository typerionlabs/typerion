import {ScriptIconButton, sidebarShowGlyph} from '@typerionlabs/ui';

import {useSidebarTrigger} from '#/lib/sidebarTrigger.ts';
import {SIDEBAR_CHROME, SIDEBAR_HOTKEY} from '#/shellScript.ts';
import {pageToggle} from '#/sidebarStyles.ts';

/** Prepares the deferred sidebar on intent before opening its column or phone drawer. */
export function SidebarToggle() {
  const trigger = useSidebarTrigger();
  if (trigger === undefined) {
    return undefined;
  }
  return (
    <span
      className={pageToggle}
      onPointerEnter={trigger.shell.prepareSidebar}
      onFocus={trigger.shell.prepareSidebar}
      onTouchStart={trigger.shell.prepareSidebar}
    >
      <ScriptIconButton
        glyph={sidebarShowGlyph}
        label={trigger.isExpanded ? SIDEBAR_CHROME.closeLabel : SIDEBAR_CHROME.openLabel}
        shortcut={SIDEBAR_HOTKEY}
        variant="quiet"
        {...trigger.buttonProps}
      />
    </span>
  );
}
