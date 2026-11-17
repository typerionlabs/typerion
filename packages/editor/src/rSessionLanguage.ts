/*
 * What an R cell's editor shows from R itself, which answers about the cell as it last ran: a value's
 * summary, a function's parameters and its help page's title, and R's own completions. R's words are
 * the author's code and packages', so they show as plain text, always inside a code block.
 */

import type {CellCompletions, CellHover, CellSignatureHelp} from '@typerionlabs/compiler';
import {blankRStringsAndComments, readRNameAt} from '@typerionlabs/format/cells';
import type {RAnswer, RQuestion} from '@typerionlabs/runtime';

/*
 * Types.
 */

export type RParameter = Extract<RAnswer, {readonly kind: 'signature'}>['parameters'][number];

/** The call the cursor is inside, and its argument there, by position and by name when it names one. */
export type RCall = {
  readonly name: string;
  readonly argumentIndex: number;
  readonly argumentName: string | undefined;
};

/*
 * Constants.
 */

/** What's typed so far before the cursor, which may end mid-name, after `$` or after `::`. */
const R_TOKEN_PATTERN = /(?:[A-Za-z.][\w.]*:::?)?(?:[A-Za-z.][\w.]*\$)*[\w.]*$/;

/** An argument named at its start, `mean = `, but not a comparison, `mean == `. */
const NAMED_ARGUMENT_PATTERN = /^\s*([A-Za-z.][\w.]*)\s*=(?!=)/;

/** How each bracket changes the depth a walk back from the cursor is at: a closer opens a level. */
const DEPTH_CHANGES: Readonly<Record<string, number>> = {')': 1, ']': 1, '}': 1, '(': -1, '[': -1, '{': -1};

/** One of the `typerion` package's functions, written `typerion::chart`. */
const TYPERION_FUNCTION_PATTERN = /^typerion:::?(\w+)$/;

/**
 * What each of the `typerion` package's functions does, as a help page's title would say it. The
 * package is written for webR at run time, with no help pages of its own, so a hover reads these.
 */
const TYPERION_TITLES: Readonly<Record<string, string>> = {
  table:
    'Shows a data frame as a table a reader can search, sort and page. With select = "many" or "one", the reader picks rows too, and it returns a data frame of the picked rows, or NULL for "one" before a pick. key names the column that tells rows apart.',
  chart:
    'Shows the plot drawn inside it, base graphics, a ggplot or a Plotly widget from plot_ly or ggplotly, as a figure in the page’s theme, named for a screen reader by alt or its title.',
  svg: 'Shows the markup of an SVG document, starting with <svg>, as a figure.',
  slider:
    'A number the reader sets with a slider, or types. A pair for value draws two thumbs and returns a pair.',
  number: 'A number the reader types, for a value with no sensible range.',
  text: 'Text the reader types, on one line, or on as many as lines asks for.',
  date: 'A day the reader types or picks from a calendar, at midnight UTC, as a data cell’s dates are. A pair for value picks a range and returns a pair, start then end.',
  datetime:
    'A date and time the reader types or picks, to the minute, as a POSIXct in its zone: tz, or the reader’s own without one, so 9:00 is nine in the morning wherever they are.',
  color: 'A color the reader picks, as lowercase hex, "#4682b4", which a chart or a style takes as it is.',
  choice: 'One of a few named options, picked from chips or a menu.',
  multiselect: 'Any number of a few named options, each turned on or off by itself.',
  toggle: 'On or off, flipped with a switch.',
  button: 'How many times the reader has pressed the button, from 0. Each press runs the cell again.',
  play: 'Seconds on a clock, with play and restart buttons. The cell runs again as it plays.'
};

