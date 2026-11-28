---
typerion: 1
title: "Orbits"
summary: "How an orbit's shape sets a planet's speed, and how its size sets the length of a year."
---

<!-- cell intro -->
Planets move faster near the Sun and take longer to complete larger orbits. Kepler's three laws
connect these changes to the geometry of an ellipse. Vary the shape and size below, then compare
the eight planets' approximate positions over time.

In 1609 Johannes Kepler published his first two laws from Tycho Brahe's measurements of Mars.
Ten years later he published the third, relating a planet's year to the size of its orbit.
Newton later showed how all three follow from gravity.

```ts {#kepler read=""}
import {ASTRONOMICAL_UNIT, JULIAN_YEAR, NOMINAL_SOLAR_MASS_PARAMETER} from 'typerion:constants/astronomy';

const NEWTON_STEPS = 30;
const NEWTON_TOLERANCE = 1e-12;

/**
 * Solves Kepler's equation, M = E − e sin E, for eccentric anomaly from mean anomaly, both in radians.
 * Newton's method starts from JPL's recommended approximation.
 */
export function solveEccentricAnomaly(meanAnomaly: number, eccentricity: number): number {
  let anomaly = meanAnomaly + eccentricity * Math.sin(meanAnomaly);
  for (let step = 0; step < NEWTON_STEPS; step += 1) {
    const change =
      (meanAnomaly - (anomaly - eccentricity * Math.sin(anomaly))) / (1 - eccentricity * Math.cos(anomaly));
    anomaly += change;
    if (Math.abs(change) < NEWTON_TOLERANCE) {
      break;
    }
  }
  return anomaly;
}

/** A planet's place in the plane of its orbit, the Sun at the origin and perihelion along +x. */
export function placeInOrbit(semiMajorAxis: number, eccentricity: number, eccentricAnomaly: number): readonly [number, number] {
  return [
    semiMajorAxis * (Math.cos(eccentricAnomaly) - eccentricity),
    semiMajorAxis * Math.sqrt(1 - eccentricity ** 2) * Math.sin(eccentricAnomaly)
  ];
}

/** How many times faster a planet moves at its closest than at its farthest. */
export function computeSpeedRatio(eccentricity: number): number {
  return (1 + eccentricity) / (1 - eccentricity);
}

/** A planet's year, in years, at a distance in astronomical units: Newton's form of Kepler's third law. */
export function computePeriodYears(semiMajorAxisAu: number): number {
  const meters = semiMajorAxisAu * ASTRONOMICAL_UNIT;
  return (2 * Math.PI * Math.sqrt(meters ** 3 / NOMINAL_SOLAR_MASS_PARAMETER)) / JULIAN_YEAR;
}
```

<!-- cell equal-areas -->
## Shape and speed along an ellipse

Kepler's first law describes the orbit's shape: an ellipse with the Sun at one of its two foci.
Move **Eccentricity** to stretch the orbit. At 0 it is a circle. At 0.9 it is as elongated as many
comets' orbits, though the planets' own are all nearly round. To locate the planet at each moment, the
figure solves Kepler's equation, $M = E - e \sin E$, where $M$ grows evenly with time and $E$ is the
eccentric anomaly, an angle used to locate the planet on the ellipse.

The second law describes how the speed changes. A line from the Sun to the planet sweeps out equal
areas in equal times. The figure divides the planet's year into twelve equal intervals and shades
alternate slices. Near the Sun, each slice is short and wide: the planet covers more of its path in
the same time, so it moves faster. Farther out, the slices are long and narrow, and it moves more slowly.

