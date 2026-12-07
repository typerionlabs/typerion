const REMEDIES = {
  'run-cell': 'Check the connection, then run the cell again.',
  'retry-runtime': 'Check the connection, then choose Try again.',
  'change-pin':
    'Ask the author to pin an available, browser-compatible package or version in the notebook’s lock.'
};

/** Keeps package identity, the failed source and an actionable remedy together across languages. */
export function describePackageFailure(failure: {
  readonly name: string;
  readonly version: string | undefined;
  readonly source: string;
  readonly reason: string | undefined;
  readonly recovery: keyof typeof REMEDIES;
}): string {
  const label = failure.version === undefined ? failure.name : `${failure.name}@${failure.version}`;
  const detail = failure.reason === undefined ? '' : ` ${failure.reason}`;
  return `Package \`${label}\` couldn’t load from ${failure.source}.${detail} ${describePackageRemedy(failure.recovery)}`;
}

/** The remedy alone, for a failure whose own words already name what didn't load. */
export function describePackageRemedy(recovery: keyof typeof REMEDIES): string {
  return REMEDIES[recovery];
}
