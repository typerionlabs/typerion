/**
 * A finger's reach past a small control's face, on a box of its own, so a control that keeps its face
 * on a touch screen still takes a tap anywhere within a full touch target. Its control is positioned.
 */
export const TOUCH_REACH = {
  content: '""',
  position: 'absolute',
  inset: 'calc(min(0px, (100% - token(sizes.touchTarget)) / 2))'
} as const;
