import type {CellEditorLanguage} from '#/cellEditorView.ts';
import {EDITING_LANGUAGES} from '#/editingLanguages.ts';

/*
 * Helpers.
 */

export function readFirstCellExample(language: CellEditorLanguage): string | undefined {
  const example = EDITING_LANGUAGES[language].firstExample;
  switch (example) {
    case 'typescript-slider':
      return "import {slider} from 'typerion:input';\nexport const amount = slider({min: 0, max: 10, value: 5, step: 1});\nexport const message = `You chose ${amount.get()}.`;";
    case 'python-slider':
      return 'import typerion.input as ui\namount = ui.slider(min=0, max=10, value=5, step=1)\nprint(f"You chose {amount}.")';
    case 'lua-slider':
      return 'local input = require("typerion.input")\nlocal amount = input.slider({min = 0, max = 10, value = 5, step = 1})\nprint("You chose " .. amount .. ".")\nreturn {amount = amount}';
    case 'r-slider':
      return 'amount <- typerion::slider(min = 0, max = 10, value = 5, step = 1)\ncat(paste0("You chose ", amount, "."))';
    case undefined:
      return undefined;
    default:
      throw new Error(`Unknown first-cell example: ${String(example satisfies never)}`);
  }
}

/** Selects the slider's starting value so the next keystroke makes the example the author's own. */
export function computeExampleSelection(source: string): {from: number; to: number} {
  const from = source.indexOf('5');
  return {from, to: from + 1};
}
