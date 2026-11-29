import {Sheet} from '@typerionlabs/ui';
import {useState} from 'react';
import type {ReactNode} from 'react';

import {ShellContext} from '#/shellContext.ts';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import type {ShellChrome} from '#/types/chrome.ts';

/** A native opener supplies the sheet's real focus-return target. */
export function SidebarControlStory({
  children,
  mode = 'column',
  sidebarDefault = 'closed'
}: {
  children: ReactNode;
  mode?: ShellChrome['mode'];
  sidebarDefault?: 'open' | 'closed';
}) {
  const [isSidebarShown, setIsSidebarShown] = useState(sidebarDefault === 'open');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  return (
    <ShellContext
      value={{
        isSidebarShown,
        isDrawerOpen,
        mode,
        toggleSidebar: () => {
          if (mode === 'drawer') {
            setIsDrawerOpen(isOpen => !isOpen);
          } else {
            setIsSidebarShown(isShown => !isShown);
          }
        },
        closeDrawer: () => setIsDrawerOpen(false)
      }}
    >
      <main>
        <h1>Notebook workspace</h1>
        {mode === 'drawer' ? (
          <>
            <header data-page-bar>
              <SidebarToggle />
            </header>
            <Sheet
              side="start"
              isOpen={isDrawerOpen}
              onOpenChange={setIsDrawerOpen}
              label={{text: 'Your notebooks'}}
            >
              {children}
            </Sheet>
          </>
        ) : (
          children
        )}
      </main>
    </ShellContext>
  );
}
