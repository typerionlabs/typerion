import type {ReactNode} from 'react';
import {useId} from 'react';
import {ProgressBar} from 'react-aria-components';

import {circleGlyph, warningGlyph} from '#/deferredGlyphs.tsx';
import {checkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {Spinner} from '#/Spinner.tsx';
import {steps as stepsRecipe} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type Step = {
  readonly label: string;
} & (
  | {readonly state: 'not-started' | 'in-progress' | 'done'}
  | {readonly state: 'failed'; readonly message: ReactNode}
);

/*
 * Components.
 */

/** Noninteractive progress. The caller owns announcements so a step change has only one voice. */
export function Steps({label, steps}: {label: string; steps: readonly Step[]}) {
  const styles = stepsRecipe();
  const descriptionId = useId();
  return (
    <div className={styles.root}>
      <ol role="list" aria-label={label} className={styles.list}>
        {steps.map((step, index) => (
          <li
            key={step.label}
            className={styles.item}
            data-state={step.state}
            aria-current={step.state === 'in-progress' ? 'step' : undefined}
            aria-describedby={step.state === 'failed' ? `${descriptionId}-${index}` : undefined}
          >
            {step.state === 'in-progress' ? (
              <ProgressBar aria-label={step.label} isIndeterminate className={styles.marker}>
                <Spinner />
              </ProgressBar>
            ) : (
              <span className={styles.marker}>
                <Icon glyph={computeGlyph(step.state)} size="text" />
              </span>
            )}
            <span>{step.label}</span>
            <span className={styles.hidden}>{describeState(step.state)}</span>
          </li>
        ))}
      </ol>
      {steps.map((step, index) =>
        step.state === 'failed' ? (
          <p key={step.label} id={`${descriptionId}-${index}`} className={styles.message}>
            {step.message}
          </p>
        ) : undefined
      )}
    </div>
  );
}

/*
 * Helpers.
 */

function computeGlyph(state: Exclude<Step['state'], 'in-progress'>) {
  if (state === 'done') {
    return checkGlyph;
  }
  return state === 'failed' ? warningGlyph : circleGlyph;
}

function describeState(state: Step['state']): string {
  switch (state) {
    case 'not-started':
      return 'Not started';
    case 'in-progress':
      return 'In progress';
    case 'done':
      return 'Done';
    case 'failed':
      return 'Failed';
  }
}
