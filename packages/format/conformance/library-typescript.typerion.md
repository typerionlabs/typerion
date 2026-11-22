---
typerion: 1
title: "Phyllotaxis"
summary: "The golden angle, and why sunflower seeds spiral."
---

<!-- cell intro -->
A sunflower grows its seeds one at a time at the centre of the head. Each new seed pushes the
older ones outward, and each one sits turned by the same angle from the seed before it. That one
angle decides the whole pattern. Try changing it.

```ts {#seeds read=""}
export type Seed = {
  readonly x: number;
  readonly y: number;
  /** The seed's index, from the centre out. */
  readonly index: number;
};

/**
 * Vogel's model: seed n sits at radius √n, turned n times by the divergence angle. The golden angle
 * packs them with no gaps and no straight lines.
 */
export function computeSeeds(count: number, angle: number): readonly Seed[] {
  return Array.from({length: count}, (_, index) => {
    const radius = Math.sqrt(index);
    const theta = index * angle;
    return {x: radius * Math.cos(theta), y: radius * Math.sin(theta), index};
  });
}

/** Draws seeds into a circle of the given radius, filling it whatever their count. */
export function drawSeeds(
  context: CanvasRenderingContext2D,
  seeds: readonly Seed[],
  centreX: number,
  centreY: number,
  radius: number
): void {
  const scale = (radius / Math.sqrt(seeds.length)) * 0.95;
  const dotScale = radius / 320;
  for (const seed of seeds) {
    const size = (1.5 + 3.5 * (seed.index / seeds.length)) * dotScale;
    context.beginPath();
    context.arc(centreX + seed.x * scale, centreY + seed.y * scale, size, 0, Math.PI * 2);
    context.fill();
  }
}
```

<!-- cell what-the-angle-does -->
## What the angle does

Press **play** below and watch the angle swing one degree either side of the golden angle. The seeds
slide into straight arms, then back into the even packing, then into arms curving the other way. A
sunflower that got its angle wrong by a degree would leave gaps.

```ts {#spiral}
import {DEGREES_PER_RADIAN, GOLDEN_ANGLE, RADIANS_PER_DEGREE} from 'typerion:math/constants';
import {play, slider} from 'typerion:input';
import {effect, signal} from 'typerion:signal';
import {canvas, readout} from 'typerion:view';
import {computeSeeds, drawSeeds} from 'cell:seeds';

const SWEEP_DEGREES = 1;
const SWEEP_SECONDS = 8;

/** The turn from one seed to the next. The golden angle is the default. */
export const angle = slider({
  label: 'Angle between seeds',
  min: 120,
  max: 150,
  value: GOLDEN_ANGLE * DEGREES_PER_RADIAN,
  step: 0.001,
  unit: 'deg'
});

export const count = slider({label: 'Seeds', min: 50, max: 2000, value: 600, step: 10});

/** Sweeps the angle a degree either way, to show how little it takes to lose the packing. */
export const sweep = play({label: 'sweep', duration: SWEEP_SECONDS, loop: true});

// The angle the picture is drawn at. While the sweep plays it swings away from the slider's value.
const drawn = signal('');
readout(drawn);

// The slider is the truth whenever the reader touches it: a move stops the sweep, which returns to
// zero, and the picture is drawn at the slider's own angle again.
effect(() => {
  angle.get();
  sweep.stop();
});

// The drawing runs again in place as the sliders move, without re-running the cell.
canvas(({context, width, height, ink}) => {
  const phase = (sweep.get() / SWEEP_SECONDS) * Math.PI * 2;
  const degrees = angle.get() + Math.sin(phase) * SWEEP_DEGREES;
  const seeds = computeSeeds(count.get(), degrees * RADIANS_PER_DEGREE);
  context.fillStyle = ink;
  drawSeeds(context, seeds, width / 2, height / 2, width / 2);
  drawn.set(`${degrees.toFixed(3)}°`);
});
```

