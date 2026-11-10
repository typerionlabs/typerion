/** PEP 503 makes case and runs of hyphens, underscores and dots one distribution identity. */
export function normalizePythonPackageName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}
