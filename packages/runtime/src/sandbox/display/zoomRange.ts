/**
 * An axis's range zoomed by `scale` around the point at `fraction` along it, from its low end, then
 * moved by `shift` of the new range's width toward its high end. A scale above 1 zooms in.
 */
export function computeZoomedRange(
  range: readonly [number, number],
  fraction: number,
  scale: number,
  shift: number
): [number, number] {
  const width = (range[1] - range[0]) / scale;
  const anchor = range[0] + fraction * (range[1] - range[0]);
  const start = anchor - fraction * width + shift * width;
  return [start, start + width];
}