```ts {#orbit}
import {play, slider} from 'typerion:input';
import {signal} from 'typerion:signal';
import {canvas, caption, legend, readout} from 'typerion:view';
import {computeSpeedRatio, placeInOrbit, solveEccentricAnomaly} from 'cell:kepler';

export const eccentricity = slider({label: 'Eccentricity', min: 0, max: 0.9, value: 0.6, step: 0.01});
const ORBIT_SECONDS = 12;
export const time = play({label: 'orbit', duration: ORBIT_SECONDS, loop: true, autoplay: true});

/** The year is cut into this many equal times, and each slice shaded as the planet sweeps it. */
const WEDGES = 12;
const WEDGE_STEPS = 24;
const MARGIN = 24;
const SUN_RADIUS = 10;
const PLANET_RADIUS = 7;

const said = signal('');
readout(said);

canvas(({context, width, height, color}) => {
  const e = eccentricity.get();
  const minor = Math.sqrt(1 - e ** 2);
  // The largest ellipse that fits: the Sun sits at a focus, so the ellipse is centered off the Sun.
  const scale = Math.min((width - MARGIN * 2) / 2, (height - MARGIN * 2) / (2 * minor));
  const centerX = width / 2;
  const centerY = height / 2;
  const sunX = centerX + e * scale;
  const toCanvas = ([x, y]: readonly [number, number]) => [sunX + x * scale, centerY - y * scale] as const;
  const at = (fraction: number) => toCanvas(placeInOrbit(1, e, solveEccentricAnomaly(fraction * Math.PI * 2, e)));

  // Every other equal time, shaded: the slices differ in shape but not in area.
  context.fillStyle = color('blue');
  context.globalAlpha = 0.16;
  for (let wedge = 0; wedge < WEDGES; wedge += 2) {
    context.beginPath();
    context.moveTo(sunX, centerY);
    for (let step = 0; step <= WEDGE_STEPS; step += 1) {
      const [x, y] = at((wedge + step / WEDGE_STEPS) / WEDGES);
      context.lineTo(x, y);
    }
    context.closePath();
    context.fill();
  }
  context.globalAlpha = 1;

  context.strokeStyle = color('grey');
  context.lineWidth = 2;
  context.beginPath();
  context.ellipse(centerX, centerY, scale, scale * minor, 0, 0, Math.PI * 2);
  context.stroke();

  context.fillStyle = color('orange');
  context.beginPath();
  context.arc(sunX, centerY, SUN_RADIUS, 0, Math.PI * 2);
  context.fill();

  const [planetX, planetY] = at(time.get() / ORBIT_SECONDS);
  context.fillStyle = color('blue');
  context.beginPath();
  context.arc(planetX, planetY, PLANET_RADIUS, 0, Math.PI * 2);
  context.fill();

  const ratio = computeSpeedRatio(e);
  said.set(
    ratio < 1.005
      ? 'a circle: the same speed all the way around'
      : `closest to the Sun it moves ${ratio.toFixed(ratio < 10 ? 2 : 1)} times as fast as when farthest`
  );
});

legend([
  {ink: 'orange', label: 'the Sun'},
  {ink: 'blue', label: 'the planet, and every other twelfth of its year'},
  {ink: 'grey', label: 'its orbit'}
]);
caption('One orbit divided into twelve equal time intervals. Each shaded slice has the same area, even as Eccentricity changes its shape.');
```

```html {for=orbit}
<canvas data-view width="640" height="480"></canvas>
```

```css {for=orbit}
canvas {
  max-width: 560px;
}
```

<!-- cell speed-ratio -->
The readout compares the speed nearest the Sun with the speed farthest away. Their ratio depends on
the eccentricity:

$$\frac{v_\text{nearest}}{v_\text{farthest}} = \frac{1 + e}{1 - e}, \quad e = ${cell.orbit.eccentricity}$$

