import {defineRecipe} from '@pandacss/dev';

export const resizeHandleRecipe = defineRecipe({
  className: 'resizeHandle',
  jsx: ['ResizeHandle'],
  base: {
    position: 'absolute',
    insetBlock: '0',
    insetInlineEnd: 'calc(-1 * token(sizes.pointerTarget) / 2)',
    width: 'pointerTarget',
    zIndex: 'lifted',
    outline: 'none',
    touchAction: 'none',
    display: 'none',
    _dropTarget: {display: 'block', cursor: 'col-resize'},
    _before: {
      content: '""',
      position: 'absolute',
      insetBlock: '0',
      insetInlineStart: 'calc(50% - token(borderWidths.control))',
      width: 'px2',
      backgroundColor: 'transparent',
      pointerEvents: 'none'
    },
    _nativeHover: {_before: {backgroundColor: 'border'}},
    _focusVisible: {
      outlineWidth: 'focusRing',
      outlineStyle: 'solid',
      outlineColor: 'focusRing',
      outlineOffset: 'focusRing.inside',
      _before: {backgroundColor: 'accent'}
    }
  }
});
