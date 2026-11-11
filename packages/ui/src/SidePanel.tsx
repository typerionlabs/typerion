import {useEffect, useId, useLayoutEffect, useRef} from 'react';
import type {KeyboardEvent, ReactNode, Ref, RefObject} from 'react';

import {closeGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {useMediaQuery} from '#/lib/mediaQuery.ts';
import {Sheet} from '#/Sheet.tsx';
import {sidePanel} from '#styled-system/recipes/index.js';
import {token} from '#styled-system/tokens/index.js';

/*
 * Types.
 */

export type SidePanelProps = {
  /** The panel's heading, which also names it. */
  title: string;
  isOpen: boolean;
  onClose: () => void;
  children: ReactNode;
};

/*
 * Constants.
 */

const CLOSE_LABEL = 'Close panel';

/** Windows too narrow for a panel beside or over the page, where it's a sheet instead. */
const SHEET_QUERY = `(width < ${token('breakpoints.panelSheet')})`;

/*
 * Components.
 */

/**
 * A panel beside the page, such as one that publishes the page or lists what it depends on. Beside or
 * over the page it is a labelled region, not a dialog: its heading takes focus as it opens, Escape
 * closes it, Tab carries on into the page, and focus goes back to what opened it once it closes, unless
 * the reader has moved on into the page. On a window too narrow for that it is a sheet over the window,
 * with a sheet's own modal focus.
 */
export function SidePanel({title, isOpen, onClose, children}: SidePanelProps) {
  const isSheet = useIsSidePanelSheet();
  const headingId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  useHandBackFocus(isOpen, contentRef);
  const content = (
    <PanelContent title={title} headingId={headingId} contentRef={contentRef} onClose={onClose}>
      {children}
    </PanelContent>
  );
  if (isSheet) {
    return (
      <Sheet
        side="end"
        isOpen={isOpen}
        onOpenChange={isNowOpen => {
          if (!isNowOpen) {
            onClose();
          }
        }}
        label={{headingId}}
      >
        {content}
      </Sheet>
    );
  }
  if (!isOpen) {
    return null;
  }
  return (
    <BesidePanel headingId={headingId} onClose={onClose}>
      {content}
    </BesidePanel>
  );
}

/** The panel beside or over the page, which holds focus only as long as the reader leaves it there. */
function BesidePanel({
  headingId,
  onClose,
  children
}: {
  headingId: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const classes = sidePanel();
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    sectionRef.current?.querySelector<HTMLElement>(`[id="${headingId}"]`)?.focus({preventScroll: true});
  }, [headingId]);
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      onClose();
    }
  };
  return (
    <div className={classes.slot}>
      <section
        ref={sectionRef}
        className={classes.panel}
        aria-labelledby={headingId}
        onKeyDown={closeOnEscape}
      >
        {children}
      </section>
    </div>
  );
}

function PanelContent({
  title,
  headingId,
  contentRef,
  onClose,
  children
}: {
  title: string;
  headingId: string;
  contentRef: Ref<HTMLDivElement>;
  onClose: () => void;
  children: ReactNode;
}) {
  const classes = sidePanel();
  return (
    <div ref={contentRef} className={classes.content}>
      <div className={classes.header}>
        <h2 id={headingId} className={classes.heading} tabIndex={-1}>
          {title}
        </h2>
        <IconButton glyph={closeGlyph} label={CLOSE_LABEL} onPress={onClose} />
      </div>
      <div className={classes.body}>{children}</div>
    </div>
  );
}

/*
 * Helpers.
 */

/**
 * Whether a side panel is a sheet over the window at this width, rather than a panel beside or over the
 * page. A server render, and a page before it hydrates, reads `false`, the panel beside the page, as the
 * panel itself does then.
 */
export function useIsSidePanelSheet(): boolean {
  return useMediaQuery(SHEET_QUERY);
}

/**
 * Notes what had focus as the panel opens, before the panel or the sheet takes it, and hands focus back
 * to it once the panel closes, across a change of layout while open, as when the window narrows into a
 * sheet. React Aria's `FocusScope` does this, but `react-aria-components` doesn't export it, so the
 * panel does it here.
 * @sideEffect Moves focus as the panel closes.
 */
function useHandBackFocus(isOpen: boolean, contentRef: RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const opener = document.activeElement;
    return () => {
      const handBack = (): void => {
        if (opener instanceof HTMLElement && opener.isConnected && checkIsFocusInPanel(contentRef)) {
          opener.focus({preventScroll: true});
        }
      };
      handBack();
      // A sheet hands focus back to what it held as it opened, which is the page's body when it took
      // over from the panel beside the page, so the opener takes it again once the sheet has let go.
      requestAnimationFrame(handBack);
    };
  }, [isOpen, contentRef]);
}

/**
 * Whether focus is still the panel's to hand back: inside it, or lost to the page's body as the panel
 * left. Focus the reader moved on into the page stays where they put it.
 */
function checkIsFocusInPanel(contentRef: RefObject<HTMLDivElement | null>): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || contentRef.current?.contains(active) === true;
}
