import {MARK_SHAPES, MARK_VIEW_BOX} from '#/markShapes.ts';
import {brandMark} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type BrandMarkProps = {
  /** Its width and height, in CSS pixels. */
  size: number;
};

/*
 * Components.
 */

/** Typerion's mark. Decorative: the wordmark beside it carries the name. */
export function BrandMark({size}: BrandMarkProps) {
  const classes = brandMark();
  return (
    <svg viewBox={MARK_VIEW_BOX} width={size} height={size} aria-hidden="true" focusable="false">
      {MARK_SHAPES.map((shape, index) => (
        <path
          // The list is static, so its order is a stable identity.
          key={index}
          className={classes[shape.role]}
          fillRule={shape.role === 'orbit' ? 'evenodd' : undefined}
          d={shape.d}
        />
      ))}
    </svg>
  );
}
