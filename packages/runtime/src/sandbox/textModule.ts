import * as v from 'valibot';

import type {effect} from '#/sandbox/signals.ts';
import {formatTextValue} from '#/sandbox/textFormatting.ts';
import {
  cellTextValuesSchema,
  computeTextCountProblem,
  computeTextLengthProblem,
  MAX_CELL_TEXT_LENGTH,
  MAX_CELL_TEXT_VALUES
} from '#/schemas/messages.ts';

/*
 * Types.
 */

export type TextModuleParts = {
  readonly effect: typeof effect;
  readonly checkIsActive: () => boolean;
  readonly onText: (values: string[]) => void;
  readonly onError: (error: unknown) => void;
};

/*
 * Helpers.
 */

/** Each display follows its signals only while its originating run is active. */
export function createTextModule(parts: TextModuleParts): {
  readonly display: (...values: readonly unknown[]) => void;
} {
  return {
    display: (...values) => {
      if (!parts.checkIsActive()) {
        throw new Error("This cell's run ended before it displayed text.");
      }
      if (values.length > MAX_CELL_TEXT_VALUES) {
        const error = new Error(computeTextCountProblem());
        parts.onError(error);
        throw error;
      }
      const state: {isStarting: boolean; failure: {readonly error: unknown} | undefined} = {
        isStarting: true,
        failure: undefined
      };
      const stop = parts.effect(() => {
        if (!parts.checkIsActive()) {
          return;
        }
        try {
          const formatted = formatTextValues(values);
          const parsed = v.safeParse(cellTextValuesSchema, formatted);
          if (!parsed.success) {
            throw new Error(parsed.issues[0].message);
          }
          parts.onText(parsed.output);
        } catch (error) {
          // Effects report thrown errors globally, but authored text must fail its own cell.
          if (state.isStarting) {
            state.failure = {error};
          } else {
            parts.onError(error);
          }
        }
      });
      state.isStarting = false;
      if (state.failure !== undefined) {
        stop();
        parts.onError(state.failure.error);
        throw state.failure.error;
      }
    }
  };
}

/** Refuses a prefix before a later signal can run authored code for output that cannot be sent. */
function formatTextValues(values: readonly unknown[]): string[] {
  const formatted: string[] = [];
  let totalLength = 0;
  for (const value of values) {
    const text = formatTextValue(value);
    totalLength += text.length;
    if (totalLength > MAX_CELL_TEXT_LENGTH) {
      throw new Error(computeTextLengthProblem());
    }
    formatted.push(text);
  }
  return formatted;
}
