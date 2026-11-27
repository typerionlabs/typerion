/** The same remedy accompanies a missing HTML view during checking and running. */
export function describeMissingHtmlView(helper: string): string {
  return `\`${helper}\` needs an HTML view. Choose Add HTML view, then run the cell.`;
}
