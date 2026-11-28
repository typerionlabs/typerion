---
typerion: 1
title: "Phyllotaxis"
summary: "How the angle between successive seeds changes a sunflower-like pattern in a geometric model."
---

<!-- cell intro -->
Sunflower seeds form spirals that a geometric model can imitate. Each seed is placed farther from
the center, at a fixed angle from the seed before it. Change that angle below to see seeds spread
across the disk or line up along a few arms.

```ts {#seeds read=""}
export type Seed = {
  readonly x: number;
  readonly y: number;
  /** The seed's index, from the center out. */
  readonly index: number;
};

/**
 * Vogel's model: seed n sits at radius √n, turned n times by the divergence angle. The golden angle
 * spreads the seeds around the head rather than lining them up on a few rays.
 */
export function computeSeeds(count: number, angle: number): readonly Seed[] {
  return Array.from({length: count}, (_, index) => {
    const radius = Math.sqrt(index);
    const theta = index * angle;
    return {x: radius * Math.cos(theta), y: radius * Math.sin(theta), index};
  });
}

/** Draws seeds at a scale that fits their outer edge within the given radius. */
export function drawSeeds(
  context: CanvasRenderingContext2D,
  seeds: readonly Seed[],
  centerX: number,
  centerY: number,
  radius: number
): void {
  const scale = (radius / Math.sqrt(seeds.length)) * 0.95;
  const dotScale = radius / 320;
  for (const seed of seeds) {
    const size = (1.5 + 3.5 * (seed.index / seeds.length)) * dotScale;
    context.beginPath();
    context.arc(centerX + seed.x * scale, centerY + seed.y * scale, size, 0, Math.PI * 2);
    context.fill();
  }
}
```

<!-- cell what-the-angle-does -->
## What the angle does

Press **Play sweep** below to vary the drawing's angle by one degree on either side of the
**Angle between seeds** setting. At the golden angle, the seeds spread evenly. A degree away, they
form more distinct arms with gaps between them. At the default setting, watch the arms change
direction as the sweep passes through the golden angle. Adjust **Seeds** to compare different counts.

```ts {#spiral}
import {DEGREES_PER_RADIAN, GOLDEN_ANGLE, RADIANS_PER_DEGREE} from 'typerion:constants/math';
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

/** A one-degree sweep reveals how sensitive the pattern is to its angle. */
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
import {DEGREES_PER_RADIAN, GOLDEN_ANGLE, GOLDEN_RATIO} from 'typerion:constants/math';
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
The default angle is ${cell.stats.goldenDegrees.toFixed(3)}°, the **golden angle** rounded for the
slider. It is a full turn divided by φ². **Angle between seeds** is currently
${cell.stats.turnFraction.toFixed(4)} of a full turn, or ${cell.spiral.angle}° when rounded to whole
degrees. The slider is ${cell.stats.offsetText}.

During the sweep, the readout beneath the drawing shows the changing angle to three decimal places.
Moving **Angle between seeds** stops the sweep and returns the drawing to the slider's setting.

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
seed on the same ray, making three straight arms with empty space between them. Three eighths of
a turn makes eight arms. These are the first patterns in the comparison below. An angle close to
a fraction with a small denominator can produce similar arms as the seed count grows.

The golden angle resists close approximation by simple fractions. It comes from the golden ratio,
φ = ${cell.stats.phi.toFixed(6)}. The ratio's continued fraction is all ones, making it hard to
approximate accurately with fractions whose denominators are small. A full turn divided by φ²
inherits that property.

In the ideal model, seed directions never repeat exactly. New seeds fill angular gaps rather than
repeat along a few rays. Together with the outward spacing, this gives the even spread seen above.
The dots still leave spaces. Even spacing is not the same as solid packing.

Nudge **Angle between seeds** above by a tenth of a degree and look for more distinct arms.
Then compare the patterns below: the golden angle spreads seeds between the rays left empty by
the simple fractions. This illustrates the model's geometry, not how a plant chooses its angle.

```ts {#arms}
import {RADIANS_PER_DEGREE} from 'typerion:constants/math';
import {canvas, view} from 'typerion:view';
import {COMPARISON_ANGLES} from 'cell:comparison';
import {computeSeeds, drawSeeds} from 'cell:seeds';

const SEEDS = 300;

const captions = view.ownerDocument.querySelectorAll('.captions span');
for (const [index, {caption}] of COMPARISON_ANGLES.entries()) {
  captions[index]!.textContent = caption;
}

canvas(({context, width, height, ink}) => {
  const panelWidth = width / COMPARISON_ANGLES.length;
  const radius = Math.min(panelWidth, height) / 2;
  context.fillStyle = ink;
  for (const [index, {degrees}] of COMPARISON_ANGLES.entries()) {
    const centerX = panelWidth * (index + 0.5);
    drawSeeds(context, computeSeeds(SEEDS, degrees * RADIANS_PER_DEGREE), centerX, radius, radius);
  }
});
```

```html {for=arms}
<canvas data-view width="960" height="320"></canvas>
<div class="captions"><span></span><span></span><span></span></div>
```

```css {for=arms}
.captions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  text-align: center;
  line-height: 1.125rem;
}
```
