import {
  BrandMark,
  Button,
  chooseTheme,
  computeThemeToggleLabel,
  Icon,
  IconButton,
  Link,
  Menu,
  MenuItem,
  MenuSection,
  MenuSeparator,
  MenuTrigger,
  moreVerticalGlyph,
  PendingLabel,
  ThemeToggle,
  themeDarkGlyph,
  themeLightGlyph,
  useIntentPreparation,
  useShownTheme
} from '@typerionlabs/ui';
import type {MenuSectionProps} from '@typerionlabs/ui';
import {useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode, RefObject} from 'react';

import {useApp} from '#/AppProvider.tsx';
import {MODE_OPTIONS, ModeSwitch} from '#/ModeSwitch.tsx';
import {ShellContext} from '#/shellContext.ts';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import type {NotebookMode, PageAction, PageFrameProps, PageModes} from '#/types/chrome.ts';
import {css, cva} from '#styled-system/css/index.js';

const BRAND_MARK_SIZE = 22;
const WIDE_ACTION_COUNT = 4;
const NO_ACTIONS: readonly PageAction[] = [];

type Fold = 'none' | 'normal' | 'wide';

type MenuSelection = Parameters<NonNullable<MenuSectionProps<object>['onSelectionChange']>>[0];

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
  return <FrameLayout {...props} homeHref={host.paths.home} pathname={pathname} shell={shell} />;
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
  children,
  homeHref,
  pathname,
  shell
}: PageFrameProps & {homeHref: string; pathname: string; shell: 'alone' | 'in-shell'}) {
  const barRef = useRef<HTMLElement>(null);
  const controls = primary === undefined ? actions : [...actions, primary];
  const fold = computeFold(controls.length, modes);
  return (
    <main className={frame}>
      <header ref={barRef} className={bar} data-page-bar>
        <BarStart
          title={title}
          barTitle={titleVisibility}
          titleMenu={titleMenu}
          status={status}
          shell={shell}
          homeHref={homeHref}
        />
        <BarControls actions={actions} modes={modes} primary={primary} fold={fold} />
        {fold !== 'none' && (
          <BarOverflow key={pathname} actions={controls} modes={modes} barRef={barRef} fold={fold} />
        )}
      </header>
      <BesidePage beside={beside}>
        <div className={body}>
          {heading !== undefined && <div className={opening}>{heading}</div>}
          {children}
        </div>
      </BesidePage>
    </main>
  );
}

