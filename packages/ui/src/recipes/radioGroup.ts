import {defineSlotRecipe} from '@pandacss/dev';

export const radioGroupRecipe = defineSlotRecipe({
  className: 'radio-group',
  jsx: ['RadioGroup'],
  slots: ['root', 'label'],
  base: {
    root: {display: 'flex', flexDirection: 'column', gap: 'field.gap', minWidth: '0'},
    label: {fontFamily: 'body', fontSize: 'label', fontWeight: 'label', color: 'text'}
  },
  variants: {labelVisibility: {shown: {}, hidden: {label: {srOnly: true}}}},
  defaultVariants: {labelVisibility: 'shown'},
  // Its component picks the variant at run time, which static extraction can't see.
  staticCss: ['*']
});
