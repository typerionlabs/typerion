import type {CellEditorLanguage} from '#/cellEditorView.ts';

const CODE_PROMPT = 'Type code, then press Run.';

/** Shared by the stand-in and live editor so loading keeps the same instruction. */
export const EDITOR_PROMPTS: Readonly<Partial<Record<CellEditorLanguage, string>>> = {
  ts: CODE_PROMPT,
  py: CODE_PROMPT,
  r: CODE_PROMPT,
  sql: CODE_PROMPT
};
