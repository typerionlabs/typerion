import {computeSpan} from '#/sourcePositions.ts';
import type {CellHover, TypeScriptHover} from '#/types/language.ts';

export function computeCellHover(hover: TypeScriptHover, source: string, offset: number): CellHover {
  const span = hover.range === undefined ? {from: offset, to: offset} : computeSpan(source, hover.range);
  return {...span, markdown: hover.contents.value};
}
