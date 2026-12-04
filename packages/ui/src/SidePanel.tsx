import {useEffectEvent, useId, useLayoutEffect, useRef} from 'react';
import type {KeyboardEvent, ReactNode, Ref, RefObject} from 'react';

import {breakpoints} from '#/breakpoints.ts';
import {closeGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {useMediaQuery} from '#/lib/mediaQuery.ts';
import {Sheet} from '#/Sheet.tsx';
import {sidePanel} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type SidePanelProps = {
  /** The panel's heading, which also names it. */
  title: string;
  /** Custom heading content, such as a back control. `title` still names the panel. */
  heading?: ReactNode;
  isOpen: boolean;
  onClose: () => void;
  /** Runs after the panel or its phone sheet leaves, following focus return. */
  onExited?: () => void;
  /** Buttons that act on the whole panel, beside its heading. */
  actions?: ReactNode;
  children: ReactNode;
};

/*
 * Constants.
 */

const CLOSE_LABEL = 'Close panel';

/** Windows too narrow to leave a readable column beside a covering panel. */
const SHEET_QUERY = `(width < ${breakpoints.panelSheet})`;

/*
 * Components.
 */

/**
 * A labeled region that pushes or covers the page. Its heading takes focus so Tab reaches Close even
 * while the content loads. Escape closes it, Tab carries on into the page, and focus returns to its
 * opener unless the reader moved on. Below the sheet breakpoint it uses the sheet's modal focus.
 */
export function SidePanel({title, heading, isOpen, onClose, onExited, actions, children}: SidePanelProps) {
  const isSheet = useIsSidePanelSheet();
  const headingId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useHandBackFocus(isOpen, contentRef, isSheet ? 'sheet' : 'panel');
  const notifyExit = useEffectEvent(() => onExited?.());
  const wasOpen = useRef(isOpen);
  useLayoutEffect(() => {
    const justClosed = wasOpen.current && !isOpen;
    wasOpen.current = isOpen;
    if (justClosed && !isSheet) {
      notifyExit();
    }
  }, [isOpen, isSheet]);
  useLayoutEffect(() => {
    if (isOpen && !isSheet) {
      document.getElementById(headingId)?.focus({preventScroll: true});
    }
  }, [headingId, isOpen, isSheet]);
  const content = (
    <PanelContent
      title={title}
      heading={heading}
      headingId={headingId}
      contentRef={contentRef}
      actions={actions}
      onClose={onClose}
    >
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
        onExited={() => {
          restoreFocus();
          onExited?.();
        }}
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
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      onClose();
    }
  };
  return (
    <div className={classes.slot}>
      <section className={classes.panel} aria-labelledby={headingId} onKeyDown={closeOnEscape}>
        {children}
      </section>
    </div>
  );
}

function PanelContent({
  title,
  headingId,
  heading,
  contentRef,
  actions,
  onClose,
  children
}: {
  title: string;
  heading: ReactNode;
  headingId: string;
  contentRef: Ref<HTMLDivElement>;
  actions: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const classes = sidePanel();
  return (
    <div ref={contentRef} className={classes.content}>
      <div className={classes.header} data-panel-header>
        <h2 id={headingId} aria-label={title} className={classes.heading} tabIndex={-1}>
          {heading ?? title}
        </h2>
        {actions !== undefined && <div className={classes.actions}>{actions}</div>}
        <IconButton glyph={closeGlyph} label={CLOSE_LABEL} onPress={onClose} />
      </div>
      <div className={classes.body}>{children}</div>
    </div>
  );
}

/*
 * Hooks.
 */

/**
 * Whether a side panel is a sheet over the window. The sidebar affects covering, never this breakpoint.
 * Server renders read `false`, matching the panel's initial presentation.
 */
export function useIsSidePanelSheet(): boolean {
  return useMediaQuery(SHEET_QUERY);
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

/*
 * Helpers.
 */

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