```ts {#planets read=""}
/** One planet's orbit, as JPL fits it for 1800 to 2050, with the angles in degrees. */
export type Planet = {
  readonly name: string;
  readonly semiMajorAxisAu: number;
  readonly eccentricity: number;
  readonly inclination: number;
  /** Where it is on 1 January 2000, its mean longitude, and how far that moves in a century. */
  readonly meanLongitude: number;
  readonly meanLongitudePerCentury: number;
  readonly perihelionLongitude: number;
  readonly ascendingNodeLongitude: number;
};

// JPL's Keplerian elements, Table 1 of "Approximate Positions of the Planets" (Standish), for the
// mean ecliptic and equinox of J2000. A work of the US government, so in the public domain. The Earth's
// row is the Earth-Moon barycenter.
export const planets: readonly Planet[] = [
  {name: 'Mercury', semiMajorAxisAu: 0.38709927, eccentricity: 0.20563593, inclination: 7.00497902, meanLongitude: 252.2503235, meanLongitudePerCentury: 149472.67411175, perihelionLongitude: 77.45779628, ascendingNodeLongitude: 48.33076593},
  {name: 'Venus', semiMajorAxisAu: 0.72333566, eccentricity: 0.00677672, inclination: 3.39467605, meanLongitude: 181.9790995, meanLongitudePerCentury: 58517.81538729, perihelionLongitude: 131.60246718, ascendingNodeLongitude: 76.67984255},
  {name: 'Earth', semiMajorAxisAu: 1.00000261, eccentricity: 0.01671123, inclination: -0.00001531, meanLongitude: 100.46457166, meanLongitudePerCentury: 35999.37244981, perihelionLongitude: 102.93768193, ascendingNodeLongitude: 0},
  {name: 'Mars', semiMajorAxisAu: 1.52371034, eccentricity: 0.0933941, inclination: 1.84969142, meanLongitude: -4.55343205, meanLongitudePerCentury: 19140.30268499, perihelionLongitude: -23.94362959, ascendingNodeLongitude: 49.55953891},
  {name: 'Jupiter', semiMajorAxisAu: 5.202887, eccentricity: 0.04838624, inclination: 1.30439695, meanLongitude: 34.39644051, meanLongitudePerCentury: 3034.74612775, perihelionLongitude: 14.72847983, ascendingNodeLongitude: 100.47390909},
  {name: 'Saturn', semiMajorAxisAu: 9.53667594, eccentricity: 0.05386179, inclination: 2.48599187, meanLongitude: 49.95424423, meanLongitudePerCentury: 1222.49362201, perihelionLongitude: 92.59887831, ascendingNodeLongitude: 113.66242448},
  {name: 'Uranus', semiMajorAxisAu: 19.18916464, eccentricity: 0.04725744, inclination: 0.77263783, meanLongitude: 313.23810451, meanLongitudePerCentury: 428.48202785, perihelionLongitude: 170.9542763, ascendingNodeLongitude: 74.01692503},
  {name: 'Neptune', semiMajorAxisAu: 30.06992276, eccentricity: 0.00859048, inclination: 1.77004347, meanLongitude: -55.12002969, meanLongitudePerCentury: 218.45945325, perihelionLongitude: 44.96476227, ascendingNodeLongitude: 131.78422574}
];

/** A planet's year as measured: a full turn of its mean longitude, from JPL's rate. */
export function computeMeasuredYears(planet: Planet): number {
  return 36000 / planet.meanLongitudePerCentury;
}
```

<!-- cell third-law -->
## A year for every distance

Kepler's third law relates the size of an orbit to the length of its year: $T^2 \propto a^3$.
Here $a$ is the semimajor axis, half the ellipse's longest diameter. On log scales, the relation is a
straight line, with the planets lying close to it, from Mercury's 88 days to Neptune's 165 years.
Newton's law of gravity gives the period below when the planet's mass is negligible beside the Sun's:

$$T = 2\pi \sqrt{\frac{a^3}{G M_\odot}}$$

Move **Distance from the Sun** between the planets. The readout gives the year for an orbit of that
size in this model. The line follows the formula, while the dots use periods derived from JPL's
fitted longitude rates [@standish1992, Table 1].

The line and dots agree to within 0.07% for all eight planets. Jupiter differs by 0.045%. Both
Jupiter and the Sun orbit their shared center of mass. Including Jupiter's mass shortens its year
by about 0.05% compared with a negligible-mass planet, helping explain the difference. Uranus and
Neptune differ a little more, so this simple model does not account for every departure.

