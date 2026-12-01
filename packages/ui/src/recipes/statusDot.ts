import {defineRecipe} from '@pandacss/dev';

export const statusDotRecipe = defineRecipe({
  className: 'statusDot',
  jsx: ['StatusDot'],
  base: {
    display: 'inline-block',
    flexShrink: '0',
    width: 'radio.dot',
    height: 'radio.dot',
    borderRadius: 'circle',
    backgroundColor: 'currentColor'
  },
  variants: {
    tone: {
      inherit: {color: 'inherit'},
      accent: {color: 'accent'},
      warning: {color: 'warning'},
      muted: {color: 'text.muted'}
    }
  },
  defaultVariants: {tone: 'inherit'},
  staticCss: ['*']
});
