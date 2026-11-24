import {defineRecipe} from '@pandacss/dev';

/** Decorative pending shapes inherit their replacement's text metrics and reserve its box. */
export const skeletonRecipe = defineRecipe({
  className: 'skeleton',
  jsx: ['Skeleton'],
  base: {
    display: 'block',
    position: 'relative',
    flexShrink: 0,
    pointerEvents: 'none',
    width: 'var(--skeleton-width, 100%)',
    height: '1lh',
    opacity: '0',
    animation: 'ty-appear token(durations.0) linear calc(2 * token(durations.appearDelay)) forwards',
    _before: {
      content: '""',
      position: 'absolute',
      inset: '0',
      backgroundColor: 'border',
      borderRadius: 'row',
      forcedColorAdjust: 'none'
    }
  },
  variants: {
    width: {
      menu: {width: 'menu'},
      icon: {width: 'icon'},
      'control.md': {width: 'control.md'}
    },
    height: {
      'file.lines': {height: 'file.lines'},
      icon: {height: 'icon'},
      'control.md': {height: 'control.md'}
    },
    shape: {
      line: {},
      block: {},
      row: {
        display: 'flex',
        alignItems: 'center',
        gap: 'row.gap',
        height: 'auto',
        _before: {content: 'none'}
      }
    },
    motion: {
      pulse: {
        _before: {
          animation: 'ty-breathe token(durations.pulse) ease-in-out infinite',
          _motionReduce: {animation: 'none'}
        }
      },
      none: {}
    }
  },
  defaultVariants: {shape: 'line', motion: 'pulse'}
});
