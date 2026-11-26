/*
 * Image URLs are eager metadata, apart from the drawing readers that load JSON on demand. Importing
 * one never imports a figure's bytes or makes its drawing reader eager.
 */

/*
 * Constants.
 */

const IMAGES: Readonly<Record<string, string>> = import.meta.glob<string>('./records/*/*/figures/*.svg', {
  query: '?url&no-inline',
  import: 'default',
  eager: true
});

/*
 * Helpers.
 */

/** The native image URL of a saved figure, or `undefined` when this library build has no such image. */
export function computeLibraryRecordedImageURL(
  workspace: string,
  name: string,
  hash: string
): string | undefined {
  const path = `./records/${workspace}/${name}/figures/${hash}.svg`;
  return Object.hasOwn(IMAGES, path) ? IMAGES[path] : undefined;
}
