import {useEffect, useEffectEvent, useId, useLayoutEffect, useRef} from 'react';
import type {KeyboardEvent, ReactNode, Ref, RefObject} from 'react';

import {breakpoints} from '#/breakpoints.ts';
import {closeGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {useMediaQuery} from '#/lib/mediaQuery.ts';
import {useRootData} from '#/lib/rootData.ts';
import {Sheet} from '#/Sheet.tsx';
import {sidePanel} from '#styled-system/recipes/index.js';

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

/** Windows too narrow for a panel beside the page, where it's a sheet instead. */
const SHEET_QUERY = `(width < ${breakpoints.panelSheet})`;

/** Windows where the docked sidebar leaves too little of the page for a panel beside it too. */
const SHEET_BESIDE_SIDEBAR_QUERY = `(width >= ${breakpoints.sidebar}) and (width < ${breakpoints.panelSheetBesideSidebar})`;

/*
 * Components.
 */

/**
 * A panel beside the page, such as one that publishes the page or lists what it depends on. Beside the
 * page it is a labelled region, not a dialog: its heading takes focus as it opens, Escape
 * closes it, Tab carries on into the page, and focus goes back to what opened it once it closes, unless
 * the reader has moved on into the page. On a window too narrow for that it is a sheet over the window,
 * with a sheet's own modal focus.
 */
export function SidePanel({title, isOpen, onClose, children}: SidePanelProps) {
  const isSheet = useIsSidePanelSheet();
  const headingId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const onExited = useHandBackFocus(isOpen, contentRef, isSheet ? 'sheet' : 'panel');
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
        onExited={onExited}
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

/** The panel beside the page, which holds focus only as long as the reader leaves it there. */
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
 * Whether a side panel is a sheet over the window, rather than a panel beside the page: where the page
 * beside it, and beside a docked sidebar too, would be narrower than a phone. A server render, and a page
 * before it hydrates, reads `false`, the panel beside the page, as the panel itself does then.
 */
export function useIsSidePanelSheet(): boolean {
  const isNarrow = useMediaQuery(SHEET_QUERY);
  const isNarrowBesideSidebar = useMediaQuery(SHEET_BESIDE_SIDEBAR_QUERY);
  const isSidebarOpen = useRootData('sidebar') === 'open';
  return isNarrow || (isSidebarOpen && isNarrowBesideSidebar);
}

/**
 * Keeps one opener across layout changes because the sheet can mount after the original press.
 * @sideEffect Moves focus after the panel closes.
 */
function useHandBackFocus(
  isOpen: boolean,
  contentRef: RefObject<HTMLDivElement | null>,
  presentation: 'sheet' | 'panel'
): () => void {
  const pendingOpener = useRef<Element | undefined>(undefined);
  const readPresentation = useEffectEvent(() => presentation);
  useLayoutEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    pendingOpener.current = undefined;
    const opener = document.activeElement ?? undefined;
    return () => {
      pendingOpener.current = opener;
      if (readPresentation() === 'panel') {
        handBackFocus(pendingOpener, contentRef);
      }
    };
  }, [isOpen, contentRef]);
  return () => handBackFocus(pendingOpener, contentRef);
}

/** @sideEffect Returns pending focus while it still belongs to the closed panel. */
function handBackFocus(
  pendingOpener: RefObject<Element | undefined>,
  contentRef: RefObject<HTMLDivElement | null>
): void {
  const opener = pendingOpener.current;
  pendingOpener.current = undefined;
  if (opener instanceof HTMLElement && opener.isConnected && checkIsFocusInPanel(contentRef)) {
    opener.focus({preventScroll: true});
  }
}

/**
 * Whether focus is still the panel's to hand back: inside it, or lost to the page's body as the panel
 * left. Focus the reader moved on into the page stays where they put it.
 */
function checkIsFocusInPanel(contentRef: RefObject<HTMLDivElement | null>): boolean {
  const active = document.activeElement;
  const content = contentRef.current;
  const root = content?.parentElement;
  return (
    active === null ||
    active === document.body ||
    content?.contains(active) === true ||
    (root?.getAttribute('role') === 'dialog' && root.contains(active))
  );
}