/** A line R printed that reads as a code fence, which would end the block it shows in. */
const FENCE_LINE_PATTERN = /^```/gm;

/*
 * Helpers.
 */

/** What to ask R to complete at `offset`: what's typed so far, and the call it's inside, if any. */
export function readRCompletionQuestion(
  source: string,
  offset: number
): Extract<RQuestion, {readonly kind: 'complete'}> | undefined {
  const code = blankRStringsAndComments(source).slice(0, offset);
  const token = R_TOKEN_PATTERN.exec(code.slice(code.lastIndexOf('\n') + 1))?.[0] ?? '';
  const call = findRCall(source, offset - token.length);
  return token === '' && call === undefined ? undefined : {kind: 'complete', token, call: call?.name};
}

/**
 * The call the cursor is inside, read back from `offset` to its open parenthesis, with the argument it
 * is in by position, and by name when that argument names one.
 */
export function findRCall(source: string, offset: number): RCall | undefined {
  const before = blankRStringsAndComments(source.slice(0, offset));
  const open = findOpenParenthesis(before);
  const callee = open === undefined ? undefined : readRNameAt(before, open.index, 'name');
  if (open === undefined || callee === undefined || callee.to !== open.index) {
    return undefined;
  }
  const argumentName = NAMED_ARGUMENT_PATTERN.exec(source.slice(open.argumentStart, offset))?.[1];
  return {name: callee.name, argumentIndex: open.commas, argumentName};
}
/** A function's signature as the editor shows it, `rnorm(n, mean = 0, sd = 1)`, at the active argument. */
export function computeRSignatureHelp(call: RCall, parameters: readonly RParameter[]): CellSignatureHelp {
  const written = parameters.map(parameter =>
    parameter.default === undefined ? parameter.name : `${parameter.name} = ${parameter.default}`
  );
  const prefix = `${call.name}(`;
  const spans = written.reduce<readonly {readonly from: number; readonly to: number}[]>((placed, text) => {
    const from = placed.length === 0 ? prefix.length : (placed.at(-1)?.to ?? 0) + 2;
    return [...placed, {from, to: from + text.length}];
  }, []);
  const byName =
    call.argumentName === undefined
      ? -1
      : parameters.findIndex(parameter => parameter.name === call.argumentName);
  const dots = parameters.findIndex(parameter => parameter.name === '...');
  const positional = call.argumentIndex < parameters.length ? call.argumentIndex : dots;
  const active = byName === -1 ? positional : byName;
  return {
    signatures: [
      {
        label: `${prefix}${written.join(', ')})`,
        parameters: spans,
        documentation: undefined,
        activeParameter: active === -1 ? undefined : active
      }
    ],
    activeSignature: 0
  };
}

/**
 * A hover in plain text: a function's signature with its help page's title as a comment under it, or a
 * value's summary as R's `str()` prints it.
 */
export function computeRHover(
  span: {readonly name: string; readonly from: number; readonly to: number},
  answer: Extract<RAnswer, {readonly kind: 'hover'}>
): CellHover | undefined {
  if (answer.parameters !== undefined) {
    const call = {name: span.name, argumentIndex: 0, argumentName: undefined};
    const label = computeRSignatureHelp(call, answer.parameters).signatures[0]?.label ?? span.name;
    const helpTitle = answer.title ?? readTyperionTitle(span.name);
    const title = helpTitle === undefined ? '' : `\n# ${helpTitle}`;
    return {from: span.from, to: span.to, markdown: fencePlainText(`${label}${title}`, 'r')};
  }
  if (answer.summary === undefined) {
    return undefined;
  }
  return {from: span.from, to: span.to, markdown: fencePlainText(answer.summary, '')};
}

/** R's completions, each replacing what's typed so far. */
export function computeRCompletions(
  source: string,
  offset: number,
  answer: Extract<RAnswer, {readonly kind: 'complete'}>
): CellCompletions | undefined {
  const typed = answer.token.slice(answer.token.lastIndexOf('$') + 1).replace(/^.*:::?/, '');
  const from = offset - typed.length;
  if (answer.items.length === 0 || source.slice(from, offset) !== typed) {
    return undefined;
  }
  return {
    cellSource: source,
    from,
    isIncomplete: true,
    items: answer.items.map((item, index) => {
      const label = item.slice(item.lastIndexOf('$') + 1).replace(/^.*:::?/, '');
      return {
        label,
        labelDetail: undefined,
        source: undefined,
        kind: undefined,
        detail: undefined,
        sortText: String(index),
        edit: {from, to: offset, insert: label},
        item: {label, data: {provider: 'r-session'}}
      };
    })
  };
}

/** The title of one of the `typerion` package's functions, or `undefined` for any other name. */
function readTyperionTitle(name: string): string | undefined {
  const functionName = TYPERION_FUNCTION_PATTERN.exec(name)?.[1];
  return functionName === undefined ? undefined : TYPERION_TITLES[functionName];
}

/** `text` in a code block, which shows it as typed, with any line that reads as a fence kept inside. */
function fencePlainText(text: string, language: string): string {
  return `\`\`\`${language}\n${text.replaceAll(FENCE_LINE_PATTERN, ' ```')}\n\`\`\``;
}

/**
 * The open parenthesis the cursor is inside, walking back past nested brackets, with how many commas
 * come before the cursor in it and where the cursor's argument starts. None inside `[` or `{`.
 */
function findOpenParenthesis(
  before: string
): {readonly index: number; readonly commas: number; readonly argumentStart: number} | undefined {
  const index = findOpenBracket(before);
  if (index === undefined || before.charAt(index) !== '(') {
    return undefined;
  }
  const commas = listTopLevelCommas(before.slice(index + 1));
  return {index, commas: commas.length, argumentStart: index + 1 + (commas.at(-1) ?? -1) + 1};
}

/** Where the bracket the cursor is inside opens, walking back past nested ones. */
function findOpenBracket(before: string): number | undefined {
  // A walk back a character at a time, which reads plainest with a moving depth.
  let depth = 0;
  for (let index = before.length - 1; index >= 0; index -= 1) {
    depth += DEPTH_CHANGES[before.charAt(index)] ?? 0;
    if (depth < 0) {
      return index;
    }
  }
  return undefined;
}

/** Where each comma of `inside` sits outside any bracket nested in it. */
function listTopLevelCommas(inside: string): readonly number[] {
  // A walk forward, where an opener deepens and a closer comes back up.
  let depth = 0;
  const commas: number[] = [];
  for (let index = 0; index < inside.length; index += 1) {
    const character = inside.charAt(index);
    depth -= DEPTH_CHANGES[character] ?? 0;
    if (depth === 0 && character === ',') {
      commas.push(index);
    }
  }
  return commas;
}