```html {for=spiral}
<canvas data-view width="640" height="640"></canvas>
```

```css {for=spiral}
canvas {
  max-width: 480px;
}
```

```ts {#stats read=""}
import {DEGREES_PER_RADIAN, GOLDEN_ANGLE, GOLDEN_RATIO} from 'typerion:math/constants';
import {angle} from 'cell:spiral';

export const goldenDegrees = GOLDEN_ANGLE * DEGREES_PER_RADIAN;

/** The turn between seeds as a fraction of a full circle. */
export const turnFraction = angle.get() / 360;

/** How far the slider sits from the golden angle, in degrees. */
export const offset = angle.get() - goldenDegrees;

/** Where the slider is, relative to the golden angle, as prose. */
export const offsetText =
  Math.abs(offset) < 0.0005
    ? 'exactly there'
    : `${Math.abs(offset).toFixed(3)}° ${offset > 0 ? 'above' : 'below'} it`;

export const phi = GOLDEN_RATIO;
```

<!-- cell what-you-see -->
Each seed sits ${cell.spiral.angle}° round from the one before,
${cell.stats.turnFraction.toFixed(4)} of a full turn. The slider's default,
${cell.stats.goldenDegrees.toFixed(3)}°, is the **golden angle**: a full turn divided by φ², imported
from `typerion:math/constants`. Right now the slider is ${cell.stats.offsetText}.

```ts {#comparison read=""}
/** Three angles that tell the story: two simple fractions of a turn, and the golden angle. */
export const COMPARISON_ANGLES = [
  {degrees: 120, caption: '120°, a third of a turn'},
  {degrees: 135, caption: '135°, three eighths'},
  {degrees: 137.508, caption: '137.508°, the golden angle'}
] as const;
```

<!-- cell why-golden -->
## Why the golden angle

When the angle is a simple fraction of a turn, the seeds line up. A third of a turn puts every third
seed on the same ray, so three straight arms grow and the space between them goes to waste. Three
eighths of a turn makes eight arms. Any fraction with a small denominator makes arms, and every
angle is *close* to some fraction, so arms always start to form at some size.

The golden angle is the angle that stays farthest from every simple fraction for the longest. That is a
property of φ = ${cell.stats.phi.toFixed(6)}, the golden ratio: its continued fraction is all ones, which
makes it the hardest number to approximate with a fraction, and a full turn divided by φ² inherits that.
Seeds placed by it never find a ray to share. Each new seed lands in the largest gap left by the ones
before it, which is why the head fills evenly however many seeds it grows.

Nudge the slider above by a tenth of a degree and the arms come back. The plant does not know any of
this. It only has to keep doing the same thing, and the same thing happens to be the best thing.

```ts {#arms}
import {RADIANS_PER_DEGREE} from 'typerion:math/constants';
import {canvas} from 'typerion:view';
import {COMPARISON_ANGLES} from 'cell:comparison';
import {computeSeeds, drawSeeds} from 'cell:seeds';

const SEEDS = 300;

const CAPTION_HEIGHT = 48;

canvas(({context, width, height, ink}) => {
  const panelWidth = width / COMPARISON_ANGLES.length;
  const radius = Math.min(panelWidth, height - CAPTION_HEIGHT) / 2;
  context.fillStyle = ink;
  // The canvas shows at under half its size on a phone, so the caption is set large.
  context.font = '30px system-ui, sans-serif';
  context.textAlign = 'center';
  for (const [index, {degrees, caption}] of COMPARISON_ANGLES.entries()) {
    const centreX = panelWidth * (index + 0.5);
    drawSeeds(context, computeSeeds(SEEDS, degrees * RADIANS_PER_DEGREE), centreX, radius, radius);
    context.fillText(caption, centreX, height - 12);
  }
});
```

```html {for=arms}
<canvas data-view width="960" height="400"></canvas>
```