function BarControls({
  actions,
  modes,
  primary,
  fold
}: {
  actions: readonly PageAction[];
  modes: PageModes | undefined;
  primary: PageAction | undefined;
  fold: Fold;
}) {
  return (
    <>
      <div className={barEnd({fold})}>
        {actions.map(action => (
          <ActionButton key={action.id} action={action} emphasis="secondary" />
        ))}
      </div>
      <div className={barEnd({fold})}>
        {modes !== undefined && (
          <ModeSwitch mode={modes.mode} onModeChange={modes.onModeChange} isDisabled={modes.isDisabled} />
        )}
        {primary !== undefined && <ActionButton action={primary} emphasis="primary" />}
        <ThemeToggle />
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
  homeHref
}: Pick<PageFrameProps, 'title' | 'barTitle' | 'titleMenu' | 'status'> & {
  shell: 'in-shell' | 'alone';
  homeHref: string;
}) {
  if (shell === 'alone') {
    return (
      <div className={barStart}>
        <BarName titleMenu={titleMenu} status={status} />
        {titleMenu === undefined && (
          <div className={wordmark}>
            <Link href={homeHref}>
              <BrandMark size={BRAND_MARK_SIZE} />
              Typerion
            </Link>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className={barStart}>
      <SidebarToggle placement="page" />
      <BarName titleMenu={titleMenu} status={status} />
      {titleMenu === undefined && titleVisibility !== 'hidden' && <span className={barTitle}>{title}</span>}
    </div>
  );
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
  const intent = useIntentPreparation(action.isDisabled === true ? undefined : action.onPrepare);
  const props = {
    ...intent,
    isDisabled: action.isDisabled,
    isPending: action.isPending,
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
      <PendingLabel isPending={action.isPending === true} placement="trailing">
        {action.label}
      </PendingLabel>
    </Button>
  );
}

/**
 * A narrow bar's ⋮, which holds its end: Edit and Preview as a choice that marks the current one, each
 * action, then the theme.
 */
function BarOverflow({
  actions,
  modes,
  barRef,
  fold
}: {
  actions: readonly PageAction[];
  modes: PageModes | undefined;
  barRef: RefObject<HTMLElement | null>;
  fold: Fold;
}) {
  const overflowRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef(actions);
  const deferredRef = useRef<number | undefined>(undefined);
  const [isOpen, setIsOpen] = useState(false);
  const shownTheme = useShownTheme();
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
      <MenuTrigger isOpen={isOpen} onOpenChange={setIsOpen}>
        <IconButton glyph={moreVerticalGlyph} label="More actions" variant="quiet" />
        <Menu placement="bottom end" aria-label="More actions" autoFocus="first">
          {modes !== undefined && (
            <>
              <MenuSection
                aria-label="Mode"
                selectionMode="single"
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
              </MenuSection>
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
        </Menu>
      </MenuTrigger>
    </div>
  );
}

/**
 * How the bar's end folds into its ⋮. A lone theme toggle never does, as a menu of one isn't worth a press.
 */
function computeFold(actionCount: number, modes: PageModes | undefined): Fold {
  if (actionCount === 0 && modes === undefined) {
    return 'none';
  }
  return actionCount >= WIDE_ACTION_COUNT ? 'wide' : 'normal';
}

/** The mode a menu's choice picked, from React Aria's selection. */
function readChosenMode(keys: MenuSelection): NotebookMode | undefined {
  if (keys === 'all') {
    return undefined;
  }
  return MODE_OPTIONS.find(option => keys.has(option.id))?.id;
}

/** The control an action's menu anchors to, which a pressed action always has. */
function readAnchor(control: Element | null | undefined): HTMLElement {
  if (!(control instanceof HTMLElement)) {
    throw new Error('A page action was pressed without a control to anchor to.');
  }
  return control;
}

const frame = css({minWidth: 'none'});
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
 * The bar's start clips what it can't fit, so nothing in it ever runs under the mode switch or the
 * end. Its padding, a focus ring's reach that its margin takes back, keeps its first control's ring
 * inside the clip.
 */
const barStart = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'pageBar.gap',
  flex: '1 1 auto',
  minWidth: 'none',
  overflowX: 'clip',
  paddingInline: 'calc(token(borderWidths.focusRing) + token(spacing.focusRing.offset))',
  marginInline: 'calc(-1 * (token(borderWidths.focusRing) + token(spacing.focusRing.offset)))'
});
const barName = css({
  anchorScope: '--save-status-word, --save-status-start',
  display: 'flex',
  alignItems: 'center',
  gap: 'none',
  flex: '1 1 0',
  minWidth: 'none',
  // Keep its room while the title menu reports, so the bar never moves and two statuses never run together.
  '&:has([data-has-result]) > [data-save-state]': {visibility: 'hidden'}
});
const barTitle = css({overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'text'});
/** A bar whose save failed, whose end folds sooner so the failure's short form keeps its room. */
const FAILED_BAR = '[data-page-bar]:has([data-save-state="failed"]) &';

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
const wordmark = css({
  '& > a': {
    display: 'flex',
    alignItems: 'center',
    gap: 'pageBar.gap',
    fontFamily: 'heading',
    fontSize: 'pageBrand',
    letterSpacing: 'pageBrand',
    textTransform: 'uppercase',
    color: 'text',
    textDecoration: 'none',
    whiteSpace: 'nowrap'
  }
});
/** The page's column: centered on a wide window, with room above its heading and below its end. */
const body = css({
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  gap: 'page.gap',
  width: 'fill',
  minWidth: 'none',
  maxWidth: 'page.max',
  marginInline: 'auto',
  paddingBlockStart: 'page.top',
  paddingBlockEnd: 'page.bottom',
  paddingInline: 'page',
  narrowDown: {paddingBlockStart: 'page.topNarrow'}
});

/** The page's opening, its title and whatever the page sets under it. */
const opening = css({display: 'flex', flexDirection: 'column', gap: 'hero.gap'});
