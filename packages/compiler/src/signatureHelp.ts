import {readMarkup} from '#/completion.ts';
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
