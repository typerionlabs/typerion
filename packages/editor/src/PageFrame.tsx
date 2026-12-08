import {
  Button,
  checkGlyph,
  chooseTheme,
  computeThemeToggleLabel,
  Icon,
  IconButton,
  Menu,
  MenuItem,
  RadioMenuSection,
  MenuSeparator,
  MenuTrigger,
  moreVerticalGlyph,
  ThemeToggle,
  themeDarkGlyph,
  themeLightGlyph,
  useIntentPreparation,
  useShownTheme
} from '@typerionlabs/ui';
import type {RadioMenuSectionProps} from '@typerionlabs/ui';
import {useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode, RefObject} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {MODE_OPTIONS, ModeSwitch} from '#/ModeSwitch.tsx';
import {ShellContext} from '#/shellContext.ts';
import {SidebarBrand} from '#/SidebarBrand.tsx';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import type {NotebookMode, PageAction, PageFrameProps, PageModes} from '#/types/chrome.ts';
import {css, cva, cx} from '#styled-system/css/index.js';
import {pageBody} from '#styled-system/recipes/index.js';

const WIDE_ACTION_COUNT = 4;
const NO_ACTIONS: readonly PageAction[] = [];

/** What can hold keyboard focus in a page's bar. */
const BAR_CONTROL = '[data-page-bar] :is(button, a[href], input, [tabindex])';

type Fold = 'none' | 'normal' | 'wide';

type MenuSelection = Parameters<NonNullable<RadioMenuSectionProps<object>['onSelectionChange']>>[0];

/** The page's sole main landmark, with its own sticky bar and editable heading. */
export function PageFrame({homeHref, ...props}: PageFrameProps) {
  if (homeHref !== undefined) {
    return <FrameLayout {...props} homeHref={homeHref} pathname={homeHref} shell="alone" />;
  }
  return <AppPageFrame {...props} />;
}

function AppPageFrame(props: PageFrameProps) {
  const {host} = useApp();
  const pathname = host.usePathname();
  const shell = useContext(ShellContext) !== undefined ? 'in-shell' : 'alone';
  useEffect(() => {
    host.onPageTitleChange?.(props.title);
  }, [host, props.title]);
  return (
    <FrameLayout
      {...props}
      homeHref={host.paths.home}
      pathname={pathname}
      shell={shell}
      appAction={host.slots?.appAction}
    />
  );
}

function FrameLayout({
  title,
  barTitle: titleVisibility = 'visible',
  titleMenu,
  status,
  heading,
  modes,
  actions = NO_ACTIONS,
  primary,
  beside,
  footer,
  children,
  homeHref,
  headerLinks,
  lockup,
  pathname,
  shell,
  appAction
}: PageFrameProps & {
  homeHref: string;
  pathname: string;
  shell: 'alone' | 'in-shell';
  appAction?: PageAction;
}) {
  const barRef = useBarFocusHandoff();
  const controls = listControls(actions, primary);
  const fold = computeFold(controls, appAction, modes);
  return (
    <main className={frame} data-has-footer={footer !== undefined}>
      <header ref={barRef} className={bar} data-page-bar>
        <BarStart
          title={title}
          barTitle={titleVisibility}
          titleMenu={titleMenu}
          status={status}
          shell={shell}
          homeHref={homeHref}
          lockup={lockup}
        />
        <div className={barEnd({fold: 'none'})}>{headerLinks}</div>
        <BarControls actions={actions} modes={modes} primary={primary} appAction={appAction} fold={fold} />
        {fold !== 'none' && (
          <BarOverflow
            key={pathname}
            actions={controls}
            modes={modes}
            appAction={appAction}
            barRef={barRef}
            fold={fold}
          />
        )}
      </header>
      <BesidePage beside={beside}>
        <FrameBody heading={heading} footer={footer} modes={modes}>
          {children}
        </FrameBody>
      </BesidePage>
    </main>
  );
}

function FrameBody({
  heading,
  footer,
  children,
  modes
}: Pick<PageFrameProps, 'heading' | 'footer' | 'children' | 'modes'>) {
  return (
    <div className={cx(pageBody(), body)} data-mode={modes?.layout ?? modes?.mode}>
      {heading !== undefined && <div className={opening}>{heading}</div>}
      {children}
      {footer}
    </div>
  );
}

