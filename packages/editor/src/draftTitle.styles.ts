import {css} from '#styled-system/css/index.js';

/**
 * The title's place in the bar, whatever a host wraps its button in, so the title is the one that gives
 * way in the bar's row.
 */
const titleSlot = css({
  display: 'flex',
  alignItems: 'center',
  // Shrinking shares a shortfall by weight, and any share at all folds the save status's words. This
  // weight leaves the status less than a layout unit, a sixty-fourth of a pixel, while the title has
  // room to give.
  flexShrink: 1000000,
  // The least text the title keeps, with its ⌄, the button's padding and edges: about seven letters, as a
  // settled status gives way whole before the title goes under them.
  minWidth:
    'calc(token(sizes.titleMin) + token(spacing.pageBar.titleGap) + 2 * token(sizes.icon) / 3 + 2 * token(spacing.row.inline) + 2 * token(borderWidths.control))',
  // A failure never goes, so on a bar too narrow for both the title goes down to a letter and its
  // ellipsis, leaving the folded failure its room.
  '[data-page-bar]:has([data-save-state="failed"]) &': {
    minWidth:
      'max(calc(token(sizes.titleMin.folded) + token(spacing.pageBar.titleGap) + 2 * token(sizes.icon) / 3 + 2 * token(spacing.row.inline) + 2 * token(borderWidths.control)), min(calc(token(sizes.titleMin) + token(spacing.pageBar.titleGap) + 2 * token(sizes.icon) / 3 + 2 * token(spacing.row.inline) + 2 * token(borderWidths.control)), calc(100% - token(sizes.saveStatusShort) - token(spacing.pageBar.gap))))'
  },
  '& > *': {flexGrow: '1'}
});

const titleButton = css({
  flexGrow: '1',
  gap: 'pageBar.titleGap',
  paddingInline: 'row.inline',
  // The chevron's empty right third counts toward the visible padding.
  paddingInlineEnd: 'calc(token(spacing.row.inline) - token(sizes.icon) / 3)',
  fontFamily: 'body',
  fontSize: 'pageTitle',
  fontWeight: 'pageTitle',
  color: 'text',
  '&[data-pending-title-menu]': {
    opacity: 'inherit',
    '&:not(:has([data-pending-title]:not(:empty)))': {visibility: 'hidden'}
  },
  _pointerCoarse: {minHeight: 'touchTarget'}
});
const titleChevron = css({color: 'text.muted', flexShrink: '0'});

/** Shared geometry for the title menu and its noninteractive opening form. */
export const draftTitle = {slot: titleSlot, button: titleButton, chevron: titleChevron};
