import type {CSSProperties, ReactNode} from 'react';
import {useId} from 'react';
import {Label, Meter as AriaMeter} from 'react-aria-components';

import {METER_FILL_VAR} from '#/theme/controlVars.ts';
import {meter} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

/** Holds a line's height while its words are still unknown. */
const RESERVED_LINE = ' ';

/*
 * Components.
 */

/**
 * How much of a known whole is used, such as a day's allowance. While `value` is unknown the same rows
 * draw empty and busy, with no meter role, so nothing announces a made-up zero and nothing moves when the
 * value lands.
 */
export function Meter({
  label,
  value,
  maxValue,
  valueText,
  detail,
  tone
}: {
  readonly label: string;
  /** How much is used, or `undefined` while it is still unknown. */
  readonly value: number | undefined;
  readonly maxValue: number;
  /** What is shown beside the label and announced, such as "8 of 30 min used". */
  readonly valueText: string | undefined;
  /** The muted line beneath the bar, which describes the meter. */
  readonly detail?: ReactNode;
  readonly tone?: 'standard' | 'warning';
}) {
  const styles = meter({tone});
  const detailId = useId();
  const detailLine =
    detail === undefined ? undefined : (
      <span id={detailId} className={styles.detail}>
        {detail}
      </span>
    );
  if (value === undefined) {
    return (
      <div className={styles.root} aria-busy="true">
        <div className={styles.meter}>
          <span className={styles.head}>
            <span className={styles.label}>{label}</span>
            <span className={styles.value}>{RESERVED_LINE}</span>
          </span>
          <span className={styles.track} />
        </div>
        {detailLine}
      </div>
    );
  }
  // A meter's children are presentational, so the line beneath sits outside it and describes it.
  return (
    <div className={styles.root}>
      <AriaMeter
        className={styles.meter}
        value={value}
        maxValue={maxValue}
        valueLabel={valueText}
        aria-describedby={detail === undefined ? undefined : detailId}
      >
        {({percentage}) => (
          <>
            <span className={styles.head}>
              <Label className={styles.label}>{label}</Label>
              <span className={styles.value}>{valueText ?? RESERVED_LINE}</span>
            </span>
            <span className={styles.track}>
              <span className={styles.fill} style={{[METER_FILL_VAR]: `${percentage}%`} as CSSProperties} />
            </span>
          </>
        )}
      </AriaMeter>
      {detailLine}
    </div>
  );
}