```ts {#periods}
import {slider} from 'typerion:input';
import {signal} from 'typerion:signal';
import {canvas, caption, legend, readout} from 'typerion:view';
import {computePeriodYears} from 'cell:kepler';
import {computeMeasuredYears, planets} from 'cell:planets';

export const distance = slider({label: 'Distance from the Sun', min: 0.3, max: 40, value: 1, step: 0.01, unit: 'au', scale: 'log'});

const NEAREST = 0.3;
const FARTHEST = 40;
const SHORTEST = 0.1;
const LONGEST = 300;
const MARGIN = 48;
const DOT_RADIUS = 6;

const said = signal('');
readout(said);

canvas(({context, width, height, color}) => {
  const right = width - MARGIN;
  const bottom = height - MARGIN;
  // Both axes on log scales, where a power law is a straight line.
  const xOf = (au: number) => MARGIN + (Math.log(au / NEAREST) / Math.log(FARTHEST / NEAREST)) * (right - MARGIN);
  const yOf = (years: number) => bottom - (Math.log(years / SHORTEST) / Math.log(LONGEST / SHORTEST)) * (bottom - MARGIN);

  context.strokeStyle = color('grey');
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(xOf(NEAREST), yOf(computePeriodYears(NEAREST)));
  context.lineTo(xOf(FARTHEST), yOf(computePeriodYears(FARTHEST)));
  context.stroke();

  context.font = '15px system-ui, sans-serif';
  context.textBaseline = 'middle';
  for (const planet of planets) {
    const x = xOf(planet.semiMajorAxisAu);
    const y = yOf(computeMeasuredYears(planet));
    context.fillStyle = color('blue');
    context.beginPath();
    context.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = color('grey');
    context.textAlign = 'right';
    context.fillText(planet.name, x - DOT_RADIUS - 6, y - 10);
  }

  const au = distance.get();
  const years = computePeriodYears(au);
  context.strokeStyle = color('orange');
  context.lineWidth = 2.5;
  context.beginPath();
  context.arc(xOf(au), yOf(years), DOT_RADIUS + 5, 0, Math.PI * 2);
  context.stroke();

  context.fillStyle = color('grey');
  context.textAlign = 'left';
  context.textBaseline = 'top';
  context.fillText(`${NEAREST} au`, MARGIN, bottom + 12);
  context.textAlign = 'right';
  context.fillText(`${FARTHEST} au`, right, bottom + 12);

  said.set(`an orbit with semimajor axis ${formatNumber(au)} au takes ${formatYears(years)}`);
});

function formatNumber(value: number): string {
  return value < 10 ? value.toFixed(2) : value.toFixed(1);
}

function formatYears(years: number): string {
  if (years < 1) {
    return `${Math.round(years * 365.25)} days`;
  }
  return `${formatNumber(years)} years`;
}

legend([
  {ink: 'blue', label: 'the planets, from JPL’s fitted rates'},
  {ink: 'grey', label: 'Kepler’s third law, from the Sun’s mass alone'},
  {ink: 'orange', label: 'the distance the slider picks'}
]);
caption('Orbital period against semimajor axis on log scales. The planets lie close to the line predicted from the Sun’s mass alone.');
```

```html {for=periods}
<canvas data-view width="640" height="480"></canvas>
```

```css {for=periods}
canvas {
  max-width: 560px;
}
```

<!-- cell outro -->
## Nearly flat

The period chart compares orbital sizes and years. The view below adds the orbits' tilts. Drag it
edge-on to see how nearly they share a plane, inherited from the spinning disk in which the planets
formed. Mercury tilts most, by 7°.

Neptune, discovered in 1846, completed its first orbit since then in 2011. Select **Outer** under
**Planets** and increase **Years per second** to follow it. Deselect both groups to leave only the Sun.
The ellipses use the first figure's geometry, with sizes, tilts and motion from JPL's fitted elements
and rates. The model holds the orbital shapes and tilts fixed rather than including their slow drift.

