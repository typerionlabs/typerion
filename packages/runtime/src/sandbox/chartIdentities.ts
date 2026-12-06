/*
 * The binding a chart's pick keeps across its cell's runs. A run that draws the same figure keeps it, so
 * the drawn chart stays and the keys and clicks a reader makes on it, even mid-run, reach the next run.
 * A changed figure binds afresh, so a gesture made on what the reader saw never acts on other data.
 */

import type {ChartPickOptions} from '#/sandbox/chartSelection.ts';

/*
 * Types.
 */

/**
 * The runs a binding lasts across. A chart whose rows a native body hands over lasts only across reactive
 * reruns, such as those its own picks cause, since a run the reader asks for owns its graph afresh.
 */
export type ChartIdentityLife = 'every-run' | 'reactive-reruns';

/** Why a cell runs: a change it reacts to, or anything else, such as Run, an edit or a recovery. */
export type ChartRunCause = 'reactive' | 'other';

type ChartIdentity = {
  /** The figure as text, with whatever else its pick reads, such as a native chart's rows. */
  readonly figureText: string;
  readonly optionKey: string;
  readonly bindingId: string;
  readonly generation: number | undefined;
  readonly life: ChartIdentityLife;
};

/** A chart's identity across runs, by cell. */
export function createChartIdentities(readNextId: () => string) {
  const byCell = new Map<string, ChartIdentity>();
  return {
    /**
     * The chart's binding: the last run's while its figure, pick options and incarnation stay the same.
     * @sideEffect Records the cell's chart identity.
     */
    read: (
      cellName: string,
      chart: {
        readonly figureText: string;
        readonly options: ChartPickOptions;
        readonly generation: number | undefined;
        readonly life: ChartIdentityLife;
      }
    ): string => {
      const {figureText, generation, life} = chart;
      const optionKey = JSON.stringify(chart.options);
      const previous = byCell.get(cellName);
      if (
        previous !== undefined &&
        previous.life === life &&
        previous.generation === generation &&
        previous.figureText === figureText &&
        previous.optionKey === optionKey
      ) {
        return previous.bindingId;
      }
      const bindingId = readNextId();
      byCell.set(cellName, {figureText, optionKey, bindingId, generation, life});
      return bindingId;
    },
    /** @sideEffect Forgets a binding that lasts only across reactive reruns, as another run starts. */
    start: (cellName: string, cause: ChartRunCause): void => {
      if (cause !== 'reactive' && byCell.get(cellName)?.life === 'reactive-reruns') {
        byCell.delete(cellName);
      }
    },
    /** @sideEffect Keeps a renamed cell's chart identity under its new name. */
    rename: (from: string, to: string): void => {
      const identity = byCell.get(from);
      byCell.delete(from);
      if (identity !== undefined) {
        byCell.set(to, identity);
      }
    },
    /** @sideEffect Forgets the cell's chart identity. */
    forget: (cellName: string): void => {
      byCell.delete(cellName);
    }
  };
}

/*
 * Helpers.
 */

/** Values as text that tells any two apart, including big integers and non-finite numbers. */
export function writeChartText(value: unknown): string {
  return JSON.stringify(value, replaceUnwritable);
}

/** Spells what `JSON.stringify` can't tell apart or can't write, so two different rows never match. */
function replaceUnwritable(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') {
    return {bigint: String(value)};
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return {number: String(value)};
  }
  return value;
}
