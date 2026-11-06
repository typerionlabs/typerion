/*
 * What a cell shows: one face per run, a canvas or a figure. The figure travels with the cell's result,
 * so a face asked for after the cell's body ended would never reach the page.
 */

import type {DisplayValue} from '#/schemas/displays.ts';

/*
 * Types.
 */

/** Each kind as the author's error names it. */
export type FaceKind = 'canvas' | 'chart' | 'SVG';

export type CellFace = {
  /** @throws When the cell already shows a face, or its body has ended. */
  readonly claim: (kind: FaceKind, display: DisplayValue | undefined) => void;
  /** The figure the cell shows, or `undefined` for none, or a canvas. */
  readonly read: () => DisplayValue | undefined;
  /** Ends the run's body, after which nothing more reaches the page with its result. */
  readonly end: () => void;
};

/*
 * Constants.
 */

const ARTICLE_BY_KIND: Readonly<Record<FaceKind, string>> = {canvas: 'a', chart: 'a', SVG: 'an'};

export function createCellFace(): CellFace {
  const state: {
    face: {readonly kind: FaceKind; readonly display: DisplayValue | undefined} | undefined;
    isEnded: boolean;
  } = {face: undefined, isEnded: false};
  return {
    claim: (kind, display) => {
      const {face} = state;
      if (face !== undefined) {
        const what = face.kind === kind ? `the second ${kind}` : `the ${kind}`;
        throw new Error(
          `This cell already shows ${ARTICLE_BY_KIND[face.kind]} ${face.kind}. Put ${what} in its own cell.`
        );
      }
      if (state.isEnded) {
        throw new Error(
          `A cell shows its ${kind} as it runs. Call it at the cell's top level, not later from an effect or a timer.`
        );
      }
      state.face = {kind, display};
    },
    read: () => state.face?.display,
    end: () => {
      state.isEnded = true;
    }
  };
}
