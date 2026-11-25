import {defineSlotRecipe} from '@pandacss/dev';

/** A steady content window keeps section changes from moving the dialog around it. */
export const sectionNavigationRecipe = defineSlotRecipe({
  className: 'sectionNavigation',
  slots: ['root', 'list', 'item', 'label', 'chevron', 'detail', 'back', 'panel', 'heading'],
  base: {
    root: {
      display: 'grid',
      gridTemplateColumns: '1fr',
      height: 'sectionNavigation.height',
      flex: '1',
      maxHeight: 'pct100',
      minHeight: '0',
      panelSheet: {gridTemplateColumns: 'token(sizes.sectionNavigation.column) minmax(0, 1fr)'},
      '&[data-detail] > [role="tablist"]': {panelSheetDown: {display: 'none'}},
      '&:not([data-detail]) > :last-child': {panelSheetDown: {display: 'none'}}
    },
    list: {
      display: 'flex',
      flexDirection: 'column',
      gap: 'field.gap',
      padding: 'focusRing.offset',
      overflowY: 'auto',
      panelSheet: {
        paddingInlineEnd: 'dialog.gap',
        borderInlineEndWidth: 'control',
        borderInlineEndColor: 'border',
        borderInlineEndStyle: 'solid'
      }
    },
    item: {
      display: 'flex',
      alignItems: 'center',
      gap: 'row.gap',
      minHeight: 'touchTarget',
      paddingInline: 'row.inline',
      paddingBlock: 'row.block',
      borderRadius: 'row',
      cursor: 'pointer',
      outline: 'none',
      color: 'text',
      _hover: {bgGradient: 'hoverTint'},
      _selected: {bgGradient: 'hoverTint', fontWeight: 'label'},
      _focusVisible: {
        outlineWidth: 'focusRing',
        outlineStyle: 'solid',
        outlineColor: 'focusRing',
        outlineOffset: 'focusRing.inside'
      }
    },
    label: {flex: '1', minWidth: '0', overflowWrap: 'anywhere'},
    chevron: {display: 'flex', panelSheet: {display: 'none'}},
    detail: {
      display: 'flex',
      flexDirection: 'column',
      minWidth: '0',
      minHeight: '0',
      gap: 'dialog.gap',
      panelSheet: {paddingInlineStart: 'dialog'}
    },
    back: {display: 'flex', panelSheet: {display: 'none'}, '& button': {minHeight: 'touchTarget'}},
    panel: {
      flex: '1',
      minHeight: '0',
      overflowY: 'auto',
      padding: 'focusRing.offset',
      outline: 'none',
      scrollbarGutter: 'stable',
      backgroundImage: 'token(gradients.scrollEdges)',
      backgroundAttachment: 'local, local, scroll, scroll',
      backgroundRepeat: 'no-repeat',
      backgroundSize:
        '100% token(sizes.scrollCover), 100% token(sizes.scrollCover), 100% token(sizes.scrollShadow), 100% token(sizes.scrollShadow)',
      backgroundPosition: 'center top, center bottom, center top, center bottom'
    },
    heading: {fontSize: 'label', fontWeight: 'settingHeading', marginBottom: 'dialog.gap'}
  }
});