```ts {#system}
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {Line2} from 'three/addons/lines/Line2.js';
import {LineGeometry} from 'three/addons/lines/LineGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import type {InkName} from 'typerion:view';
import {multiselect, play, slider} from 'typerion:input';
import {effect, signal, untrack} from 'typerion:signal';
import {caption, legend, readout, reducedMotion, size, view} from 'typerion:view';
import {placeInOrbit, solveEccentricAnomaly} from 'cell:kepler';
import {computeMeasuredYears, planets} from 'cell:planets';
import type {Planet} from 'cell:planets';

export const shownSets = multiselect({
  label: 'Planets',
  options: [
    {value: 'inner', label: 'Inner'},
    {value: 'outer', label: 'Outer'}
  ],
  value: ['inner']
});
// On a log scale, since a year of Neptune's is 700 of Mercury's. It starts slow enough to follow the inner planets.
export const speed = slider({label: 'Years per second', min: 0.05, max: 20, value: 0.125, scale: 'log'});
export const time = play({label: 'time', autoplay: true});

const SETS = {
  inner: ['Mercury', 'Venus', 'Earth', 'Mars'],
  outer: ['Jupiter', 'Saturn', 'Uranus', 'Neptune']
} as const;
/**
 * JPL fits the elements for 1800 to 2050. The years start in 1846, when Neptune was found, which
 * leaves room for its whole 165-year orbit, and start again at 2050.
 */
const FIRST_YEAR = 1846;
const LAST_YEAR = 2050;
const SPAN_YEARS = LAST_YEAR - FIRST_YEAR;
/** The year of JPL's elements, J2000, from which every planet's place is counted. */
const ELEMENTS_YEAR = 2000;
const MONTHS_PER_YEAR = 12;
/** Below this many years a second, the month turns slowly enough to read. */
const MONTH_READABLE_BELOW = 0.25;
/** How far the view reaches, in astronomical units, when no planet is shown: the inner planets' reach. */
const EMPTY_REACH_AU = 1.7;
/** CSS pixels across the Sun and a planet. They keep that size at any reach and any zoom, so close planets stay apart. */
const SUN_DOT = 16;
const PLANET_DOT = 10;
const FIELD_OF_VIEW = 40;
const DISC_TEXTURE_PX = 64;
/** Seconds a finished year's ring takes to fade, at any speed. */
const LAP_FADE_SECONDS = 0.5;
/** How long a pick takes to zoom to its planets. */
const ZOOM_MS = 600;
/** How near and how far the reader may zoom, as shares of the first distance. */
const NEAREST_ZOOM = 0.05;
const FARTHEST_ZOOM = 2;
const ORBIT_POINTS = 256;
const TRAIL_POINTS = 128;
/** CSS pixels: wide enough to read over the orbit's hairline on a phone. */
const TRAIL_WIDTH = 2.5;
/** CSS pixels between a planet and its name. */
const LABEL_GAP = 6;
const RADIANS_PER_DEGREE = Math.PI / 180;
const MONTH_NAMES = Array.from({length: MONTHS_PER_YEAR}, (_, month) =>
  new Date(Date.UTC(FIRST_YEAR, month)).toLocaleString('en', {month: 'short', timeZone: 'UTC'})
);

const said = signal('');
readout(said);

const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
view.append(renderer.domElement);

// Every planet is built once, in astronomical units, and the picked sets show or hide them. The
// system is scaled to fit what is shown, so a pick zooms while the view keeps the reader's turn.
const [orange, blue, gray] = [readInk('orange'), readInk('blue'), readInk('grey')];
const scene = new THREE.Scene();
const system = new THREE.Group();
scene.add(system);
const disc = drawDisc();
system.add(makeDot(orange, SUN_DOT));
const trailMaterial = new LineMaterial({linewidth: TRAIL_WIDTH, vertexColors: true});
// The trail fades from the orbit's gray where this year began to the planet's blue where it is now.
const trailColors = Array.from({length: TRAIL_POINTS + 1}, (_, index) => gray.clone().lerp(blue, index / TRAIL_POINTS).toArray()).flat();
const bodies = planets.map(planet => {
  const points = Array.from({length: ORBIT_POINTS + 1}, (_, index) => placeInSpace(planet, solveEccentricAnomaly((index / ORBIT_POINTS) * Math.PI * 2, planet.eccentricity)));
  const orbit = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({color: gray}));
  const trail = new LineGeometry();
  trail.setPositions(new Float32Array((TRAIL_POINTS + 1) * 3));
  trail.setColors(trailColors);
  const trailLine = new Line2(trail, trailMaterial);
  // The trail moves every frame, so a bounding sphere computed once would cull it wrongly.
  trailLine.frustumCulled = false;
  // A finished year's ring, which fades as the next year's trail sets out. Every year begins where
  // the planet was in the first year, so the ring is the same one each time.
  const firstAnomaly = (planet.meanLongitude - planet.perihelionLongitude + (planet.meanLongitudePerCentury * (FIRST_YEAR - ELEMENTS_YEAR)) / 100) * RADIANS_PER_DEGREE;
  const lap = new LineGeometry();
  lap.setPositions(Array.from({length: TRAIL_POINTS + 1}, (_, index) => placeInSpace(planet, solveEccentricAnomaly(firstAnomaly + (Math.PI * 2 * index) / TRAIL_POINTS, planet.eccentricity)).toArray()).flat());
  lap.setColors(trailColors);
  const lapLine = new Line2(lap, new LineMaterial({linewidth: TRAIL_WIDTH, vertexColors: true, transparent: true}));
  const marker = makeDot(blue, PLANET_DOT);
  system.add(orbit, lapLine, trailLine, marker);
  // The name is page text over the picture, so it stays upright and sharp however the view turns.
  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = planet.name;
  view.append(label);
  return {planet, orbit, trail, trailLine, lapLine, marker, label};
});

// Looking down at the plane of the Earth's orbit from above and to one side, so the tilts show.
const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 16 / 9, 0.01, 10);
camera.position.set(0, -2.2, 1.2);
const VIEW_DISTANCE = camera.position.length();
camera.up.set(0, 0, 1);
camera.lookAt(0, 0, 0);
// A turntable, as orrery viewers turn: all the way round, and from straight above to edge-on, with
// the Sun at the center and north always up, so the reader never loses their bearings.
const controls = new OrbitControls(camera, renderer.domElement);
// The controls own the canvas's cursor, so they draw the grab, and a stylesheet's would lose to them.
controls.cursorStyle = 'grab';
controls.enablePan = false;
controls.minPolarAngle = 0;
controls.maxPolarAngle = Math.PI / 2;
controls.minDistance = VIEW_DISTANCE * NEAREST_ZOOM;
controls.maxDistance = VIEW_DISTANCE * FARTHEST_ZOOM;

// The years the clock has run through, added up a frame at a time, so a new speed changes how fast
// time passes from now on rather than moving every planet at once. `let` for the running total.
let elapsedYears = 0;
// The reach the system is scaled to now, and the zoom's next frame, both moving while a zoom eases.
let shownReach: number | undefined;
let zoomFrame = 0;
let lastSeconds = untrack(() => time.get());

const render = (): void => {
  const centuriesFromElements = (FIRST_YEAR + elapsedYears - ELEMENTS_YEAR) / 100;
  for (const {planet, marker, trail, lapLine} of bodies) {
    // How far round its orbit the planet has gone since the first year, and so how far through its current year.
    const traveled = planet.meanLongitudePerCentury * (elapsedYears / 100) * RADIANS_PER_DEGREE;
    const thisYear = traveled % (Math.PI * 2);
    const secondsIntoYear = ((thisYear / (Math.PI * 2)) * computeMeasuredYears(planet)) / untrack(() => speed.get());
    lapLine.material.opacity = traveled < Math.PI * 2 ? 0 : Math.max(0, 1 - secondsIntoYear / LAP_FADE_SECONDS);
    lapLine.visible = marker.visible && lapLine.material.opacity > 0;
    const meanAnomaly = (planet.meanLongitude - planet.perihelionLongitude + planet.meanLongitudePerCentury * centuriesFromElements) * RADIANS_PER_DEGREE;
    const startAnomaly = meanAnomaly - thisYear;
    const points = Array.from({length: TRAIL_POINTS + 1}, (_, index) =>
      placeInSpace(planet, solveEccentricAnomaly(startAnomaly + (thisYear * index) / TRAIL_POINTS, planet.eccentricity))
    );
    writeTrail(trail, points);
    marker.position.copy(points[TRAIL_POINTS] ?? marker.position);
  }
  renderer.render(scene, camera);
  placeLabels();
  said.set(describeMoment());
};
controls.addEventListener('change', render);

effect(() => {
  const shown = shownSets.get().flatMap(set => SETS[set]);
  for (const {planet, orbit, trailLine, marker, label} of bodies) {
    const isShown = (shown as readonly string[]).includes(planet.name);
    orbit.visible = isShown;
    trailLine.visible = isShown;
    marker.visible = isShown;
    label.hidden = !isShown;
  }
  const reaches = bodies.filter(({planet}) => (shown as readonly string[]).includes(planet.name)).map(({planet}) => planet.semiMajorAxisAu * (1 + planet.eccentricity));
  const reach = reaches.length === 0 ? EMPTY_REACH_AU : Math.max(...reaches);
  zoomTo(reach);
});

effect(() => {
  const {width, height} = size.get();
  renderer.setSize(width, height, false);
  trailMaterial.resolution.set(width, height);
  for (const {lapLine} of bodies) {
    lapLine.material.resolution.set(width, height);
  }
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  render();
});

effect(() => {
  const seconds = time.get();
  elapsedYears = advanceYears(seconds);
  lastSeconds = seconds;
  // The elements end in 2050, so the clock pauses there, and Play starts again from the first year.
  if (elapsedYears === SPAN_YEARS) {
    time.pause();
  }
  render();
});
effect(() => () => {
  cancelAnimationFrame(zoomFrame);
  controls.dispose();
  renderer.dispose();
});

/** The years reached at `seconds` on the clock. */
function advanceYears(seconds: number): number {
  // A clock sent back to its start, or played again from the end, takes the planets back to the first year.
  if (seconds < lastSeconds || elapsedYears === SPAN_YEARS) {
    return 0;
  }
  return Math.min(SPAN_YEARS, elapsedYears + (seconds - lastSeconds) * untrack(() => speed.get()));
}

/**
 * Eases the system to fit `reach`, and the camera back to its first distance, facing the way the
 * reader turned it. The picks zoom by scaling the system, so a zoom of the reader's own would
 * otherwise crop the new set or shrink it. The first fit, and every fit for a reader who asked for
 * less motion, is immediate.
 * @sideEffect Scales the system, moves the camera, and draws.
 */
function zoomTo(reach: number): void {
  cancelAnimationFrame(zoomFrame);
  const from = {reach: shownReach ?? reach, distance: camera.position.length()};
  if (shownReach === undefined || untrack(() => reducedMotion.get())) {
    showReach(reach, VIEW_DISTANCE);
    return;
  }
  const start = performance.now();
  const step = (now: number): void => {
    const progress = Math.min(1, (now - start) / ZOOM_MS);
    const eased = progress < 0.5 ? 4 * progress ** 3 : 1 - (2 - 2 * progress) ** 3 / 2;
    // Reaches span 1.6 to 30 au, so the zoom moves evenly on a log scale rather than rushing at one end.
    showReach(from.reach * (reach / from.reach) ** eased, from.distance + (VIEW_DISTANCE - from.distance) * eased);
    if (progress < 1) {
      zoomFrame = requestAnimationFrame(step);
    }
  };
  zoomFrame = requestAnimationFrame(step);
}

/** @sideEffect Scales the system, moves the camera, and draws. */
function showReach(reach: number, distance: number): void {
  shownReach = reach;
  system.scale.setScalar(1 / reach);
  camera.position.setLength(distance);
  controls.update();
  render();
}

/** A dot of a fixed size on screen, however near the camera is. */
function makeDot(color: THREE.Color, pixels: number): THREE.Points {
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  return new THREE.Points(geometry, new THREE.PointsMaterial({color, size: pixels, sizeAttenuation: false, map: disc, transparent: true}));
}

/** A white disc on a clear square, which a dot's color tints. */
function drawDisc(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = DISC_TEXTURE_PX;
  canvas.height = DISC_TEXTURE_PX;
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('A 2D canvas is needed to draw the planets.');
  }
  context.fillStyle = 'white';
  context.beginPath();
  context.arc(DISC_TEXTURE_PX / 2, DISC_TEXTURE_PX / 2, DISC_TEXTURE_PX / 2 - 1, 0, Math.PI * 2);
  context.fill();
  return new THREE.CanvasTexture(canvas);
}

/** The readout's words: the date the planets have reached, with the month while it can be read. */
function describeMoment(): string {
  if (untrack(() => shownSets.get()).length === 0) {
    return 'no planets shown: pick Inner or Outer';
  }
  const year = FIRST_YEAR + Math.floor(elapsedYears);
  if (untrack(() => speed.get()) >= MONTH_READABLE_BELOW) {
    return `the planets in ${year}`;
  }
  const month = MONTH_NAMES[Math.floor((elapsedYears % 1) * MONTHS_PER_YEAR)];
  return `the planets in ${month} ${year}`;
}

/**
 * Writes the trail's points into the buffer its line already has. Each segment holds its two ends,
 * so a point is written as the end of one segment and the start of the next.
 */
function writeTrail(trail: LineGeometry, points: readonly THREE.Vector3[]): void {
  const segments = trail.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute;
  const array = segments.data.array as Float32Array;
  for (let index = 0; index < points.length - 1; index += 1) {
    points[index]?.toArray(array, index * 6);
    points[index + 1]?.toArray(array, index * 6 + 3);
  }
  segments.data.needsUpdate = true;
}

/**
 * Sets each name just outside its planet, on the side facing away from the Sun, so it glides round
 * with the planet rather than jumping from side to side, and never covers the Sun. A name straight
 * out from the Sun on the right starts at the planet, one on the left ends there, and one above or
 * below is centered over it, with every angle between blending smoothly. A name that would cover one
 * already placed is left out, the outer planets' first, so the crowded middle of the whole system
 * reads as planets rather than a knot of words.
 */
function placeLabels(): void {
  const {width, height} = size.get();
  const sun = toScreen(new THREE.Vector3(0, 0, 0), width, height);
  // Local to this pass, and only ever read by it.
  const placed: {left: number; top: number; right: number; bottom: number}[] = [];
  for (const {marker, label} of bodies.toReversed()) {
    if (!marker.visible) {
      continue;
    }
    const at = toScreen(marker.getWorldPosition(new THREE.Vector3()), width, height);
    // A planet zoomed out of the view takes its name with it, rather than leaving it at the edge.
    if (at.x < 0 || at.x > width || at.y < 0 || at.y > height) {
      label.style.visibility = 'hidden';
      continue;
    }
    const outward = new THREE.Vector2(at.x - sun.x, at.y - sun.y);
    if (outward.lengthSq() === 0) {
      outward.set(1, 0);
    }
    outward.normalize();
    const [labelWidth, labelHeight] = [label.offsetWidth, label.offsetHeight];
    // Held inside the view, so a planet near the edge keeps its whole name. The hold is smooth too.
    const left = clamp(at.x + outward.x * LABEL_GAP - (labelWidth * (1 - outward.x)) / 2, 0, width - labelWidth);
    const top = clamp(at.y + outward.y * LABEL_GAP - (labelHeight * (1 - outward.y)) / 2, 0, height - labelHeight);
    label.style.transform = `translate(${left}px, ${top}px)`;
    const box = {left, top, right: left + labelWidth, bottom: top + labelHeight};
    const isCovering = placed.some(other => box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom);
    label.style.visibility = isCovering ? 'hidden' : 'visible';
    if (!isCovering) {
      placed.push(box);
    }
  }
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** Where a point in space lands in the view, in CSS pixels from its top left corner. */
function toScreen(point: THREE.Vector3, width: number, height: number): THREE.Vector2 {
  const at = point.clone().project(camera);
  return new THREE.Vector2(((at.x + 1) / 2) * width, ((1 - at.y) / 2) * height);
}

/**
 * A planet's place in space, in astronomical units, from its orbit's tilt and turn: JPL's rotation
 * of the orbit's plane into the ecliptic. The elements' slow drift over the years is left out.
 */
function placeInSpace(planet: Planet, eccentricAnomaly: number): THREE.Vector3 {
  const [x, y] = placeInOrbit(planet.semiMajorAxisAu, planet.eccentricity, eccentricAnomaly);
  const argument = (planet.perihelionLongitude - planet.ascendingNodeLongitude) * RADIANS_PER_DEGREE;
  const node = planet.ascendingNodeLongitude * RADIANS_PER_DEGREE;
  const tilt = planet.inclination * RADIANS_PER_DEGREE;
  const [cosW, sinW, cosN, sinN, cosI, sinI] = [Math.cos(argument), Math.sin(argument), Math.cos(node), Math.sin(node), Math.cos(tilt), Math.sin(tilt)];
  return new THREE.Vector3(
    (cosW * cosN - sinW * sinN * cosI) * x + (-sinW * cosN - cosW * sinN * cosI) * y,
    (cosW * sinN + sinW * cosN * cosI) * x + (-sinW * sinN + cosW * cosN * cosI) * y,
    sinW * sinI * x + cosW * sinI * y
  );
}

/** An ink, resolved for the page's theme, from an element that wears it. */
function readInk(ink: InkName): THREE.Color {
  const probe = document.createElement('span');
  probe.dataset.ink = ink;
  view.append(probe);
  const resolved = new THREE.Color(getComputedStyle(probe).color);
  probe.remove();
  return resolved;
}

legend([
  {ink: 'orange', label: 'the Sun'},
  {ink: 'blue', label: 'each planet, and its year so far'},
  {ink: 'grey', label: 'their orbits'}
]);
caption('Approximate planetary positions from 1846, when Neptune was discovered. Each trail shows progress through a planet’s current year. Drag to compare the orbital tilts.');
```

```html {for=system}
<div data-view></div>
```

```css {for=system}
div {
  position: relative;
  aspect-ratio: 16 / 9;
  touch-action: none;
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.label {
  position: absolute;
  top: 0;
  left: 0;
  font-size: 13px;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: none;
  text-shadow: 0 0 2px var(--paper), 0 0 2px var(--paper), 0 0 4px var(--paper);
}
```

```bibtex {.references}
@misc{standish1992,
  author = {Standish, E. M. and Williams, J. G.},
  title = {Approximate Positions of the Planets},
  year = {1992},
  howpublished = {NASA JPL Solar System Dynamics},
  url = {https://ssd.jpl.nasa.gov/planets/approx_pos.html},
  license = {Public domain, as a work of the US government},
  note = {Published by JPL with the authors' permission.}
}

```

```toml {.lock}
[npm]
three = "0.186.1"
```
