/*
 * Helpers.
 */

/** The preview of the value `name` among a value tree's top rows in `container`, at rest or not. */
export function readInspectedValue(container: Element | null, name: string): string | undefined {
  const prefix = `${name} = `;
  // A resting row that opens is named by its control, and every other row by itself.
  const labels = [
    ...(container?.querySelectorAll('[role="row"][aria-level="1"], [role="listitem"]') ?? [])
  ].map(
    row => row.getAttribute('aria-label') ?? row.querySelector('button')?.getAttribute('aria-label') ?? ''
  );
  return labels.find(label => label.startsWith(prefix))?.slice(prefix.length);
}
