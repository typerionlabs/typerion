import type {CellEditorLanguage} from '#/cellEditorView.ts';

/*
 * Constants.
 */

/** Editor-only suggestions. They become notebook source only after an explicit acceptance. */
const EXAMPLES: Readonly<Partial<Record<CellEditorLanguage, string>>> = {
  ts: "import {slider} from 'typerion:input';\nexport const amount = slider({min: 0, max: 10, value: 5, step: 1});\nexport const message = `You chose ${amount.get()}.`;",
  py: 'import typerion.input as ui\namount = ui.slider(min=0, max=10, value=5, step=1)\nprint(f"You chose {amount}.")',
  r: 'amount <- typerion::slider(min = 0, max = 10, value = 5, step = 1)\ncat(paste0("You chose ", amount, "."))'
};

/*
 * Helpers.
 */

export function readFirstCellExample(language: CellEditorLanguage): string | undefined {
  return EXAMPLES[language];
}

/** Selects the slider's starting value so the next keystroke makes the example the author's own. */
export function computeExampleSelection(source: string): {from: number; to: number} {
  const from = source.indexOf('5');
  return {from, to: from + 1};
}
