const PREFIX = 'typerion:draft-heading:';
const MAX_NOTEBOOK_CHARACTERS = 256 * 1024;
const MAX_PRESENTATION_CHARACTERS = 1024 * 1024;

/**
 * Presentation stays in session storage, separate from durable journals.
 * @sideEffect Evicts optional snapshots before writing.
 */
export function writeDraftPresentation(key: string, value: string): void {
  try {
    const notebookKey = key.replace(/:cells$/, '');
    const sibling = key === notebookKey ? `${key}:cells` : notebookKey;
    const notebookSize = value.length + (sessionStorage.getItem(sibling)?.length ?? 0);
    if (notebookSize > MAX_NOTEBOOK_CHARACTERS) {
      return;
    }
    const keys = Array.from({length: sessionStorage.length}, (_, index) => sessionStorage.key(index)).filter(
      (entry): entry is string => entry !== null && entry.startsWith(PREFIX) && entry !== key
    );
    const sizes = keys.map(entry => ({key: entry, size: sessionStorage.getItem(entry)?.length ?? 0}));
    let total = value.length + sizes.reduce((sum, entry) => sum + entry.size, 0);
    for (const entry of sizes) {
      if (total <= MAX_PRESENTATION_CHARACTERS) {
        break;
      }
      if (entry.key === sibling) {
        continue;
      }
      sessionStorage.removeItem(entry.key);
      total -= entry.size;
    }
    sessionStorage.setItem(key, value);
  } catch {
    // The durable source remains authoritative when optional presentation is refused.
  }
}
