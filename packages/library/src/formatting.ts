import {formatExactNumber, toSuperscript} from '@typerionlabs/format/numbers';

import type {ConstantDefinition} from '#/types/constants.ts';

/*
 * Constants.
 */

const UNIT_SYMBOLS: Readonly<Record<string, string>> = {
  deg: '°',
  "'": '′',
  "''": '″',
  Cel: '°C',
  '[degF]': '°F'
};
const ANGLE_SYMBOLS: Readonly<Record<string, true>> = {'°': true, '′': true, '″': true};
const STATUS_LABELS = {
  mathematical: 'Mathematical.',
  defined: 'Exact by definition.',
  nominal: 'Exact by convention (nominal).'
};

/*
 * Helpers.
 */

/** Shows catalog values with English decimal notation and exact precision. */
export function formatValue(value: number): string {
  return formatExactNumber(value, 'en-US');
}

/** Joins plane-angle symbols directly to the value and separates other units with a space. */
export function joinUnit(valueText: string, unit: string): string {
  if (unit === '') {
    return valueText;
  }
  return Object.hasOwn(ANGLE_SYMBOLS, unit) ? `${valueText}${unit}` : `${valueText} ${unit}`;
}

/** Renders UCUM exponents and familiar angle and temperature symbols, preserving unknown units. */
export function formatUnit(ucum: string): string {
  if (ucum === '1') {
    return '';
  }
  const symbol = UNIT_SYMBOLS[ucum];
  if (Object.hasOwn(UNIT_SYMBOLS, ucum) && symbol !== undefined) {
    return symbol;
  }
  return ucum
    .replaceAll('.', '·')
    .replace(
      /([A-Za-z\]])(-?\d+)/g,
      (_, unit: string, exponent: string) => `${unit}${toSuperscript(exponent)}`
    );
}

/** Keeps source and value status together in the article and its Markdown view. */
export function formatConstantSource(constant: ConstantDefinition): string {
  const {provenance} = constant;
  return `${provenance.edition}, ${provenance.entryLabel ?? provenance.entry}. ${formatValueStatus(constant)}`;
}

function formatValueStatus(constant: ConstantDefinition): string {
  const {status} = constant;
  if (status.kind === 'measured') {
    const uncertainty = joinUnit(formatValue(status.uncertainty), formatUnit(constant.unit));
    return `Measured. Standard uncertainty: ${uncertainty}.`;
  }
  if (status.kind === 'derived') {
    return `Exact, derived from defined values: ${status.expression}.`;
  }
  return STATUS_LABELS[status.kind];
}
