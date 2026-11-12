import type {OtherNotebookKind} from '@typerionlabs/format';

/*
 * Types.
 */

/** A file opened as a notebook that is another tool's notebook. */
export type OtherNotebook = {
  readonly kind: OtherNotebookKind;
  readonly fileName: string;
};

type Blanks = Readonly<Partial<Record<'tool' | 'fileName' | 'origin', string>>>;

/*
 * Constants.
 */

const TOOL_NAMES: Readonly<Record<OtherNotebookKind, string>> = {
  jupyter: 'Jupyter',
  marimo: 'marimo'
};

const NOTE =
  '{fileName} is a {tool} notebook. Your agent can convert it into a Typerion notebook. Give it this prompt:';

/**
 * What an author pastes to their agent. It points at the guide's `converting` topic on the app the author
 * is using, so the agent reads the same rules the app checks by.
 */
const CONVERT_PROMPT =
  "Convert my {tool} notebook {fileName} into a Typerion notebook. Read {origin}/guide/converting.md first and follow it. Save it as a .typerion.md file I can open here, and tell me anything that couldn't come across.";

/** A Python file is offered for marimo's notebooks, so one that isn't marimo's says what it isn't. */
const NOT_A_NOTEBOOK = "{fileName} isn't a Typerion, Jupyter or marimo notebook.";

export const COPY_PROMPT_LABEL = 'Copy prompt';

export const PROMPT_COPIED = 'Prompt copied';

const PYTHON_EXTENSION = /\.py$/i;

/** Filled in one pass, so a file name that holds a blank's name stays as written. */
const BLANK = /\{(tool|fileName|origin)\}/g;

/*
 * Helpers.
 */

/** What the opened file is, and that an agent can convert it. */
export function writeOtherNotebookNote({kind, fileName}: OtherNotebook): string {
  return fill(NOTE, {tool: TOOL_NAMES[kind], fileName});
}

/** The prompt that asks an agent to convert the file by the guide served at `origin`. */
export function writeConvertPrompt({kind, fileName}: OtherNotebook, origin: string): string {
  return fill(CONVERT_PROMPT, {tool: TOOL_NAMES[kind], fileName, origin});
}

/**
 * Why a file the picker offers for another tool's notebook can't be opened, or `undefined` for a file
 * read as a Typerion notebook, whose problem names its line.
 */
export function describeNotANotebook(fileName: string): string | undefined {
  if (!PYTHON_EXTENSION.test(fileName)) {
    return undefined;
  }
  return fill(NOT_A_NOTEBOOK, {fileName});
}

/** @throws When the words have a blank the caller left empty, which would show its braces. */
function fill(template: string, blanks: Blanks): string {
  return template.replace(BLANK, (blank, name: keyof Blanks) => {
    const value = blanks[name];
    if (value === undefined) {
      throw new Error(`The words "${template}" need ${blank} filled.`);
    }
    return value;
  });
}
