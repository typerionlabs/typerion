import {defineSlotRecipe} from '@pandacss/dev';

/**
 * Something a person should know about the page, on its surface with a warning edge. Its actions sit on
 * the text's line while the text keeps its narrowest width, and wrap under it once it can't.
 */
export const noticeRecipe = defineSlotRecipe({
  className: 'notice',
  jsx: ['NoticeFrame', 'StatusNotice', 'AlertNotice'],
  slots: ['root', 'text', 'actions'],
  base: {
    root: {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 'notice.gap',
      paddingBlock: 'notice.block',
      paddingInline: 'notice.inline',
      borderWidth: 'control',
      borderStyle: 'solid',
      borderColor: 'border',
      borderInlineStartWidth: 'tonedEdge',
      borderInlineStartColor: 'warning',
      borderRadius: 'notice',
      backgroundColor: 'surface',
      color: 'text'
    },
    text: {flex: '1 1 {sizes.notice.text}', fontSize: 'notice'},
    actions: {display: 'flex', flexWrap: 'wrap', gap: 'control.gap'}
  }
});