function BarControls({
  actions,
  modes,
  primary,
  appAction,
  fold
}: {
  actions: readonly PageAction[];
  modes: PageModes | undefined;
  primary: PageAction | undefined;
  appAction: PageAction | undefined;
  fold: Fold;
}) {
  return (
    <>
      <div className={barEnd({fold})}>
        {actions.map(action => (
          <ActionButton key={action.id} action={action} emphasis="secondary" />
        ))}
      </div>
      <div
        className={`${barEnd({fold})} ${controlGroups}`}
        data-has-tools={actions.length > 0 ? '' : undefined}
      >
        {modes !== undefined && (
          <ModeSwitch mode={modes.mode} onModeChange={modes.onModeChange} isDisabled={modes.isDisabled} />
        )}
        <div className={barEnd({fold: 'none'})}>
          {primary !== undefined && <ActionButton action={primary} emphasis="primary" />}
          {appAction !== undefined && <ActionButton action={appAction} emphasis="secondary" />}
          <ThemeToggle />
        </div>
      </div>
    </>
  );
}

/** The bar's start: the way home, then what names the page and how its saves stand. */
function BarStart({
  title,
  barTitle: titleVisibility,
  titleMenu,
  status,
  shell,
  homeHref,
  lockup
}: Pick<PageFrameProps, 'title' | 'barTitle' | 'titleMenu' | 'status' | 'lockup'> & {
  shell: 'in-shell' | 'alone';
  homeHref: string;
}) {
  if (shell === 'alone') {
    return (
      <div className={barStart}>
        <BarName titleMenu={titleMenu} status={status} />
        {titleMenu === undefined && <SidebarBrand home={homeHref} lockup={lockup} />}
      </div>
    );
  }
  return (
    <div className={barStart} data-bar-title={titleVisibility}>
      <SidebarToggle />
      <BarName titleMenu={titleMenu} status={status} />
      {titleMenu === undefined && (
        <BarTitle title={title} titleVisibility={titleVisibility} homeHref={homeHref} lockup={lockup} />
      )}
    </div>
  );
}

/** What names a page without a title menu: its plain title, or below the drawer breakpoint its lockup. */
function BarTitle({
  title,
  titleVisibility,
  homeHref,
  lockup
}: Pick<PageFrameProps, 'title' | 'lockup'> & {
  titleVisibility: PageFrameProps['barTitle'];
  homeHref: string;
}) {
  const chrome = useContext(ShellContext);
  if (titleVisibility === 'brand') {
    return (
      <span className={barBrand} data-drawer-open={chrome?.isDrawerOpen || undefined}>
        <SidebarBrand home={homeHref} lockup={lockup} />
      </span>
    );
  }
  if (titleVisibility === 'hidden') {
    return undefined;
  }
  return <span className={barTitle}>{title}</span>;
}

/**
 * A title menu and how the page's saves stand, in a row of their own, so the title's least width is
 * measured against the room the two share.
 */
function BarName({titleMenu, status}: Pick<PageFrameProps, 'titleMenu' | 'status'>) {
  if (titleMenu === undefined) {
    return status;
  }
  return (
    <div className={barName}>
      {titleMenu}
      {status}
    </div>
  );
}

/** The page's body, with what docks beside it in a row under the bar when there is something. */
function BesidePage({beside, children}: {beside: ReactNode; children: ReactNode}) {
  if (beside === undefined) {
    return children;
  }
  return (
    <div className={besideRow}>
      <div className={besideColumn}>{children}</div>
      {beside}
    </div>
  );
}

function ActionButton({action, emphasis}: {action: PageAction; emphasis: 'primary' | 'secondary'}) {
  const intent = useIntentPreparation(action.isDisabled === true ? undefined : action.onPrepare, 'first');
  const props = {
    ...intent,
    isDisabled: action.isDisabled,
    isPending: action.isPending,
    glyphTone: action.glyphTone,
    onPress: ({target}: {readonly target: Element}) => action.onAction(readAnchor(target)),
    variant: emphasis,
    'aria-haspopup': action.menu === undefined ? undefined : 'menu',
    'aria-expanded': action.menu?.isOpen ?? action.isExpanded,
    'aria-pressed': action.isPressed,
    'data-selected': action.isExpanded ? true : undefined
  } as const;
  if (action.shape === 'icon' && action.glyph !== undefined) {
    return <IconButton {...props} glyph={action.glyph} label={action.label} shortcut={action.shortcut} />;
  }
  return (
    <Button {...props}>
      {action.glyph !== undefined && <Icon glyph={action.glyph} size="label" />}
      {action.label}
    </Button>
  );
}

