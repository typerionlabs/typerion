/*
 * A chart's name for a screen reader when its author gives it no alt and no title: read from what it
 * draws, its axes' titles, as "Chart of High (°C) by Day", so a reader hears more than "Chart".
 */

/*
 * Constants.
 */

const UNNAMED_CHART = 'Chart';

/** A chart's name from its axes' titles, the value first, or a plain name when it has neither. */
export function computeAxesName(x: string | undefined, y: string | undefined): string {
  const across = x?.trim() ?? '';
  const along = y?.trim() ?? '';
  if (across !== '' && along !== '') {
    return `${UNNAMED_CHART} of ${along} by ${across}`;
  }
  const only = along === '' ? across : along;
  return only === '' ? UNNAMED_CHART : `${UNNAMED_CHART} of ${only}`;
}
