/*
 * Helpers.
 */

/** Takes the notebook’s cell name, not its language-specific import spelling. */
export function describeUnsharedName(owner: string, name: string): string {
  return `Cell \`${owner}\` does not share \`${name}\`.`;
}

/** The remedy follows the cell that owns the value, not the cell that reads it. */
export function describeUnsharedValue(owner: string, name: string, language: 'ts' | 'py'): string {
  const remedy =
    language === 'ts'
      ? 'Export it from that cell to share it.'
      : 'Add it to that cell’s `__all__` to share it.';
  return `${describeUnsharedName(owner, name)} ${remedy}`;
}

/** Computed `__all__` is valid Python, but its names are unknown until it runs. */
export function describeComputedPythonShares(owner: string): string {
  return `Cell \`${owner}\` computes its \`__all__\`, so the checker can’t tell which names it shares. Use a literal list or tuple of names.`;
}
