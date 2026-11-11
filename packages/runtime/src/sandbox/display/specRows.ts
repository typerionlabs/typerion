/*
 * A Vega-Lite spec's rows, marked with their source position so a drawn mark identifies its picked row.
 */

/*
 * Types.
 */

export type SpecRow = Readonly<Record<string, unknown>>;

/*
 * Constants.
 */

/** The field each row carries its place in, which a mark drawn from it keeps in its datum. */
const ROW_FIELD = '__row';

/*
 * Helpers.
 */

/** A Vega-Lite spec's rows: its inline values, or the dataset an Altair chart names. */
export function readSpecRows(spec: SpecRow): readonly SpecRow[] | undefined {
  const rows = findRows(spec);
  return Array.isArray(rows) &&
    rows.every(row => typeof row === 'object' && row !== null && !Array.isArray(row))
    ? (rows as readonly SpecRow[])
    : undefined;
}

/** Whether a spec holds its rows itself, inline or as an Altair dataset, even none, rather than a URL's. */
export function checkHoldsRows(spec: SpecRow): boolean {
  return Array.isArray(findRows(spec));
}

/** Chooses a marker that does not replace a field or a transform named in the authored spec. */
export function computeRowField(spec: SpecRow): string {
  const serialized = JSON.stringify(spec);
  const candidate = {name: ROW_FIELD};
  while (serialized.includes(JSON.stringify(candidate.name))) {
    candidate.name = `_${candidate.name}`;
  }
  return candidate.name;
}

/** The spec with each source row marked with its place, or as it is without rows. */
export function markSpecRows(spec: Record<string, unknown>): Record<string, unknown> {
  const rows = readSpecRows(spec);
  if (rows === undefined || rows.length === 0) {
    return spec;
  }
  const rowField = computeRowField(spec);
  const marked = rows.map((row, index) => ({...row, [rowField]: index}));
  const data = spec.data as {values?: unknown; name?: unknown};
  if (data.values !== undefined) {
    return {...spec, data: {...data, values: marked}};
  }
  const datasets = spec.datasets as Readonly<Record<string, unknown>>;
  return {...spec, datasets: {...datasets, [String(data.name)]: marked}};
}

function findRows(spec: SpecRow): unknown {
  const data = spec.data as {values?: unknown; name?: unknown} | undefined;
  const datasets = spec.datasets as Readonly<Record<string, unknown>> | undefined;
  return data?.values ?? (typeof data?.name === 'string' ? datasets?.[data.name] : undefined);
}
