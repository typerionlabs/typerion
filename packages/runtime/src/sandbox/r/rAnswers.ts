/*
 * What R said about a question, read from webR's plain-JavaScript form of R's reply into the answer
 * the host gets, held to the same schema the host reads it with.
 */

import * as v from 'valibot';

import type {RJsNode} from '#/sandbox/r/rValues.ts';
import {MAX_R_COMPLETIONS, MAX_R_SUMMARY_LENGTH, R_NAME_PATTERN, rAnswerSchema} from '#/schemas/messages.ts';
import type {RAnswer, RQuestion} from '#/schemas/messages.ts';

/*
 * Constants.
 */

/** R completes a call's argument as `name = `, which the editor completes as the name. */
const ARGUMENT_SUFFIX = / = $/;

/*
 * Helpers.
 */

/** The answer R's reply makes, or `undefined` for none, or for one the host couldn't read. */
export function readRAnswer(kind: RQuestion['kind'], node: RJsNode): RAnswer | undefined {
  if (node.type === 'null') {
    return undefined;
  }
  const parsed = v.safeParse(rAnswerSchema, computeAnswer(kind, node));
  return parsed.success ? parsed.output : undefined;
}

function computeAnswer(kind: RQuestion['kind'], node: RJsNode): unknown {
  const names = node.names ?? [];
  const read = (name: string): readonly unknown[] => {
    const value = node.values?.[names.indexOf(name)] as RJsNode | undefined;
    return value?.values ?? [];
  };
  const text = (name: string): string | undefined => {
    const value = read(name)[0];
    return typeof value === 'string' ? value : undefined;
  };
  const parameters = () => {
    const defaults = read('defaults');
    return read('names').map((name, index) => {
      const value = defaults[index];
      return typeof value === 'string' ? {name: String(name), default: value} : {name: String(name)};
    });
  };
  if (kind === 'complete') {
    const items = read('items').flatMap(item => {
      const name = typeof item === 'string' ? item.replace(ARGUMENT_SUFFIX, '') : '';
      return R_NAME_PATTERN.test(name) ? [name] : [];
    });
    return {kind, token: text('token') ?? '', items: [...new Set(items)].slice(0, MAX_R_COMPLETIONS)};
  }
  if (kind === 'signature') {
    return {kind, parameters: parameters()};
  }
  return Object.fromEntries(
    Object.entries({
      kind,
      summary: text('summary')?.slice(0, MAX_R_SUMMARY_LENGTH),
      parameters: names.includes('names') ? parameters() : undefined,
      title: text('title')
    }).filter(([, value]) => value !== undefined)
  );
}
