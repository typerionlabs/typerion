import {css, cva} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** Center the toggle over the action glyphs, including its larger touch target. */
const TOGGLE_POSITION = {
  paddingInlineStart:
    'calc(token(spacing.sidebar) + token(spacing.row.inline) + (token(sizes.icon) - token(sizes.control.md)) / 2)',
  _pointerCoarse: {
    paddingInlineStart:
      'calc(token(spacing.sidebar) + token(spacing.row.inline) + (token(sizes.icon) - token(sizes.touchTarget)) / 2)'
  }
} as const;

/*
 * Styles.
 */

const brandRow = css({
  ...TOGGLE_POSITION,
  display: 'flex',
  alignItems: 'center',
  boxSizing: 'border-box',
  minHeight: 'pageBar',
  marginBlockStart: '-sidebar',
  paddingBlock: 'pageBar.block',
  marginInlineStart: '-sidebar',
  borderBlockEndWidth: 'control',
  borderBlockEndStyle: 'solid',
  borderBlockEndColor: 'transparent',
  gap: 'sidebar.gap',
  '& button': {
    color: 'text.muted',
    _nativeHover: {color: 'text'},
    _focusVisible: {color: 'text'},
    _highContrast: {color: 'text'}
  }
});
const pageToggle = css({
  ...TOGGLE_POSITION,
  display: 'inline-flex',
  flex: 'none',
  marginInlineStart: '-pageBar.inline',
  _sidebarOpen: {sidebar: {display: 'none'}},
  ':root[data-sidebar-peek] &': {sidebar: {visibility: 'hidden'}}
});
const brandLink = css({
  display: 'flex',
  '& > :is(a, span)': {
    display: 'inline-flex',
    alignItems: 'center',
    color: 'text',
    textDecoration: 'none',
    _pointerCoarse: {minHeight: 'touchTarget'}
  },
  '& > a': {
    _hover: {
      '& [role="img"] > span': {
        textDecoration: 'underline',
        textUnderlineOffset: '{spacing.underlineOffset}'
      }
    }
  }
});
const actions = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'sidebar.rowGap',
  '& :is(button, [data-native-control], [data-pending-action])': {
    justifyContent: 'flex-start',
    gap: 'row.gap',
    fontSize: 'row',
    fontWeight: 'inherit',
    lineHeight: 'body',
    paddingBlock: 'row.block',
    paddingInline: 'row.inline',
    borderStyle: 'none',
    borderRadius: 'row',
    '&[data-pending-action]': {
      display: 'flex',
      alignItems: 'center',
      _pointerCoarse: {minHeight: 'touchTarget'}
    },
    '& svg': {width: 'icon', height: 'icon'}
  }
});
const routes = css({display: 'flex', flexDirection: 'column', gap: 'row.gap'});
const routeLink = css({
  '& > a': {display: 'flex', alignItems: 'center', gap: 'row.gap', _pointerCoarse: {minHeight: 'touchTarget'}}
});
const corner = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'sidebar.gap',
  marginTop: 'auto'
});
/** An app's own corner content sits at the end. */
const appCorner = css({justifyContent: 'flex-end'});
/** The Settings gear sits at the start, where an editor's gear does. */
const settingsCorner = css({justifyContent: 'flex-start'});
const notebooksSection = css({minHeight: 'none', flex: '1', overflowY: 'auto'});
/** An optional info control sets the heading row's height before its group is known. */
const headingLayout = {
  display: 'flex',
  alignItems: 'center',
  minHeight: 'calc(token(sizes.control.sm) + 2 * token(spacing.row.headingTop))',
  paddingBlock: 'row.headingTop',
  fontSize: 'row.heading',
  fontWeight: 'current',
  color: 'text.muted'
} as const;
const listHeading = css(headingLayout);
const rows = css({display: 'flex', flexDirection: 'column', gap: 'sidebar.rowGap'});
const emptyRow = css({
  pointerEvents: 'none',
  '& > span[data-pending-title]': {color: 'text.muted'}
});
const row = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  alignItems: 'center',
  gap: 'row.gap',
  paddingInlineEnd: 'sidebar.rowEnd',
  fontSize: 'row',
  borderRadius: 'row',
  paddingInlineStart: 'row.inline',
  _pointerCoarse: {
    paddingInlineEnd: 'calc((token(sizes.touchTarget) - token(sizes.control.sm)) / 2)'
  },
  '& > span button': {color: 'text.muted', _highContrast: {color: 'text'}},
  _nativeHover: {bgGradient: 'hoverTint', '& > span button': {color: 'text'}},
  '&:has([data-focus-visible], [aria-expanded="true"])': {'& > span button': {color: 'text'}},
  '&:has(> a[data-pressed])': {bgGradient: 'pressedTint'},
  '&[data-current="true"]': {
    bgGradient: 'activeTint',
    _nativeHover: {
      bgGradient: 'activeHoverTint',
      _highContrast: {
        backgroundColor: 'accent',
        // System highlight text must not get a canvas-colored plate.
        '& > a': {color: 'onAccent', forcedColorAdjust: 'none', _visited: {color: 'onAccent'}},
        '& button, & [role="status"]': {color: 'onAccent', forcedColorAdjust: 'none'}
      }
    },
    _highContrast: {
      outlineWidth: 'control',
      outlineStyle: 'solid',
      outlineColor: 'text',
      outlineOffset: 'sidebar.focusRing'
    }
  },
  '& > :is(a, [data-pending-title])': {
    display: 'block',
    minWidth: 'none',
    paddingBlock: 'row.block',
    cursor: 'default',
    color: 'text',
    textDecoration: 'none',
    _visited: {color: 'text'},
    _hover: {textDecoration: 'none'},
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    _pointerCoarse: {alignContent: 'center', minHeight: 'touchTarget'}
  }
});
const groupHeading = css({
  ...headingLayout,
  gap: 'row.gap',
  paddingInline: 'row.inline',
  _pointerCoarse: {minHeight: 'touchTarget'},
  alignItems: 'baseline'
});
const groupGlyph = css({
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'baseline',
  justifyContent: 'center',
  flexShrink: '0',
  width: 'icon',
  height: 'icon',
  '& svg': {width: 'icon', height: 'icon'},
  '& > span': {position: 'absolute'}
});
const groupFailureTrigger = css({
  padding: 'none',
  minWidth: 'icon',
  width: 'icon',
  height: 'icon',
  color: 'text.muted',
  // The touch target overflows the icon's box around its centre and takes no baseline of its own, so the
  // heading's height and its label stay where they are when the icon becomes a failure button.
  _pointerCoarse: {
    alignSelf: 'center',
    margin: 'calc((token(sizes.icon) - token(sizes.touchTarget)) / 2)',
    minWidth: 'touchTarget',
    width: 'touchTarget',
    height: 'touchTarget'
  }
});
const groupRow = css({
  position: 'relative',
  '& > a': {gridArea: '1 / 1'},
  '& > span:last-child, & > span:last-child button, & > button:last-child': {gridArea: '1 / 2'},
  '@media (hover: none)': {
    gridTemplateColumns: 'token(sizes.radio.dot) minmax(0, 1fr) auto',
    '& > a': {gridArea: '1 / 2'},
    '& > span:last-child, & > span:last-child button, & > button:last-child': {gridArea: '1 / 3'}
  },
  '@media (hover: hover) and (pointer: fine)': {
    // A tooltip's `display: contents` ignores wrapper opacity, so its painted button hides too.
    // Opacity keeps the idle control focusable for Escape restoration.
    '& > span:last-child:not([data-has-result])': {opacity: 'hidden'},
    // Native :focus-visible can match restored pointer focus; hydrated controls own their modality.
    '&:hover > span:last-child, &:has([data-focus-visible], button:not([data-rac]):focus-visible) > span:last-child, &:has([aria-expanded="true"]) > span:last-child':
      {opacity: 'visible'},
    '&:not(:hover, :has([data-focus-visible], button:not([data-rac]):focus-visible), :has([aria-expanded="true"])) > span:last-child:not([data-has-result]) button':
      {opacity: 'hidden'},
    '&:hover [data-tone], &:has([data-focus-visible], button:not([data-rac]):focus-visible) [data-tone], &:has([aria-expanded="true"]) [data-tone], &:has([data-has-result]) [data-tone]':
      {
        visibility: 'hidden'
      }
  }
});
const statusDot = cva({
  base: {
    gridArea: '1 / 2',
    width: 'control.sm',
    height: 'control.sm',
    display: 'grid',
    placeItems: 'center',
    pointerEvents: 'none',
    '@media (hover: none)': {gridArea: '1 / 1', width: 'radio.dot'}
  },
  variants: {
    tone: {
      accent: {color: 'accent'},
      warning: {color: 'warning'},
      muted: {color: 'text.muted'}
    }
  }
});
const screenReaderOnly = css({srOnly: true});
const problem = css({fontSize: 'hint', color: 'danger'});

export {
  brandRow,
  brandLink,
  pageToggle,
  actions,
  routes,
  routeLink,
  corner,
  appCorner,
  settingsCorner,
  notebooksSection,
  listHeading,
  rows,
  emptyRow,
  row,
  groupHeading,
  groupGlyph,
  groupFailureTrigger,
  groupRow,
  statusDot,
  screenReaderOnly,
  problem
};
