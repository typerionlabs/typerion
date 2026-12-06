import {css} from '#styled-system/css/index.js';

export const rowHeaderWidth = 'var(--data-row-header)';
export const dataGrid = css({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: 'dataGrid.gap',
  minWidth: 'none',
  padding: 'dataGrid.padding',
  '&[data-dropping="true"]': {outlineWidth: 'focusRing', outlineStyle: 'dashed', outlineColor: 'accent'}
});
export const gridNote = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'dataGrid.toolbar',
  margin: 'none',
  fontSize: 'dataGrid.note',
  color: 'text.muted'
});
export const gridToolbar = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'dataGrid.toolbar'
});
export const gridSearch = css({width: 'searchField', maxWidth: 'fill', narrowDown: {width: 'fill'}});
export const gridMatchCount = css({
  fontSize: 'dataGrid',
  color: 'text.muted',
  fontVariantNumeric: 'tabular-nums'
});
export const gridButton = css({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 'pointerTarget',
  paddingBlock: 'dataGrid.compact',
  paddingInline: 'dataGrid.cell',
  fontSize: 'control',
  color: 'text',
  background: 'transparent',
  borderWidth: 'control',
  borderStyle: 'dashed',
  borderColor: 'border',
  borderRadius: 'control',
  cursor: 'pointer',
  _hover: {borderColor: 'text.muted'},
  _focusVisible: {outlineColor: 'focusRing', outlineStyle: 'solid', outlineWidth: 'focusRing'},
  _pointerCoarse: {minHeight: 'touchTarget'},
  '&[data-tone="warning"]': {color: 'warning', borderStyle: 'solid'}
});
export const gridFrame = css({
  '--data-row-header': 'token(sizes.dataGrid.rowHeader)',
  '--data-row-height': 'token(sizes.dataGrid.row)',
  '--data-viewport-height': 'calc(var(--data-row-height) * var(--data-viewport-rows))',
  display: 'flex',
  alignItems: 'flex-start',
  maxWidth: 'fill',
  narrowDown: {'--data-row-header': 'token(sizes.dataGrid.compactRowHeader)'},
  _pointerCoarse: {'--data-row-height': 'token(sizes.touchTarget)'}
});
export const gridViewport = css({
  position: 'relative',
  display: 'grid',
  gridTemplateColumns: 'max-content',
  alignItems: 'start',
  minWidth: 'none',
  width: 'contentFit',
  maxHeight: 'var(--data-viewport-height)',
  overflow: 'auto',
  overscrollBehavior: 'contain',
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderColor: 'border',
  borderRadius: 'control',
  fontFamily: 'code',
  fontSize: 'dataGrid',
  fontVariantNumeric: 'tabular-nums',
  outline: 'none'
});
export const gridTable = css({gridColumn: '1', gridRow: '1'});
export const gridRow = css({
  display: 'grid',
  gridTemplateColumns: 'var(--data-column-tracks)',
  width: 'contentMax',
  height: 'var(--data-row-height)'
});
export const gridHeader = css({
  position: 'sticky',
  top: 'none',
  zIndex: 'stickyHeader',
  backgroundColor: 'code.bg'
});
export const gridBody = css({position: 'relative', height: 'var(--data-body-height)'});
export const gridVirtualRow = css({
  position: 'absolute',
  top: 'none',
  transform: 'translateY(var(--data-row-offset))'
});
const cellBase = css.raw({
  display: 'flex',
  alignItems: 'center',
  minWidth: 'none',
  paddingInline: 'dataGrid.cell',
  overflow: 'hidden',
  whiteSpace: 'pre',
  textOverflow: 'ellipsis',
  borderBottomWidth: 'control',
  borderBottomColor: 'border',
  borderInlineEndWidth: 'control',
  borderInlineEndColor: 'border',
  outline: 'none',
  userSelect: 'none'
});
const valueBase = css.raw({
  ...cellBase,
  color: 'text',
  backgroundColor: 'surface',
  '&[data-align="end"]': {justifyContent: 'flex-end'},
  '&[data-checkbox="true"]': {justifyContent: 'center', overflow: 'visible'},
  '&[data-blank="true"]': {color: 'text.muted'},
  '&:is([role="grid"]:focus-within *)[aria-selected="true"]': {
    backgroundColor: 'picked',
    _highContrast: {color: 'onAccent'}
  },
  '&[data-match="true"]': {textDecoration: 'underline', textDecorationColor: 'syntax.number'},
  '&:where([data-flag="warning"])': {
    backgroundImage:
      'linear-gradient(135deg, token(colors.warning) token(sizes.dataGrid.flag), transparent token(sizes.dataGrid.flag))'
  },
  '&[data-flag="error"]': {
    color: 'danger',
    backgroundImage:
      'linear-gradient(135deg, token(colors.danger) token(sizes.dataGrid.flag), transparent token(sizes.dataGrid.flag))'
  },
  '&:is([role="grid"]:focus-within *)[tabindex="0"], &:focus-visible': {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'accent',
    outlineOffset: 'dataGrid.focusRing'
  },
  '&:has(> input)': {padding: 'none'}
});
export const gridCell = css(valueBase);
export const gridColumnHeader = css({
  ...valueBase,
  gap: 'dataGrid.detail',
  fontWeight: 'dataGridHeader',
  backgroundColor: 'code.bg',
  narrowDown: {gap: 'dataGrid.compact'}
});
export const gridColumnName = css({flexShrink: '0'});
export const gridColumnType = css({
  minWidth: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  fontFamily: 'body',
  fontSize: 'dataGrid.type',
  fontWeight: 'dataGridType',
  color: 'text.muted'
});
export const gridRowHeader = css({
  ...cellBase,
  position: 'sticky',
  insetInlineStart: 'none',
  zIndex: 'lifted',
  justifyContent: 'flex-end',
  paddingInlineEnd: 'dataGrid.detail',
  fontSize: 'dataGrid.rowNumber',
  color: 'text.muted',
  backgroundColor: 'code.bg',
  cursor: 'default'
});
const menuButton = css.raw({
  flexShrink: '0',
  marginInlineStart: 'auto',
  minHeight: 'none',
  paddingBlock: 'none',
  paddingInline: 'dataGrid.compact',
  fontFamily: 'inherit',
  lineHeight: 'control',
  color: 'text.muted',
  background: 'transparent',
  borderWidth: 'control',
  borderColor: 'transparent',
  borderRadius: 'dataGridAction',
  cursor: 'pointer',
  _hover: {color: 'text', borderColor: 'border'}
});
export const gridColumnMenuButton = css({
  ...menuButton,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  alignSelf: 'center',
  height: 'icon.text'
});
export const gridRowNumber = css({...menuButton, width: 'fill', height: 'fill', textAlign: 'end'});
const addBase = css.raw({
  margin: 'none',
  padding: 'none',
  minHeight: 'none',
  fontFamily: 'inherit',
  color: 'text.muted',
  background: 'transparent',
  border: 'none',
  borderRadius: 'none',
  cursor: 'pointer',
  _focusVisible: {outlineColor: 'accent', outlineStyle: 'solid', outlineWidth: 'focusRing'},
  _hover: {color: 'text', backgroundColor: 'picked'}
});
export const gridAddColumn = css({
  ...addBase,
  flexShrink: '0',
  width: 'dataGrid.addColumn',
  height: 'var(--data-row-height)',
  fontSize: 'dataGrid.addAction',
  borderRadius: 'dataGridAction',
  _pointerCoarse: {
    position: 'relative',
    width: 'dataGrid.compactAddColumn',
    _after: {content: '""', position: 'absolute', inset: 'none', width: 'touchTarget'}
  }
});
export const gridAddRow = css({
  ...addBase,
  gridColumn: '1',
  gridRow: '2',
  display: 'flex',
  alignItems: 'center',
  height: 'var(--data-row-height)',
  fontSize: 'dataGrid.addAction'
});
export const gridAddRowLabel = css({
  position: 'sticky',
  insetInlineStart: 'none',
  width: 'var(--data-row-header)',
  paddingInlineEnd: 'dataGrid.detail',
  textAlign: 'end'
});
export const gridInput = css({
  width: 'fill',
  height: 'fill',
  margin: 'none',
  paddingInline: 'dataGrid.cell',
  paddingBlock: 'none',
  lineHeight: 'var(--data-row-height)',
  resize: 'none',
  overflow: 'hidden',
  fontFamily: 'inherit',
  fontSize: 'inherit',
  color: 'text',
  backgroundColor: 'surface',
  border: 'none',
  outlineWidth: 'focusRing',
  outlineStyle: 'solid',
  outlineColor: 'accent',
  outlineOffset: 'dataGrid.focusRing',
  borderRadius: 'none',
  _pointerCoarse: {fontSize: 'field'}
});
export const gridStatus = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: 'dataGrid.padding',
  minHeight: 'dataGrid.status',
  margin: 'none',
  fontSize: 'dataGrid',
  color: 'text.muted',
  fontVariantNumeric: 'tabular-nums',
  // Code in the line keeps its text's size and sits inside the line box, so a row never grows for it.
  '& code': {fontSize: 'inherit', lineHeight: 'control'}
});
export const gridFlagMessage = css({
  color: 'text',
  '&[data-flag="error"]': {color: 'danger'},
  '&:where([data-flag="warning"])': {color: 'warning'}
});
export const gridFallback = css({
  margin: 'dataGrid.padding',
  padding: 'dataGrid.cell',
  fontFamily: 'code',
  fontSize: 'dataGrid',
  color: 'text.muted',
  whiteSpace: 'pre',
  overflow: 'hidden',
  maxHeight: 'log',
  borderWidth: 'control',
  borderColor: 'border',
  borderRadius: 'control'
});