/**
 * A narrow bar's ⋮, which holds its end: Edit and Preview as a choice that marks the current one, each
 * action, the theme, then the app's own action.
 */
function BarOverflow({
  actions,
  modes,
  appAction,
  barRef,
  fold
}: {
  actions: readonly PageAction[];
  modes: PageModes | undefined;
  appAction: PageAction | undefined;
  barRef: RefObject<HTMLElement | null>;
  fold: Fold;
}) {
  const overflowRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef(actions);
  const deferredRef = useRef<number | undefined>(undefined);
  const [isOpen, setIsOpen] = useState(false);
  const shownTheme = useShownTheme();
  const isCopyConfirmed = actions.some(action => action.copyConfirmation?.isCopied);
  // A pending bar is replaced, so an open menu cannot survive its handoff.
  const isUnavailable =
    modes?.isDisabled === true &&
    actions.every(action => action.isDisabled === true || action.isPending === true);
  useLayoutEffect(() => {
    actionsRef.current = actions;
  });
  useLayoutEffect(() => () => window.cancelAnimationFrame(deferredRef.current ?? 0), []);
  useEffect(() => {
    const bar = barRef.current;
    if (bar === null) {
      return;
    }
    const observer = new ResizeObserver(() => {
      if (overflowRef.current?.getClientRects().length === 0) {
        window.cancelAnimationFrame(deferredRef.current ?? 0);
        setIsOpen(false);
      }
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, [barRef]);

  // Let the menu restore its trigger's focus before an operation opens another focus scope.
  const defer = (act: () => void): void => {
    setIsOpen(false);
    window.cancelAnimationFrame(deferredRef.current ?? 0);
    deferredRef.current = window.requestAnimationFrame(() => {
      deferredRef.current = window.requestAnimationFrame(act);
    });
  };
  return (
    <div ref={overflowRef} className={overflow({fold})}>
      <MenuTrigger
        isOpen={isOpen}
        onOpenChange={isOpen => {
          if (isOpen) {
            for (const action of actions) {
              action.copyConfirmation?.clear();
            }
          }
          setIsOpen(isOpen);
        }}
      >
        <IconButton
          glyph={isCopyConfirmed ? checkGlyph : moreVerticalGlyph}
          label="More actions"
          variant="quiet"
          isDisabled={isUnavailable}
        />
        <Menu placement="bottom end" aria-label="More actions" autoFocus="first">
          {modes !== undefined && (
            <>
              <RadioMenuSection
                aria-label="Mode"
                selectedKeys={[modes.mode]}
                disallowEmptySelection
                onSelectionChange={keys => {
                  const mode = readChosenMode(keys);
                  if (mode !== undefined && mode !== modes.mode) {
                    defer(() => modes.onModeChange(mode));
                  }
                }}
              >
                {MODE_OPTIONS.map(option => (
                  <MenuItem key={option.id} id={option.id} icon={option.icon} isDisabled={modes.isDisabled}>
                    {option.label}
                  </MenuItem>
                ))}
              </RadioMenuSection>
              <MenuSeparator />
            </>
          )}
          {actions.map(action => (
            <MenuItem
              key={action.id}
              id={`page:${action.id}`}
              icon={action.glyph}
              lead="icon-room"
              isDisabled={action.isDisabled === true || action.isPending === true}
              onFocus={action.onPrepare}
              onHoverStart={action.onPrepare}
              onPressStart={action.onPrepare}
              onAction={() =>
                defer(() => {
                  const current = actionsRef.current.find(candidate => candidate.id === action.id);
                  if (current !== undefined && current.isDisabled !== true && current.isPending !== true) {
                    current.onAction(readAnchor(overflowRef.current?.querySelector('button')));
                  }
                })
              }
            >
              {action.label}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem
            id="theme"
            icon={shownTheme === 'light' ? themeDarkGlyph : themeLightGlyph}
            onAction={() => defer(() => chooseTheme(shownTheme === 'light' ? 'dark' : 'light'))}
          >
            {computeThemeToggleLabel(shownTheme)}
          </MenuItem>
          {appAction !== undefined && (
            <MenuItem
              id="app"
              icon={appAction.glyph}
              lead="icon-room"
              isDisabled={appAction.isDisabled === true || appAction.isPending === true}
              onFocus={appAction.onPrepare}
              onHoverStart={appAction.onPrepare}
              onPressStart={appAction.onPrepare}
              onAction={() =>
                defer(() => appAction.onAction(readAnchor(overflowRef.current?.querySelector('button'))))
              }
            >
              {appAction.label}
            </MenuItem>
          )}
        </Menu>
      </MenuTrigger>
    </div>
  );
}

/**
 * A page's bar replaces the one before it, as a loaded page replaces its pending one. Focus on a
 * control in the old bar moves to the same control in the new one, rather than falling to the body.
 * @sideEffect Listens for focus in the bar, and focuses the new bar's counterpart once it goes.
 */
function useBarFocusHandoff(): RefObject<HTMLElement | null> {
  const barRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = barRef.current;
    return bar === null ? undefined : watchBarFocus(bar);
  }, []);
  return barRef;
}

/**
 * How the bar's end folds into its ⋮, counting the app's action as one of the page's. A lone theme toggle
 * never does, as a menu of one isn't worth a press.
 */
function computeFold(
  controls: readonly PageAction[],
  appAction: PageAction | undefined,
  modes: PageModes | undefined
): Fold {
  const actionCount = controls.length + (appAction === undefined ? 0 : 1);
  if (actionCount === 0 && modes === undefined) {
    return 'none';
  }
  return actionCount + (modes?.hiddenActionCount ?? 0) >= WIDE_ACTION_COUNT ? 'wide' : 'normal';
}

/** The page's actions, then its primary action, in the order a folded bar's ⋮ lists them. */
function listControls(
  actions: readonly PageAction[],
  primary: PageAction | undefined
): readonly PageAction[] {
  return primary === undefined ? actions : [...actions, primary];
}

/** The mode a menu's choice picked, from React Aria's selection. */
function readChosenMode(keys: MenuSelection): NotebookMode | undefined {
  if (keys === 'all') {
    return undefined;
  }
  return MODE_OPTIONS.find(option => keys.has(option.id))?.id;
}

/**
 * Follows which of the bar's controls has focus, and hands that focus on when the bar goes.
 * @sideEffect Listens for focus in `bar`, and answers how to stop and hand off.
 */
function watchBarFocus(bar: HTMLElement): () => void {
  const active = document.activeElement;
  // The control itself, not its name, since a control such as the sidebar toggle renames itself in focus.
  const focus = {control: active instanceof HTMLElement && bar.contains(active) ? active : undefined};
  const onFocusIn = ({target}: FocusEvent): void => {
    focus.control = target instanceof HTMLElement ? target : undefined;
  };
  // A control blurs as React removes it, still attached, or as its bar is hidden for the one replacing
  // it. Only a blur that leaves it attached and shown ends focus.
  const onFocusOut = ({target}: FocusEvent): void => {
    queueMicrotask(() => {
      if (
        target instanceof Element &&
        target.isConnected &&
        target.getClientRects().length > 0 &&
        !bar.contains(document.activeElement)
      ) {
        focus.control = undefined;
      }
    });
  };
  bar.addEventListener('focusin', onFocusIn);
  bar.addEventListener('focusout', onFocusOut);
  return () => {
    bar.removeEventListener('focusin', onFocusIn);
    bar.removeEventListener('focusout', onFocusOut);
    if (focus.control !== undefined) {
      const name = readControlName(focus.control);
      queueMicrotask(() => handOffBarFocus(name, 'first'));
    }
  };
}

/**
 * Focuses the shown bar control named `name` when focus has been lost, trying again a frame later for a
 * bar that isn't shown yet.
 * @sideEffect Moves focus.
 */
function handOffBarFocus(name: string, attempt: 'first' | 'last'): void {
  if (!checkIsFocusLost()) {
    return;
  }
  const counterpart = [...document.querySelectorAll<HTMLElement>(BAR_CONTROL)].find(
    control => readControlName(control) === name && control.getClientRects().length > 0
  );
  if (counterpart !== undefined) {
    counterpart.focus({preventScroll: true});
    return;
  }
  if (attempt === 'first') {
    requestAnimationFrame(() => handOffBarFocus(name, 'last'));
  }
}

/** Focus on the body, or on an element removed or hidden, is focus a keyboard user has lost. */
function checkIsFocusLost(): boolean {
  const active = document.activeElement;
  return (
    active === null || active === document.body || !active.isConnected || active.getClientRects().length === 0
  );
}

/** What a control reads as, which the same control in another page's bar shares. */
function readControlName(control: HTMLElement): string {
  return control.getAttribute('aria-label') ?? control.textContent;
}

/** The control an action's menu anchors to, which a pressed action always has. */
function readAnchor(control: Element | null | undefined): HTMLElement {
  if (!(control instanceof HTMLElement)) {
    throw new Error('A page action was pressed without a control to anchor to.');
  }
  return control;
}

const frame = css({
  minWidth: 'none',
  '&[data-has-footer="true"]': {
    minHeight: 'fullHeight',
    display: 'flex',
    flexDirection: 'column',
    '& > .ty-page-body': {
      flex: '1',
      paddingBlockEnd: 'page',
      '& > footer': {marginBlockStart: 'auto', flexShrink: '0'}
    }
  }
});
const body = css({'&[data-mode=read]': {gap: 'notebook'}});
const besideRow = css({display: 'flex', alignItems: 'flex-start'});
const besideColumn = css({flex: '1', minWidth: 'none'});
const bar = css({
  position: 'sticky',
  top: 'none',
  zIndex: 'bar',
  boxSizing: 'border-box',
  display: 'flex',
  alignItems: 'center',
  gap: 'pageBar.gap',
  minHeight: 'pageBar',
  paddingInline: 'pageBar.inline',
  paddingBlock: 'pageBar.block',
  backgroundColor: 'page',
  borderBlockEndWidth: 'control',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'border',
  containerName: 'pageBar',
  containerType: 'inline-size'
});
/**
 * The bar's start clips what cannot fit beside its end. Its padding keeps the first control's focus
 * ring and the inset sidebar toggle inside that clip.
 */
const barStart = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'pageBar.gap',
  flex: '1 1 auto',
  minWidth: 'none',
  overflowX: 'clip',
  paddingInline: 'calc(token(borderWidths.focusRing) + token(spacing.focusRing.offset))',
  marginInline: 'calc(-1 * (token(borderWidths.focusRing) + token(spacing.focusRing.offset)))',
  paddingInlineStart: 'pageBar.inline',
  marginInlineStart: '-pageBar.inline',
  // Spaced as the sidebar's brand row, so the bar's lockup sits exactly where the drawer's does.
  '&[data-bar-title=brand]': {gap: 'sidebar.gap'}
});
const barName = css({
  anchorScope: '--save-status-word, --save-status-start',
  containerName: 'pageName',
  containerType: 'inline-size',
  display: 'flex',
  alignItems: 'center',
  gap: 'none',
  flex: '1 1 0',
  minWidth: 'none',
  // Keep its room while the title menu reports, so the bar never moves and two statuses never run together.
  '&:has([data-has-result]:not([data-copy-confirmed])) > [data-save-state]': {visibility: 'hidden'}
});
const barTitle = css({overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'text'});
const barBrand = css({
  display: 'flex',
  flex: 'none',
  '&[data-drawer-open]': {visibility: 'hidden'},
  sidebar: {display: 'none'},
  ':root[data-sidebar-drawer] &': {visibility: 'hidden'}
});
/** A bar whose save failed, whose end folds sooner so the failure's short form keeps its room. */
const FAILED_BAR = '[data-page-bar]:has([data-save-state="failed"]) &';

const controlGroups = css({
  gap: 'pageBar.groupGap',
  '&[data-has-tools]': {marginInlineStart: 'pageBar.gap'}
});

const barEnd = cva({
  base: {
    display: 'flex',
    alignItems: 'center',
    gap: 'pageBar.gap',
    flex: 'none',
    '&:empty': {display: 'none'}
  },
  variants: {
    fold: {
      none: {},
      normal: {
        '@pageBar/pageEndDown': {display: 'none'},
        [FAILED_BAR]: {'@pageBar/pageEndFailedDown': {display: 'none'}}
      },
      wide: {
        '@pageBar/pageEndWideDown': {display: 'none'},
        [FAILED_BAR]: {'@pageBar/pageEndFailedWideDown': {display: 'none'}}
      }
    }
  }
});
const overflow = cva({
  base: {display: 'none', flex: 'none'},
  variants: {
    fold: {
      none: {},
      normal: {
        '@pageBar/pageEndDown': {display: 'flex'},
        [FAILED_BAR]: {'@pageBar/pageEndFailedDown': {display: 'flex'}}
      },
      wide: {
        '@pageBar/pageEndWideDown': {display: 'flex'},
        [FAILED_BAR]: {'@pageBar/pageEndFailedWideDown': {display: 'flex'}}
      }
    }
  }
});

/** The page's opening, its title and whatever the page sets under it. */
const opening = css({display: 'flex', flexDirection: 'column', gap: 'hero.gap'});
