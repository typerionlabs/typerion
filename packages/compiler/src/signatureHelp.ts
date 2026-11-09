import {readMarkup} from '#/completion.ts';
import {computeSpan} from '#/sourcePositions.ts';
import {mapTextSpan} from '#/textCells.ts';
import type {TextSourceSegment} from '#/textCells.ts';
import type {CellSignature, CellSignatureHelp, CellSpan, TypeScriptSignatureHelp} from '#/types/language.ts';

/*
 * Types.
 */

type TypeScriptSignature = TypeScriptSignatureHelp['signatures'][number];

export function computeCellSignatureHelp(help: TypeScriptSignatureHelp): CellSignatureHelp {
  const activeSignature = help.activeSignature ?? 0;
  return {
    activeSignature,
    signatures: help.signatures.map((signature, index) => {
      const helpActiveParameter = index === activeSignature ? help.activeParameter : undefined;
      return computeCellSignature(signature, helpActiveParameter);
    })
  };
}

/*
 * Helpers.
 */

/** The call's owner and caret must share one verbatim expression, not just one generated document. */
export function computeTextSignatureHelp(
  help: TypeScriptSignatureHelp,
  source: string,
  offset: number,
  mapping: readonly TextSourceSegment[],
  path: string
): CellSignatureHelp | undefined {
  if (help.callOwner === undefined) {
    return undefined;
  }
  const owner = computeSpan(source, help.callOwner);
  if (owner.to <= owner.from) {
    return undefined;
  }
  const call = {from: Math.min(owner.from, offset), to: Math.max(owner.to, offset)};
  return mapTextSpan(mapping, call, path) === undefined ? undefined : computeCellSignatureHelp(help);
}

/** A signature's own active parameter wins over the help's, which belongs to the active signature. */
function computeCellSignature(
  signature: TypeScriptSignature,
  helpActiveParameter: number | undefined
): CellSignature {
  const parameters = (signature.parameters ?? []).map(parameter =>
    computeParameterSpan(signature.label, parameter.label)
  );
  const activeParameter = signature.activeParameter ?? helpActiveParameter;
  const activeDocs =
    activeParameter === undefined
      ? undefined
      : readMarkup(signature.parameters?.[activeParameter]?.documentation);
  const documentation = [readMarkup(signature.documentation), activeDocs]
    .filter(part => part !== undefined)
    .join('\n\n');
  return {
    label: signature.label,
    parameters,
    documentation: documentation === '' ? undefined : documentation,
    activeParameter
  };
}

/** A parameter's label is either its text, found in the signature's label, or offsets into it. */
function computeParameterSpan(signatureLabel: string, label: string | readonly [number, number]): CellSpan {
  if (typeof label !== 'string') {
    return {from: label[0], to: label[1]};
  }
  const from = Math.max(signatureLabel.indexOf(label), 0);
  return {from, to: from + label.length};
}
