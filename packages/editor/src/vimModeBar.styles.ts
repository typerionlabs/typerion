import {css} from '#styled-system/css/index.js';

const floating = css.raw({
  position: 'fixed',
  left: 'floating.center',
  bottom: 'floating.edge',
  transform: 'translateX(-50%)',
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderColor: 'border',
  borderRadius: 'popover',
  boxShadow: 'popover',
  pointerEvents: 'none',
  '&[hidden]': {display: 'none'}
});
export const modeBar = css({
  ...floating,
  zIndex: 'statusBar',
  paddingBlock: 'floating.modeBlock',
  paddingInline: 'floating.edge',
  fontFamily: 'code',
  fontSize: 'status',
  color: 'text.muted'
});
export const gridMessage = css({
  ...floating,
  zIndex: 'statusBar.message',
  paddingBlock: 'floating.block',
  paddingInline: 'floating.edge',
  fontFamily: 'code',
  fontSize: 'code',
  width: 'contentMax',
  maxWidth: 'calc(100vw - token(spacing.floating.window))',
  boxSizing: 'border-box',
  color: 'text.muted',
  whiteSpace: 'pre'
});
