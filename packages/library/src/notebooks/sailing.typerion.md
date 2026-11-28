---
typerion: 1
title: "Sailing upwind"
summary: "How a sail and keel turn wind into forward motion, and how a zigzag course reaches an upwind harbor."
preview: "keel"
---

<!-- cell intro -->
The wind blows from the north, and the harbor lies to the north too. A sailboat reaches it without
an engine by sailing at an angle to the wind, then turning to approach from the other side.
The diagrams below show how forces on the sail and keel make this possible, then let you choose
a course and steer it.

```ts {#vectors read=""}
import {DEGREES_PER_RADIAN, RADIANS_PER_DEGREE} from 'typerion:constants/math';

/** A direction and size on the water. `x` points east and `y` north, so up on the page is north. */
export type Vector = {readonly x: number; readonly y: number};

export function add(a: Vector, b: Vector): Vector {
  return {x: a.x + b.x, y: a.y + b.y};
}

export function subtract(a: Vector, b: Vector): Vector {
  return {x: a.x - b.x, y: a.y - b.y};
}

export function scale(a: Vector, factor: number): Vector {
  return {x: a.x * factor, y: a.y * factor};
}

export function dot(a: Vector, b: Vector): number {
  return a.x * b.x + a.y * b.y;
}

export function length(a: Vector): number {
  return Math.hypot(a.x, a.y);
}

export function unit(a: Vector): Vector {
  const size = length(a);
  return size === 0 ? {x: 0, y: 0} : scale(a, 1 / size);
}

/** Turned a quarter turn to the left. */
export function perpendicular(a: Vector): Vector {
  return {x: -a.y, y: a.x};
}

/** The unit vector a boat points along, from its heading in degrees clockwise from north. */
export function fromHeading(degrees: number): Vector {
  return {x: Math.sin(degrees * RADIANS_PER_DEGREE), y: Math.cos(degrees * RADIANS_PER_DEGREE)};
}

/** The angle between two directions, in degrees. */
export function angleBetween(a: Vector, b: Vector): number {
  const cosine = Math.max(-1, Math.min(1, dot(unit(a), unit(b))));
  return Math.acos(cosine) * DEGREES_PER_RADIAN;
}
```

```ts {#forces read=""}
import {RADIANS_PER_DEGREE} from 'typerion:constants/math';
import {add, angleBetween, dot, fromHeading, perpendicular, scale, unit} from 'cell:vectors';
import type {Vector} from 'cell:vectors';

/** What the toy model says about a boat held on one heading, once it has settled to a steady speed. */
export type Sailing = {
  /** Degrees clockwise from north. 0 points straight into the wind. */
  readonly headingDegrees: number;
  readonly heading: Vector;
  /** Along the heading. Negative is sternway: the boat blown backwards. */
  readonly speed: number;
  readonly velocity: Vector;
  /** The wind as felt on deck: the true wind with the boat's own motion taken away. */
  readonly apparentWind: Vector;
  /** The angle between the bow and where the felt wind comes from. */
  readonly feltAngle: number;
  /** Too close to the wind for the sail to fill. It flaps, and nothing pulls. */
  readonly isLuffing: boolean;
  /** How fully the sail has filled: 0 flapping, 1 drawing, and between the two over a few degrees. */
  readonly fill: number;
  readonly lift: Vector;
  readonly drag: Vector;
  /** Lift and drag together: the one push the sail gives the boat. */
  readonly push: Vector;
  /** The part of the push along the boat, which moves it. */
  readonly forward: number;
  /** The force across the boat, balanced by the keel. Positive is to the left of the bow. */
  readonly sideways: number;
  /**
   * How far to windward of the way it moves the hull points. A keel pushes back only on water that
   * meets it at an angle, so a sailing hull slips a little to leeward: most with the wind on the beam,
   * and none head to wind or dead downwind, where there is no sideways push to answer.
   */
  readonly leewayDegrees: number;
  /** Speed toward the harbor, straight upwind. Negative when the boat is losing ground. */
  readonly madeGood: number;
};

/** Wind speed in the model's own units. Every other speed is a fraction of it. */
export const WIND_SPEED = 10;
export const TRUE_WIND: Vector = {x: 0, y: -WIND_SPEED};
/** Closer to the wind than this, the sail cannot hold a shape. */
export const LUFF_DEGREES = 20;
const FILL_DEGREES = 10;
const LIFT_COEFFICIENT = 1.2;
const DRAG_LEAST = 0.1;
const DRAG_DOWNWIND = 1;
/** The water's drag on the hull, per unit of speed squared. */
export const HULL_DRAG = 1;
const SETTLING_STEPS = 60;
/** The leeway with the wind on the beam. Set by hand, not derived from the sideways push. */
const LEEWAY_DEGREES = 5;

/** The water's drag along the heading: against the way the hull moves, astern as much as ahead. */
export function computeHullDrag(speed: number): number {
  return HULL_DRAG * speed * Math.abs(speed);
}

/**
 * The forces at one heading and one speed. Lift is the flat-plate kind: nothing head to wind, most
 * with the felt wind on the beam, nothing again dead downwind. Drag grows as the sail turns into a
 * parachute. Both scale with the square of the felt wind, like every force in moving air.
 */
export function computeAt(headingDegrees: number, speed: number): Omit<Sailing, 'madeGood'> {
  const heading = fromHeading(headingDegrees);
  const velocity = scale(heading, speed);
  const apparentWind = add(TRUE_WIND, scale(velocity, -1));
  const feltAngle = angleBetween(scale(apparentWind, -1), heading);
  // The sail fills over a few degrees past the luffing angle rather than all at once.
  const fill = Math.max(0, Math.min(1, (feltAngle - LUFF_DEGREES) / FILL_DEGREES));
  const isLuffing = fill === 0;
  const pressure = 0.5 * dot(apparentWind, apparentWind);
  const feltRadians = feltAngle * RADIANS_PER_DEGREE;

  // Lift stands across the felt wind, on whichever side carries the boat forward.
  const across = perpendicular(unit(apparentWind));
  const liftDirection = dot(across, heading) >= 0 ? across : scale(across, -1);
  const lift = scale(liftDirection, LIFT_COEFFICIENT * Math.sin(feltRadians) * fill * pressure);
  const dragCoefficient = DRAG_LEAST + (DRAG_DOWNWIND * (1 - Math.cos(feltRadians))) / 2;
  const drag = scale(unit(apparentWind), dragCoefficient * pressure);
  const push = add(lift, drag);
  return {
    headingDegrees,
    heading,
    speed,
    velocity,
    apparentWind,
    feltAngle,
    isLuffing,
    fill,
    lift,
    drag,
    push,
    forward: dot(push, heading),
    sideways: dot(push, perpendicular(heading)),
    leewayDegrees: LEEWAY_DEGREES * Math.sin(Math.abs(headingDegrees) * RADIANS_PER_DEGREE)
  };
}

/**
 * The boat settled on a heading: its speed is where the sail's push along the boat equals the water's
 * drag. The push depends on the felt wind, which depends on the speed, so the speed is found by
 * bisection: faster than the wind the drag wins, and astern at the wind's speed the sail feels no
 * wind at all, so the answer lies between. Head to wind the push is the drag on flapping cloth,
 * pointing aft, and the boat settles moving backwards: in irons, as sailors say.
 */
export function computeSailing(headingDegrees: number): Sailing {
  const range = Array.from({length: SETTLING_STEPS}).reduce<{readonly low: number; readonly high: number}>(
    ({low, high}) => {
      const middle = (low + high) / 2;
      const net = computeAt(headingDegrees, middle).forward - computeHullDrag(middle);
      return net > 0 ? {low: middle, high} : {low, high: middle};
    },
    {low: -WIND_SPEED, high: WIND_SPEED}
  );
  const speed = (range.low + range.high) / 2;
  const state = computeAt(headingDegrees, speed);
  return {...state, madeGood: dot(state.velocity, {x: 0, y: 1})};
}

/** Speed made good at every whole-degree heading from head to wind round to dead downwind. */
export const CURVE: readonly Sailing[] = Array.from({length: 181}, (_, degrees) => computeSailing(degrees));

/** The heading that gains ground upwind fastest, and how fast. */
export const best = CURVE.reduce((top, candidate) => (candidate.madeGood > top.madeGood ? candidate : top));

const PERCENT = 100;

/** One quantity as a whole percentage of another, for prose. */
export function computeShare(part: number, whole: number): string {
  return whole === 0 ? '0' : String(Math.round((Math.abs(part) / whole) * PERCENT));
}
```

```ts {#drawing read=""}
import {DEGREES_PER_RADIAN, RADIANS_PER_DEGREE} from 'typerion:constants/math';
import type {InkName, Scene} from 'typerion:view';
import {add, angleBetween, dot, fromHeading, length, perpendicular, scale, subtract, unit} from 'cell:vectors';
import type {Vector} from 'cell:vectors';
import type {Sailing} from 'cell:forces';

/** What drawing a boat needs: a heading, a speed, and the sail's state. Settled or not. */
type Boat = Omit<Sailing, 'madeGood'>;

/** What each ink stands for, the same in every diagram, so a reader learns the colors once. */
export const INK = {
  wind: 'grey',
  water: 'blue',
  push: 'orange',
  forward: 'green',
  sideways: 'red',
  keel: 'violet'
} as const satisfies Record<string, InkName>;

/** Where a world point lands on the canvas: pixels per model unit, and where the origin sits. */
export type Frame = {
  readonly origin: Vector;
  readonly pixelsPerUnit: number;
};

const ARROW_HEAD = 14;
const ARROW_WIDTH = 4;
/** How far the page color shows around a force arrow, each side. */
const ARROW_HALO = 3;
/** How short of the cloth an arrow stops, or past it an arrow starts, in pixels. */
export const CLOTH_CLEARANCE = 7;
const WIND_COLUMN_SPACING = 80;
const WIND_ROW_SPACING = 120;
const WIND_STREAK = 50;
const WIND_STREAK_HEAD = 8;
const WIND_TOP = 20;
/** How long a wind streak takes to drift one row south: a steady breeze, not a gale. */
export const WIND_DRIFT_SECONDS = 2.5;
const SAIL_WIDTH = 5;
const BOOM_WIDTH = 2;
/** The hull's widest half-beam as a share of its length, and how far outside it the water's foil sits. */
const HULL_HALF_BEAM_SHARE = 0.18;
const HULL_FOIL_MARGIN = 4;
/** The mast stands this far back from the bow, as a share of the hull's length. */
const MAST_SHARE = 0.3;
/** The boom's length and the cloth's belly, as shares of the hull's length and the boom's. */
const SAIL_LENGTH_SHARE = 0.6;
const SAIL_BELLY_SHARE = 0.16;
/** The water: sparse dots in staggered rows, which a moving boat slides past. */
const DOT_COLUMN = 90;
const DOT_ROW = 70;
const DOT_RADIUS = 2.5;
const DOT_ALPHA = 0.3;
/** A moving dot trails this much of its last second of travel, fading to nothing, so it reads as flow. */
const DOT_TAIL_SECONDS = 0.5;
const MAST_RADIUS = 6;
/**
 * The hull is wood: gray and then orange washed over the page, which reads as brown, dark in the dark
 * theme and pale in the light one. Brown is a dull orange, so the gray is what keeps it from reading
 * as the orange push arrow. Its edge is the same two washes, stronger. No ink is brown: a brown light
 * enough to read on the dark page is a yellow, and one dark enough to be brown on the light page sits
 * too close to green for a reader with deuteranopia. The sail and mast stay in the text ink.
 */
const WOOD_INKS = {dull: 'grey', warm: 'orange'} as const satisfies Record<string, InkName>;
const WOOD_ALPHA = {dull: 0.35, warm: 0.25} as const;
const WOOD_EDGE_ALPHA = {dull: 0.7, warm: 0.4} as const;
const SAIL_FILL_ALPHA = 0.45;
/** The wake is a ribbon as wide as this at the stern, tapering to nothing as the water closes over it. */
const WAKE_WIDTH = 12;
const WAKE_ALPHA = 0.22;
/**
 * The wake shows this many seconds of the stern's track, sampled every `TRAIL_STEP` world units
 * along it rather than every few frames, so a slow boat never puts two samples on top of each other
 * and the ribbon's direction between them never jitters.
 */
const TRAIL_SECONDS = 8;
const TRAIL_STEP = 0.4;
/** Labels are set large: the canvas shows at under half its size on a phone. */
export const LABEL_FONT = '26px system-ui, sans-serif';
export function toCanvas(frame: Frame, point: Vector): Vector {
  return {x: frame.origin.x + point.x * frame.pixelsPerUnit, y: frame.origin.y - point.y * frame.pixelsPerUnit};
}

/** How the wind streaks move: with a clock, at a pace, and as seen from a camera that may itself move. */
export type WindMotion = {
  readonly seconds?: number;
  /** Canvas pixels of drift per second. Unset, a row drifts by in `WIND_DRIFT_SECONDS`. */
  readonly pixelsPerSecond?: number;
  /** Where the canvas center is in the world, in pixels, for a view that follows the boat. */
  readonly camera?: Vector;
};

/**
 * Faint streaks running south down the whole canvas: the true wind, the same everywhere. Given a
 * clock's seconds, the streaks drift south. At the default pace a row goes by in
 * `WIND_DRIFT_SECONDS`, so a clock that loops at a multiple of that wraps without a jump.
 */
export function drawWind(scene: Scene, color: string, motion: WindMotion = {}): void {
  const {context, width, height} = scene;
  const {seconds = 0, pixelsPerSecond = WIND_ROW_SPACING / WIND_DRIFT_SECONDS, camera = {x: 0, y: 0}} = motion;
  // A camera moving north sees the world slide down the canvas, and one moving east sees it slide left.
  const columnShift = wrap(-camera.x, WIND_COLUMN_SPACING);
  const rowShift = wrap(seconds * pixelsPerSecond + camera.y, WIND_ROW_SPACING);
  context.save();
  context.globalAlpha = 0.35;
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = 2;
  // All the shafts are one path and all the heads another, so a frame costs two draws rather than
  // a hundred. The first row and column start off the canvas, so a streak is always arriving at an
  // edge.
  const shafts = new Path2D();
  const heads = new Path2D();
  for (let x = WIND_COLUMN_SPACING / 2 + columnShift - WIND_COLUMN_SPACING; x < width; x += WIND_COLUMN_SPACING) {
    for (let y = WIND_TOP + rowShift - WIND_ROW_SPACING; y < height; y += WIND_ROW_SPACING) {
      const tip = y + WIND_STREAK;
      shafts.moveTo(x, y);
      shafts.lineTo(x, tip - WIND_STREAK_HEAD);
      heads.moveTo(x, tip);
      heads.lineTo(x + WIND_STREAK_HEAD / 2, tip - WIND_STREAK_HEAD);
      heads.lineTo(x - WIND_STREAK_HEAD / 2, tip - WIND_STREAK_HEAD);
      heads.closePath();
    }
  }
  context.stroke(shafts);
  context.fill(heads);
  context.restore();
}

/** `value` folded into `[0, period)`, for negative values too. */
export function wrap(value: number, period: number): number {
  return ((value % period) + period) % period;
}

/**
 * The water going by, seen from a camera at `camera` world pixels. Every other row steps half a
 * column. Given the water's velocity across the canvas, in pixels per second, each dot trails a short
 * tail that fades to nothing, the way a flow is shown with particles, so the dots read as water
 * moving and not as a grid.
 */
export function drawWater(scene: Scene, camera: Vector, color: string, flow: Vector = {x: 0, y: 0}): void {
  const {context, width, height} = scene;
  const columnShift = wrap(-camera.x, DOT_COLUMN);
  const rowShift = wrap(camera.y, DOT_ROW);
  // A tail trails the dot, so it runs back along the flow.
  const tail = scale(flow, -DOT_TAIL_SECONDS);
  const hasTail = length(tail) >= 1;
  context.save();
  context.globalAlpha = DOT_ALPHA;
  context.fillStyle = color;
  context.lineWidth = DOT_RADIUS * 2;
  context.lineCap = 'round';
  // Every dot in one path, filled once. Each tail is its own stroke, since its fade is its own gradient.
  const dots = new Path2D();
  for (let row = -1; row * DOT_ROW + rowShift < height + DOT_ROW; row += 1) {
    const worldRow = Math.round((row * DOT_ROW - rowShift + camera.y) / DOT_ROW);
    const stagger = wrap(worldRow, 2) === 1 ? DOT_COLUMN / 2 : 0;
    const y = row * DOT_ROW + rowShift;
    for (let x = columnShift + stagger - DOT_COLUMN; x < width + DOT_COLUMN; x += DOT_COLUMN) {
      dots.moveTo(x + DOT_RADIUS, y);
      dots.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
      if (hasTail) {
        drawTail(context, {x, y}, tail, color);
      }
    }
  }
  context.fill(dots);
  context.restore();
}

/** A dot's tail: the dot's color at its head, fading to nothing at its end. */
function drawTail(context: CanvasRenderingContext2D, head: Vector, tail: Vector, color: string): void {
  const end = add(head, tail);
  const fade = context.createLinearGradient(head.x, head.y, end.x, end.y);
  fade.addColorStop(0, color);
  fade.addColorStop(1, 'transparent');
  context.strokeStyle = fade;
  context.beginPath();
  context.moveTo(head.x, head.y);
  context.lineTo(end.x, end.y);
  context.stroke();
}

/** A camera pinned to a boat: the canvas point the boat sits at, where the boat is, and the scale. */
export type Camera = {
  readonly origin: Vector;
  readonly boat: Vector;
  readonly pixelsPerUnit: number;
};

/** A world point as a camera riding with the boat sees it. */
export function toFollowingCanvas(camera: Camera, point: Vector): Vector {
  return {
    x: camera.origin.x + (point.x - camera.boat.x) * camera.pixelsPerUnit,
    y: camera.origin.y - (point.y - camera.boat.y) * camera.pixelsPerUnit
  };
}

/** Where a boat's middle has been, oldest first, in world units, each point with the moment it was passed. */
export type Trail = {
  readonly points: readonly {readonly at: Vector; readonly seconds: number}[];
};

export const EMPTY_TRAIL: Trail = {points: []};

/**
 * The boat's middle, half a hull forward of its stern along the hull's line, in world units. The
 * views simulate the stern, so a turn swings the bow round it and the wake stays where the water was
 * disturbed. A real hull pivots a little forward of midships, which is a detail the toy leaves out.
 */
export function computeMiddle(stern: Vector, sailing: Boat, lengthPixels: number, pixelsPerUnit: number): Vector {
  return add(stern, scale(fromHeading(computeHullDegrees(sailing)), lengthPixels / 2 / pixelsPerUnit));
}

/** The trail with the boat's position added once it has moved a step, and points too old to show dropped. */
export function extendTrail(trail: Trail, position: Vector, seconds: number): Trail {
  const kept = trail.points.filter(point => seconds - point.seconds <= TRAIL_SECONDS);
  const last = kept.at(-1);
  if (last !== undefined && length(subtract(position, last.at)) < TRAIL_STEP) {
    return kept.length === trail.points.length ? trail : {points: kept};
  }
  return {points: [...kept, {at: position, seconds}]};
}

/**
 * The wake: a ribbon along the stern's track, full width at the stern and tapering to a point
 * behind, so it fades the way a real wake does without a gradient. The track is water once
 * disturbed, so a placed point never moves. The views simulate the stern as the boat's position and
 * the stern moves along the hull's line, so the ribbon leaves the stern flush with it at every
 * moment, turns included.
 */
export function drawWake(scene: Scene, camera: Camera, trail: Trail, stern: Vector): void {
  const shown = [...trail.points.map(point => point.at), stern].map(point => toFollowingCanvas(camera, point));
  if (shown.length < 2) {
    return;
  }
  const edges = shown.map((point, index) => {
    const before = shown[Math.max(0, index - 1)] ?? point;
    const after = shown[Math.min(shown.length - 1, index + 1)] ?? point;
    const across = perpendicular(unit(subtract(after, before)));
    const halfWidth = (WAKE_WIDTH / 2) * (index / (shown.length - 1));
    return {left: add(point, scale(across, halfWidth)), right: add(point, scale(across, -halfWidth))};
  });
  const {context} = scene;
  context.save();
  context.globalAlpha = WAKE_ALPHA;
  context.fillStyle = scene.ink;
  context.beginPath();
  for (const [index, edge] of edges.entries()) {
    if (index === 0) {
      context.moveTo(edge.left.x, edge.left.y);
    } else {
      context.lineTo(edge.left.x, edge.left.y);
    }
  }
  for (const edge of edges.toReversed()) {
    context.lineTo(edge.right.x, edge.right.y);
  }
  context.closePath();
  context.fill();
  context.restore();
}

/** Where the hull points: the heading the boat moves along, turned to windward by its leeway. */
/** Where the hull points: to windward of the way it moves by its leeway. */
function computeHullDegrees(sailing: Boat): number {
  return sailing.headingDegrees - Math.sign(sailing.headingDegrees) * sailing.leewayDegrees;
}

/** The bow, as a world point relative to the boat's center, where an arrow leaving the boat starts. */
export function computeBow(frame: Frame, sailing: Boat, lengthPixels: number): Vector {
  return scale(fromHeading(computeHullDegrees(sailing)), lengthPixels / 2 / frame.pixelsPerUnit);
}

/** An arrow from one world point to another, with an optional label past its head. */
export function drawArrow(
  scene: Scene,
  frame: Frame,
  from: Vector,
  to: Vector,
  color: string,
  label?: string
): void {
  const {context} = scene;
  const start = toCanvas(frame, from);
  const end = toCanvas(frame, to);
  if (Math.hypot(end.x - start.x, end.y - start.y) < 2) {
    return;
  }
  context.save();
  // The halo first: the page color, a little wider than the arrow, so where the arrow crosses the
  // hull or the sail it sits above them with a gap rather than merging into their lines.
  context.strokeStyle = scene.paper;
  context.fillStyle = scene.paper;
  context.lineJoin = 'round';
  context.lineWidth = ARROW_WIDTH + ARROW_HALO * 2;
  drawArrowPixels(context, start, end, ARROW_HEAD, 'stroke-head');
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = ARROW_WIDTH;
  drawArrowPixels(context, start, end, ARROW_HEAD);
  if (label !== undefined) {
    const direction = unit({x: end.x - start.x, y: end.y - start.y});
    const at = add(end, scale(direction, 22));
    context.font = LABEL_FONT;
    context.textBaseline = 'middle';
    context.textAlign = computeLabelAlign(direction.x);
    context.fillText(label, at.x, at.y);
  }
  context.restore();
}

/** A label sits past the arrow's head, on the side the arrow points to. */
function computeLabelAlign(directionX: number): CanvasTextAlign {
  if (directionX < -0.3) {
    return 'right';
  }
  if (directionX > 0.3) {
    return 'left';
  }
  return 'center';
}

/**
 * A shaft and a filled head in the current styles. With `'stroke-head'`, the head is also stroked
 * in the current line width, which is how a halo pass grows it by the same margin as the shaft.
 */
function drawArrowPixels(
  context: CanvasRenderingContext2D,
  start: Vector,
  end: Vector,
  head: number,
  headStyle: 'fill-head' | 'stroke-head' = 'fill-head'
): void {
  const direction = unit({x: end.x - start.x, y: end.y - start.y});
  const side = perpendicular(direction);
  const neck = add(end, scale(direction, -head));
  context.beginPath();
  context.moveTo(start.x, start.y);
  context.lineTo(neck.x, neck.y);
  context.stroke();
  context.beginPath();
  context.moveTo(end.x, end.y);
  context.lineTo(neck.x + side.x * head * 0.5, neck.y + side.y * head * 0.5);
  context.lineTo(neck.x - side.x * head * 0.5, neck.y - side.y * head * 0.5);
  context.closePath();
  if (headStyle === 'stroke-head') {
    context.stroke();
  }
  context.fill();
}

/** The hull from above, pointed at the bow, with the sail trimmed for the wind it feels. */
export function drawBoat(scene: Scene, frame: Frame, sailing: Boat, lengthPixels: number): void {
  drawHull(scene, frame, sailing, lengthPixels);
  drawSail(scene, frame, sailing, lengthPixels);
}

function drawHull(scene: Scene, frame: Frame, sailing: Boat, lengthPixels: number): void {
  const {context} = scene;
  const center = frame.origin;
  const half = lengthPixels / 2;
  const beam = lengthPixels * 0.32;
  context.save();
  context.translate(center.x, center.y);
  context.rotate(computeHullDegrees(sailing) * RADIANS_PER_DEGREE);
  context.beginPath();
  context.moveTo(0, -half);
  context.bezierCurveTo(beam * 0.9, -half * 0.3, beam * 0.6, half, 0, half);
  context.bezierCurveTo(-beam * 0.6, half, -beam * 0.9, -half * 0.3, 0, -half);
  // The page color first, so the hull covers the water and the wake, then the wood over it.
  context.fillStyle = scene.paper;
  context.fill();
  context.lineWidth = 3;
  for (const layer of ['dull', 'warm'] as const) {
    context.fillStyle = scene.color(WOOD_INKS[layer]);
    context.strokeStyle = context.fillStyle;
    context.globalAlpha = WOOD_ALPHA[layer];
    context.fill();
    context.globalAlpha = WOOD_EDGE_ALPHA[layer];
    context.stroke();
  }
  context.globalAlpha = 1;
  context.restore();
}

/**
 * The sail hangs from a mast a fifth of the way back from the bow. Filled, it is sheeted at half the
 * felt wind's angle, bellied to leeward, which is roughly what a sailor does. Luffing, it streams
 * along the wind like a flag.
 */
function drawSail(scene: Scene, frame: Frame, sailing: Boat, lengthPixels: number): void {
  const {context} = scene;
  const {mast, foot} = computeSailEnds(frame, sailing, lengthPixels);
  const belly = computeBellyPixels(sailing, lengthPixels);
  const leeward = unit(sailing.apparentWind);
  const control = add(scale(add(mast, foot), 0.5), {x: leeward.x * belly * 2, y: -leeward.y * belly * 2});
  context.save();
  context.strokeStyle = scene.ink;
  context.fillStyle = scene.ink;
  // A sail seen from above is a lens: the straight boom, the cloth bellying off it, and the fill
  // between, dark enough to read as a surface next to the pale hull. The boom is the thinner line.
  context.beginPath();
  context.moveTo(mast.x, mast.y);
  context.quadraticCurveTo(control.x, control.y, foot.x, foot.y);
  context.closePath();
  context.globalAlpha = SAIL_FILL_ALPHA;
  context.fill();
  context.globalAlpha = 1;
  context.lineWidth = BOOM_WIDTH;
  context.beginPath();
  context.moveTo(mast.x, mast.y);
  context.lineTo(foot.x, foot.y);
  context.stroke();
  context.lineWidth = SAIL_WIDTH;
  context.beginPath();
  context.moveTo(mast.x, mast.y);
  context.quadraticCurveTo(control.x, control.y, foot.x, foot.y);
  context.stroke();
  context.beginPath();
  context.arc(mast.x, mast.y, MAST_RADIUS, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

/** The mast and the foot of the sail, as canvas points. */
function computeSailEnds(frame: Frame, sailing: Boat, lengthPixels: number): {readonly mast: Vector; readonly foot: Vector} {
  const sailLength = lengthPixels * SAIL_LENGTH_SHARE;
  const hull = fromHeading(computeHullDegrees(sailing));
  const mast = add(frame.origin, {
    x: hull.x * lengthPixels * MAST_SHARE,
    y: -hull.y * lengthPixels * MAST_SHARE
  });
  const boom = computeSailDirection(sailing);
  return {mast, foot: add(mast, {x: boom.x * sailLength, y: -boom.y * sailLength})};
}

/**
 * Where the boom points: streaming along the felt wind while the sail flaps, sheeted to half the
 * felt angle once it draws, and between the two as it fills, so the boom swings rather than snaps.
 */
function computeSailDirection(sailing: Boat): Vector {
  const streaming = unit(sailing.apparentWind);
  if (sailing.fill === 0) {
    return streaming;
  }
  const hull = fromHeading(computeHullDegrees(sailing));
  const aft = scale(hull, -1);
  const across = perpendicular(hull);
  const windGoesLeft = angleBetween(sailing.apparentWind, across) < 90;
  const trim = (sailing.feltAngle / 2) * RADIANS_PER_DEGREE;
  const side = scale(across, (windGoesLeft ? 1 : -1) * Math.sin(trim));
  const sheeted = unit(add(scale(aft, Math.cos(trim)), side));
  return unit(add(scale(streaming, 1 - sailing.fill), scale(sheeted, sailing.fill)));
}

/** How far the cloth bellies to leeward of the boom at its middle, growing as the sail fills. */
function computeBellyPixels(sailing: Boat, lengthPixels: number): number {
  return lengthPixels * SAIL_LENGTH_SHARE * SAIL_BELLY_SHARE * sailing.fill;
}

/**
 * The middle of the cloth, where the wind lands and the push leaves, as a world point relative to the
 * boat. A quadratic curve passes halfway between its chord and its control point, so the cloth sits
 * one belly to leeward of the boom's midpoint.
 */
export function computeSailCenter(frame: Frame, sailing: Boat, lengthPixels: number): Vector {
  const boom = computeSailDirection(sailing);
  const chordMiddle = add(
    scale(fromHeading(computeHullDegrees(sailing)), lengthPixels * MAST_SHARE),
    scale(boom, (lengthPixels * SAIL_LENGTH_SHARE) / 2)
  );
  const pixels = add(chordMiddle, scale(unit(sailing.apparentWind), computeBellyPixels(sailing, lengthPixels)));
  return scale(pixels, 1 / frame.pixelsPerUnit);
}

/** A heading in degrees clockwise from north, from a direction in canvas pixels, where y runs down. */
export function toHeadingDegrees(direction: Vector): number {
  return Math.atan2(direction.x, -direction.y) * DEGREES_PER_RADIAN;
}

/*
 * Flow round a foil.
 */

/** A complex number, for the one corner of the notebook where they are the natural tool. */
type Complex = {readonly re: number; readonly im: number};

function cAdd(a: Complex, b: Complex): Complex {
  return {re: a.re + b.re, im: a.im + b.im};
}

function cSubtract(a: Complex, b: Complex): Complex {
  return {re: a.re - b.re, im: a.im - b.im};
}

function cMultiply(a: Complex, b: Complex): Complex {
  return {re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re};
}

function cDivide(a: Complex, b: Complex): Complex {
  const size = b.re * b.re + b.im * b.im;
  return {re: (a.re * b.re + a.im * b.im) / size, im: (a.im * b.re - a.re * b.im) / size};
}

function cAbs(a: Complex): number {
  return Math.hypot(a.re, a.im);
}

function cFromAngle(radians: number): Complex {
  return {re: Math.cos(radians), im: Math.sin(radians)};
}

/** The principal square root. */
function cSqrt(a: Complex): Complex {
  const size = cAbs(a);
  const sign = a.im < 0 ? -1 : 1;
  return {re: Math.sqrt(Math.max(0, (size + a.re) / 2)), im: sign * Math.sqrt(Math.max(0, (size - a.re) / 2))};
}

/**
 * A body in a stream, drawn the way Joukowski drew them a century ago. The flow round a circle is
 * known exactly. The map z = ζ + a²/ζ turns that circle into an ellipse, the hull, and carries the
 * flow with it. The circulation is the one that lets the stream leave the trailing edge cleanly, the
 * Kutta condition, which is what makes a wing a wing and a keel a keel. Lengths are canvas pixels in
 * a frame along the chord, and speeds canvas pixels per second.
 */
export type Foil = {
  readonly center: Vector;
  /** The chord direction on the canvas, toward the trailing edge, and its perpendicular. */
  readonly along: Vector;
  readonly across: Vector;
  readonly mapConstant: number;
  readonly circleCenter: Complex;
  readonly circleRadius: number;
  /** Where the trailing edge sits in the circle's plane. */
  readonly trailingEdge: Complex;
  readonly streamSpeed: number;
  /** The stream's angle to the chord, in radians. */
  readonly streamAngle: number;
  readonly circulation: number;
};

type FoilShape = Omit<Foil, 'streamSpeed' | 'streamAngle' | 'circulation'>;

/** The streamlines sit this far apart where the stream runs free, and the grid they are traced on. */
const FLOW_SPACING = 40;
const FLOW_CELL = 6;
const FLOW_LINE_WIDTH = 1.5;
const PARTICLE_RADIUS = 2.5;
/** A particle's step is capped at this many pixels, since the flow at a sharp edge is unbounded. */
const PARTICLE_LONGEST_STEP = 8;
/** Filling the canvas with rows before the first frame advances them in steps this long. */
const PREFILL_STEP_SECONDS = 0.05;

/** A hull: an ellipse `halfLength` by `halfBeam`, with the stern, which lies `sternward`, as its trailing edge. */
function buildEllipseFoil(center: Vector, sternward: Vector, halfLength: number, halfBeam: number, stream: Vector): Foil {
  const along = unit(sternward);
  const circleRadius = (halfLength + halfBeam) / 2;
  const shape: FoilShape = {
    center,
    along,
    across: perpendicular(along),
    mapConstant: Math.sqrt(halfLength * halfLength - halfBeam * halfBeam) / 2,
    circleCenter: {re: 0, im: 0},
    circleRadius,
    trailingEdge: {re: circleRadius, im: 0}
  };
  return finishFoil(shape, stream);
}

/** The stream seen from the chord, and the circulation the Kutta condition asks for. */
function finishFoil(shape: FoilShape, stream: Vector): Foil {
  const local = {re: dot(stream, shape.along), im: dot(stream, shape.across)};
  const streamAngle = Math.atan2(local.im, local.re);
  const edge = cSubtract(shape.trailingEdge, shape.circleCenter);
  const streamSpeed = cAbs(local);
  const circulation = 4 * Math.PI * streamSpeed * shape.circleRadius * Math.sin(streamAngle - Math.atan2(edge.im, edge.re));
  return {...shape, streamSpeed, streamAngle, circulation};
}

/** The hull as a foil in the water, which streams past it at the boat's own speed, the other way. */
export function computeHullFoil(frame: Frame, sailing: Boat, lengthPixels: number, pixelsPerUnit: number): Foil {
  const hull = fromHeading(computeHullDegrees(sailing));
  const stream = {x: -sailing.velocity.x * pixelsPerUnit, y: sailing.velocity.y * pixelsPerUnit};
  const halfLength = lengthPixels / 2 + HULL_FOIL_MARGIN;
  const halfBeam = lengthPixels * HULL_HALF_BEAM_SHARE + HULL_FOIL_MARGIN;
  return buildEllipseFoil(frame.origin, {x: -hull.x, y: hull.y}, halfLength, halfBeam, stream);
}

/** The point in the circle's plane behind a canvas point: of the map's two roots, the one outside the circle. */
function toCirclePlane(foil: Foil, point: Vector): Complex {
  const offset = subtract(point, foil.center);
  const z = {re: dot(offset, foil.along), im: dot(offset, foil.across)};
  const root = cSqrt(cSubtract(cMultiply(z, z), {re: 4 * foil.mapConstant * foil.mapConstant, im: 0}));
  const outer = {re: (z.re + root.re) / 2, im: (z.im + root.im) / 2};
  const inner = {re: (z.re - root.re) / 2, im: (z.im - root.im) / 2};
  // Of the two, exactly one lies outside the circle, unless the point is inside the body, when the
  // nearer the circle will do: the body reports one value throughout.
  const outerDistance = cAbs(cSubtract(outer, foil.circleCenter));
  const innerDistance = cAbs(cSubtract(inner, foil.circleCenter));
  if (outerDistance >= foil.circleRadius) {
    return outer;
  }
  if (innerDistance >= foil.circleRadius) {
    return inner;
  }
  return outerDistance >= innerDistance ? outer : inner;
}

/** What the stream function is on the body, which every point inside the body also reports. */
function computeBodyLevel(foil: Foil): number {
  return (foil.circulation / (2 * Math.PI)) * Math.log(foil.circleRadius);
}

/** The stream function at a canvas point: constant along a streamline, so its contours are the flow. */
function computeStreamFunction(foil: Foil, point: Vector): number {
  const zeta = cSubtract(toCirclePlane(foil, point), foil.circleCenter);
  const radius = cAbs(zeta);
  if (radius <= foil.circleRadius) {
    return computeBodyLevel(foil);
  }
  const leaving = cMultiply(zeta, cFromAngle(-foil.streamAngle));
  const doublet = cDivide({re: foil.circleRadius * foil.circleRadius, im: 0}, leaving);
  return foil.streamSpeed * (leaving.im + doublet.im) + (foil.circulation / (2 * Math.PI)) * Math.log(radius);
}

/** The flow at a canvas point, in canvas pixels per second. */
function computeFlowVelocity(foil: Foil, point: Vector): Vector {
  const mapped = toCirclePlane(foil, point);
  const zeta = cSubtract(mapped, foil.circleCenter);
  const radiusSquared = {re: foil.circleRadius * foil.circleRadius, im: 0};
  const stream = cSubtract(cFromAngle(-foil.streamAngle), cDivide(cMultiply(radiusSquared, cFromAngle(foil.streamAngle)), cMultiply(zeta, zeta)));
  const swirl = cDivide({re: 0, im: foil.circulation / (2 * Math.PI)}, zeta);
  const inCirclePlane = cAdd(cMultiply({re: foil.streamSpeed, im: 0}, stream), swirl);
  const mapRate = cSubtract({re: 1, im: 0}, cDivide({re: foil.mapConstant * foil.mapConstant, im: 0}, cMultiply(mapped, mapped)));
  // The derivative of the potential is the velocity's conjugate.
  const conjugate = cDivide(inCirclePlane, mapRate);
  return add(scale(foil.along, conjugate.re), scale(foil.across, -conjugate.im));
}

function checkIsInside(foil: Foil, point: Vector): boolean {
  return cAbs(cSubtract(toCirclePlane(foil, point), foil.circleCenter)) < foil.circleRadius;
}

/** Which corners of a grid cell a contour separates, as pairs of the edges it crosses: top 0, right 1, bottom 2, left 3. */
const CONTOUR_SEGMENTS: readonly (readonly (readonly [number, number])[])[] = [
  [],
  [[3, 2]],
  [[1, 2]],
  [[3, 1]],
  [[0, 1]],
  [[0, 3], [1, 2]],
  [[0, 2]],
  [[0, 3]],
  [[0, 3]],
  [[0, 2]],
  [[0, 1], [2, 3]],
  [[0, 1]],
  [[3, 1]],
  [[1, 2]],
  [[3, 2]],
  []
];
const CORNER_OFFSETS: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const EDGE_ENDS: readonly (readonly [number, number])[] = [[0, 1], [1, 2], [2, 3], [3, 0]];

/** The streamlines as one path, and where each one enters the canvas, which is where its specks are released. */
export type Streamlines = {readonly path: Path2D; readonly seeds: readonly Vector[]};

/**
 * The streamlines: the stream function sampled on a grid, and every level that is a whole number of
 * spacings from the body's own traced through it. Where the flow is fast the levels crowd, so the
 * lines do too, which is the whole of what a flow picture says.
 */
export function buildStreamlines(scene: Scene, foil: Foil): Streamlines {
  const path = new Path2D();
  if (foil.streamSpeed === 0) {
    return {path, seeds: []};
  }
  const columns = Math.ceil(scene.width / FLOW_CELL) + 1;
  const rows = Math.ceil(scene.height / FLOW_CELL) + 1;
  const values = Array.from({length: rows}, (_, row) =>
    Array.from({length: columns}, (_, column) => computeStreamFunction(foil, {x: column * FLOW_CELL, y: row * FLOW_CELL}))
  );
  const bodyLevel = computeBodyLevel(foil);
  const step = foil.streamSpeed * FLOW_SPACING;
  const lowest = values.reduce((low, row) => Math.min(low, ...row), Infinity);
  const highest = values.reduce((high, row) => Math.max(high, ...row), -Infinity);
  const first = Math.floor((lowest - bodyLevel) / step);
  const last = Math.ceil((highest - bodyLevel) / step);
  const levels = Array.from({length: last - first + 1}, (_, index) => bodyLevel + (first + index + 0.5) * step);
  for (const level of levels) {
    traceLevel(path, values, level);
  }
  return {path, seeds: levels.flatMap(level => collectSeeds(scene, foil, values, level))};
}

/** The direction the stream flows, on the canvas. */
function computeInflow(foil: Foil): Vector {
  return add(scale(foil.along, Math.cos(foil.streamAngle)), scale(foil.across, Math.sin(foil.streamAngle)));
}

/** Where one streamline crosses an edge of the canvas that the stream enters by. */
function collectSeeds(scene: Scene, foil: Foil, values: readonly (readonly number[])[], level: number): readonly Vector[] {
  const {width, height} = scene;
  const inflow = computeInflow(foil);
  const lastRow = values.length - 1;
  const lastColumn = (values[0]?.length ?? 1) - 1;
  const edges = [
    {inward: {x: 0, y: 1}, samples: values[0] ?? [], toPoint: (index: number) => ({x: index * FLOW_CELL, y: 0})},
    {inward: {x: 0, y: -1}, samples: values[lastRow] ?? [], toPoint: (index: number) => ({x: index * FLOW_CELL, y: height})},
    {inward: {x: 1, y: 0}, samples: values.map(row => row[0] ?? 0), toPoint: (index: number) => ({x: 0, y: index * FLOW_CELL})},
    {inward: {x: -1, y: 0}, samples: values.map(row => row[lastColumn] ?? 0), toPoint: (index: number) => ({x: width, y: index * FLOW_CELL})}
  ];
  return edges
    .filter(edge => dot(edge.inward, inflow) > 0)
    .flatMap(edge =>
      edge.samples.flatMap((value, index) => {
        const next = edge.samples[index + 1];
        if (next === undefined || value > level === next > level) {
          return [];
        }
        const share = (level - value) / (next - value);
        const from = edge.toPoint(index);
        const to = edge.toPoint(index + 1);
        const seed = {x: Math.min(width, from.x + (to.x - from.x) * share), y: Math.min(height, from.y + (to.y - from.y) * share)};
        return checkIsInside(foil, seed) ? [] : [seed];
      })
    );
}

/** One contour of the grid, cell by cell, each crossing placed by where the level falls between the corners. */
function traceLevel(path: Path2D, values: readonly (readonly number[])[], level: number): void {
  for (let row = 0; row < values.length - 1; row += 1) {
    const top = values[row] ?? [];
    const bottom = values[row + 1] ?? [];
    for (let column = 0; column < top.length - 1; column += 1) {
      const corners = [top[column] ?? 0, top[column + 1] ?? 0, bottom[column + 1] ?? 0, bottom[column] ?? 0];
      const index = corners.reduce((bits, value) => bits * 2 + (value > level ? 1 : 0), 0);
      for (const [from, to] of CONTOUR_SEGMENTS[index] ?? []) {
        const start = computeCrossing(corners, column, row, from, level);
        const end = computeCrossing(corners, column, row, to, level);
        path.moveTo(start.x, start.y);
        path.lineTo(end.x, end.y);
      }
    }
  }
}

function computeCrossing(corners: readonly number[], column: number, row: number, edge: number, level: number): Vector {
  const [fromCorner, toCorner] = EDGE_ENDS[edge] ?? [0, 0];
  const [fromX, fromY] = CORNER_OFFSETS[fromCorner] ?? [0, 0];
  const [toX, toY] = CORNER_OFFSETS[toCorner] ?? [0, 0];
  const fromValue = corners[fromCorner] ?? 0;
  const toValue = corners[toCorner] ?? 0;
  const share = fromValue === toValue ? 0.5 : (level - fromValue) / (toValue - fromValue);
  return {
    x: (column + fromX + (toX - fromX) * share) * FLOW_CELL,
    y: (row + fromY + (toY - fromY) * share) * FLOW_CELL
  };
}

export function drawStreamlines(scene: Scene, lines: Streamlines, color: string, alpha: number): void {
  const {context} = scene;
  context.save();
  context.globalAlpha = alpha;
  context.strokeStyle = color;
  context.lineWidth = FLOW_LINE_WIDTH;
  context.stroke(lines.path);
  context.restore();
}

/**
 * Specks carried along the flow, which show its speed where the lines show only its shape. They are
 * released in rows, one speck per streamline, a row every time the free stream has moved one line
 * spacing, so they enter as a square lattice and each row bends and stretches as it meets the body.
 * Released at random they read as noise, in a still frame most of all.
 */
export type Particles = {readonly points: readonly Vector[]; readonly rowAt: number};

export const EMPTY_PARTICLES: Particles = {points: [], rowAt: -Infinity};

/**
 * Every speck carried along the flow for `step` seconds, those that left the canvas or reached the
 * body dropped, and a fresh row released when one is due. The first call fills the canvas with the
 * rows that would already be in it, so the stream never starts empty.
 */
export function advanceParticles(scene: Scene, foil: Foil, lines: Streamlines, particles: Particles, seconds: number, step: number): Particles {
  if (foil.streamSpeed === 0) {
    return particles;
  }
  const rowSeconds = FLOW_SPACING / foil.streamSpeed;
  if (particles.rowAt === -Infinity) {
    return advanceParticles(scene, foil, lines, prefill(scene, foil, lines, seconds, rowSeconds), seconds, step);
  }
  const points = moveAll(scene, foil, particles.points, step);
  if (seconds - particles.rowAt < rowSeconds) {
    return {points, rowAt: particles.rowAt};
  }
  return {points: [...points, ...lines.seeds], rowAt: seconds};
}

/** The rows that would have entered over the time the stream takes to cross the canvas, each carried to now. */
function prefill(scene: Scene, foil: Foil, lines: Streamlines, seconds: number, rowSeconds: number): Particles {
  const rows = Math.ceil(Math.hypot(scene.width, scene.height) / FLOW_SPACING);
  const steps = Math.ceil(rowSeconds / PREFILL_STEP_SECONDS);
  return Array.from({length: rows}, (_, index) => seconds - (rows - index) * rowSeconds).reduce<Particles>(
    (state, releasedAt) => {
      const released = [...state.points, ...lines.seeds];
      const carried = Array.from({length: steps}).reduce<readonly Vector[]>(
        points => moveAll(scene, foil, points, rowSeconds / steps),
        released
      );
      return {points: carried, rowAt: releasedAt};
    },
    EMPTY_PARTICLES
  );
}

function moveAll(scene: Scene, foil: Foil, points: readonly Vector[], step: number): readonly Vector[] {
  const {width, height} = scene;
  return points.flatMap(point => {
    const velocity = computeFlowVelocity(foil, point);
    const distance = Math.min(length(velocity) * step, PARTICLE_LONGEST_STEP);
    const moved = add(point, scale(unit(velocity), distance));
    const isOff = moved.x < 0 || moved.x > width || moved.y < 0 || moved.y > height;
    return isOff || Number.isNaN(moved.x) || checkIsInside(foil, moved) ? [] : [moved];
  });
}

export function drawParticles(scene: Scene, particles: Particles, color: string, alpha: number): void {
  const {context} = scene;
  const dots = new Path2D();
  for (const particle of particles.points) {
    dots.moveTo(particle.x + PARTICLE_RADIUS, particle.y);
    dots.arc(particle.x, particle.y, PARTICLE_RADIUS, 0, Math.PI * 2);
  }
  context.save();
  context.globalAlpha = alpha;
  context.fillStyle = color;
  context.fill(dots);
  context.restore();
}
```

<!-- cell a-sail-is-a-wing -->
## A sail is a wing

A curved sail deflects the air flowing past it. Differences in pressure across the cloth produce
lift across that airflow, while drag acts along it. Together they give the push shown by the orange
arrow. The sail meets the *apparent wind*: the wind relative to the moving boat. As with a cyclist
who feels a headwind on a still day, the boat's motion changes the airflow it feels. On an upwind
heading, the resulting push is mostly across the boat. The readout below the diagram gives its angle
off the bow.

Move the first diagram's **Heading off the wind** toward 0° and the lift disappears. The sail flaps,
or *luffs*, but drag remains and blows the boat backward. A boat unable to sail away from a
head-to-wind position is *in irons*. Move the slider toward 180° and the sail acts more like a
parachute, driven by drag rather than lift. In a real sail, airflow can separate from the cloth
when its angle to the airflow is too large, causing a stall. This model does not calculate that separation.

```ts {#wing}
import {play, slider} from 'typerion:input';
import {signal} from 'typerion:signal';
import {canvas, caption, legend, readout} from 'typerion:view';
import {add, angleBetween, scale, unit} from 'cell:vectors';
import type {Vector} from 'cell:vectors';
import {computeSailing, LUFF_DEGREES} from 'cell:forces';
import type {Sailing} from 'cell:forces';
import {CLOTH_CLEARANCE, computeSailCenter, drawArrow, drawBoat, drawWater, drawWind, INK} from 'cell:drawing';

const BOAT_PIXELS = 230;
const PIXELS_PER_UNIT = 11;
const PUSH_PIXELS_PER_UNIT = 2.8;
const LONGEST_STEP_SECONDS = 0.1;

/** Where the bow points, measured from straight into the wind. */
export const heading = slider({label: 'Heading off the wind', min: 0, max: 180, value: 45, step: 1, unit: 'deg'});
/** The boat is under way at its settled speed, and the camera rides along. */
const clock = play({label: 'sailing', autoplay: true});

legend([
  {ink: INK.wind, label: 'the wind'},
  {ink: INK.water, label: 'the water'},
  {ink: INK.push, label: 'push on the sail'}
]);
caption(
  'Use Heading off the wind to point the bow. Wind arrows and water dots show the flow past the boat. The orange arrow shows the sail’s push, mostly sideways at upwind headings.'
);

// What the picture is saying right now, set by the drawing and shown by the host as text.
const status = signal('');
readout(status);

// Where the boat has got to, carried from frame to frame. The camera rides along, so the boat holds
// its place in the picture and the water slides past under it.
let motion: {readonly seconds: number; readonly position: Vector} = {seconds: 0, position: {x: 0, y: 0}};

canvas(scene => {
  const frame = {origin: {x: scene.width / 2, y: scene.height / 2 + 10}, pixelsPerUnit: 1};
  const sailing = computeSailing(heading.get());
  const seconds = clock.get();
  const step = Math.min(LONGEST_STEP_SECONDS, Math.max(0, seconds - motion.seconds));
  motion = {seconds, position: add(motion.position, scale(sailing.velocity, step))};
  const camera = scale(motion.position, PIXELS_PER_UNIT);
  // The water slides past the boat the opposite way to the boat's motion, with north up the picture.
  const flow = {x: -sailing.velocity.x * PIXELS_PER_UNIT, y: sailing.velocity.y * PIXELS_PER_UNIT};
  drawWater(scene, camera, scene.color(INK.water), flow);
  // The true wind, blowing down the picture. Seen from a camera moving against it, the streaks hurry.
  drawWind(scene, scene.color(INK.wind), {seconds, camera});
  drawBoat(scene, frame, sailing, BOAT_PIXELS);

  // The push leaves from just past the cloth, so the arrow meets the sail rather than lying across it.
  const sailCenter = computeSailCenter(frame, sailing, BOAT_PIXELS);
  const push = scale(sailing.push, PUSH_PIXELS_PER_UNIT);
  const pushStart = add(sailCenter, scale(unit(push), CLOTH_CLEARANCE));
  drawArrow(scene, frame, pushStart, add(pushStart, push), scene.color(INK.push));

  status.set(describe(sailing).join('\n'));
});

function describe(sailing: Sailing): readonly string[] {
  if (sailing.isLuffing) {
    return [`within ${LUFF_DEGREES}° of the wind the sail flaps`, 'in irons, blown astern'];
  }
  return [`the wind's push on the sail points ${Math.round(angleBetween(sailing.push, sailing.heading))}° off the bow`];
}
```

```html {for=wing}
<canvas data-view width="640" height="520"></canvas>
```

```css {for=wing}
canvas {
  max-width: 480px;
}
```

<!-- cell the-squeeze -->
## Forces across and along the boat

The keel diagram splits the sail's push into components across and along the boat. On an upwind
heading, most of it acts across the boat toward the leeward side, away from the wind. The red arrow
shows this component. The hull and its keel, a fin below the water, resist sideways motion much more
than motion along the hull. During steady sailing, the water's sideways force on the keel balances
the sail's sideways force. The purple arrow shows that balance, not how quickly the boat reaches it.

The green arrow shows the remaining component along the boat. At an upwind sailing heading, it
drives the boat forward. The picture leaves out the hull's drag, which balances that component at
a steady speed. Use this diagram's **Heading off the wind** to compare the components at other headings.

An old analogy compares the boat to a wet seed squeezed between finger and thumb. The finger stands
for the force on the sail, and the thumb for the water's resistance at the keel. The seed slips out
along the direction in which it meets least resistance.[^squeeze]

[^squeeze]: Explaining a boat as a squeezed seed is an old idea, going back at least to a 1927 *Model
Engineer* article [@kappa1927].

```ts {#keel}
import {play, slider} from 'typerion:input';
import {signal} from 'typerion:signal';
import {canvas, caption, legend, readout} from 'typerion:view';
import {add, perpendicular, scale} from 'cell:vectors';
import {computeSailing, computeShare} from 'cell:forces';
import type {Sailing} from 'cell:forces';
import {advanceParticles, buildStreamlines, CLOTH_CLEARANCE, computeBow, computeHullFoil, computeSailCenter, drawArrow, drawBoat, drawParticles, drawStreamlines, EMPTY_PARTICLES, INK} from 'cell:drawing';
import type {Particles, Streamlines} from 'cell:drawing';

const BOAT_PIXELS = 230;
const PIXELS_PER_UNIT = 11;
const PUSH_PIXELS_PER_UNIT = 2.8;
const LONGEST_STEP_SECONDS = 0.1;
const LINE_ALPHA = 0.3;
const PARTICLE_ALPHA = 0.5;

export const heading = slider({label: 'Heading off the wind', min: 0, max: 180, value: 45, step: 1, unit: 'deg'});
/** The boat is under way at its settled speed, and the water streams past it. */
const clock = play({label: 'sailing', autoplay: true});

legend([
  {ink: INK.sideways, label: 'the air presses the sail'},
  {ink: INK.keel, label: 'the water presses the keel'},
  {ink: INK.forward, label: 'push along the boat'},
  {ink: INK.water, label: 'the water, as the hull meets it'}
]);
caption(
  'Across the boat, the sail and keel forces cancel. The green arrow shows the sail’s push along the boat. Hull drag, not drawn, balances it at a steady speed.'
);

// What the picture is saying right now, set by the drawing and shown by the host as text.
const status = signal('');
readout(status);

// The water's specks, carried from frame to frame, and its lines, kept until the heading changes,
// since tracing them is the dear part.
let motion: {readonly seconds: number; readonly particles: Particles} = {seconds: 0, particles: EMPTY_PARTICLES};
let lines: {readonly key: string; readonly streamlines: Streamlines} | undefined;

canvas(scene => {
  const frame = {origin: {x: scene.width / 2, y: scene.height / 2 + 10}, pixelsPerUnit: 1};
  const sailing = computeSailing(heading.get());
  const seconds = clock.get();
  const step = Math.min(LONGEST_STEP_SECONDS, Math.max(0, seconds - motion.seconds));
  const foil = computeHullFoil(frame, sailing, BOAT_PIXELS, PIXELS_PER_UNIT);
  const key = JSON.stringify(foil);
  const streamlines = lines?.key === key ? lines.streamlines : buildStreamlines(scene, foil);
  lines = {key, streamlines};
  motion = {seconds, particles: advanceParticles(scene, foil, streamlines, motion.particles, seconds, step)};
  drawStreamlines(scene, streamlines, scene.color(INK.water), LINE_ALPHA);
  drawParticles(scene, motion.particles, scene.color(INK.water), PARTICLE_ALPHA);
  drawBoat(scene, frame, sailing, BOAT_PIXELS);

  // The sideways forces balance. The last arrow shows the sail's component along the boat, leaving
  // out the hull drag that balances it at a steady speed.
  const leeward = scale(perpendicular(sailing.heading), Math.sign(sailing.sideways));
  const press = Math.abs(sailing.sideways) * PUSH_PIXELS_PER_UNIT;
  const sailCenter = computeSailCenter(frame, sailing, BOAT_PIXELS);
  const airEnd = add(sailCenter, scale(leeward, -CLOTH_CLEARANCE));
  drawArrow(scene, frame, add(airEnd, scale(leeward, -press)), airEnd, scene.color(INK.sideways));
  const waterEnd = scale(leeward, CLOTH_CLEARANCE);
  drawArrow(scene, frame, add(waterEnd, scale(leeward, press)), waterEnd, scene.color(INK.keel));
  // The forward part leaves the bow. In irons it is the drag on flapping cloth, and leaves the stern.
  const bow = computeBow(frame, sailing, BOAT_PIXELS);
  const leftOver = scale(sailing.heading, sailing.forward * PUSH_PIXELS_PER_UNIT);
  const from = sailing.forward >= 0 ? add(bow, scale(sailing.heading, CLOTH_CLEARANCE)) : add(scale(bow, -1), scale(sailing.heading, -CLOTH_CLEARANCE));
  drawArrow(scene, frame, from, add(from, leftOver), scene.color(INK.forward));

  status.set(describe(sailing).join('\n'));
});

function describe(sailing: Sailing): readonly string[] {
  if (sailing.isLuffing) {
    return ['the sail flaps, nothing presses sideways', 'in irons, blown astern'];
  }
  if (sailing.forward <= 0) {
    return ['the sail only part full, its push along the boat points aft', 'blown astern'];
  }
  return [`push along the boat: ${computeShare(sailing.forward, Math.hypot(sailing.forward, sailing.sideways))}% of the sail's push`];
}
```

```html {for=keel}
<canvas data-view width="640" height="520"></canvas>
```

```css {for=keel}
canvas {
  max-width: 480px;
}
```

```ts {#keel-numbers read=""}
import {heading} from 'cell:keel';
import {computeSailing} from 'cell:forces';

// Reading the slider at the top level re-runs this cell, and the prose that imports it, as it moves.
const degrees = heading.get();
const keel = computeSailing(degrees);

/** Describes the force balance at the keel diagram's selected heading. */
export const keelSentence = describeKeel();

function describeKeel(): string {
  if (keel.isLuffing) {
    return `At ${degrees}° off the wind the sail supplies no lift. The flapping cloth still produces drag, and the boat is blown backward. A boat stuck like this is in irons.`;
  }
  if (keel.forward <= 0) {
    return `At ${degrees}° off the wind the sail is only partly filled. Its force along the boat points backward, so the boat still moves away from the harbor.`;
  }
  if (Math.abs(keel.sideways) < keel.forward) {
    return `At ${degrees}° off the wind most of the sail's push acts along the boat. The sideways component balanced by the keel is smaller.`;
  }
  return `At ${degrees}° off the wind the forward component drives the boat despite the larger sideways force. Its steady speed is where hull drag balances that forward component.`;
}
```

<!-- cell the-keel-says-no -->
${cell.keelNumbers.keelSentence}

The water flowing past the hull shows another part of the balance. A real boat usually points a few
degrees to windward of its path through the water. This sideways slip, or *leeway*, gives the keel
an angle to the flow so it can produce lift. Like the sail, it is a wing, but in a fluid about 800
times denser than air. Here the small angle is set by hand for the drawing, not calculated from the
sideways force.

The view from above also hides *heeling*, the boat's lean. The sideways forces act high on the sail
and low on the keel, so they tend to roll the boat. The diagram shows their directions, not that lean.

<!-- cell getting-there -->
## Getting there

The boat can make progress on either side of the wind, even though it cannot sail straight into it.
To reach the harbor, it alternates between these upwind legs. Turning the bow through the wind is
*tacking*, and the zigzag course is *beating to windward*. Press **Play voyage** under the course,
then change **Tack angle**. Watch both the route and the dot on the graph that follows. They show
how the chosen heading affects progress toward the harbor.

```ts {#beating}
import {play, slider} from 'typerion:input';
import {effect, signal} from 'typerion:signal';
import {canvas, caption, readout} from 'typerion:view';
import {add, dot, length, perpendicular, scale, subtract, unit} from 'cell:vectors';
import type {Vector} from 'cell:vectors';
import {best, computeSailing} from 'cell:forces';
import type {Sailing} from 'cell:forces';
import {drawBoat, drawWind, INK, LABEL_FONT, toHeadingDegrees} from 'cell:drawing';

const BOAT_PIXELS = 56;
const PIXELS_PER_UNIT = 11;
/** The boat tacks before it gets further than this from the line to the harbor. */
const LANE_HALF_WIDTH = 190;
const START_Y = 630;
const HARBOR_Y = 70;
const HARBOR_RADIUS = 9;
/** How tightly the boat turns when the legs leave it room. Shorter legs force tighter turns. */
const TURN_RADIUS = 60;
/** A turn may round off at most this share of each leg it joins. */
const LEG_SHARE_PER_TURN = 4;
const VOYAGE_SECONDS = 30;
/** The course is drawn as a polyline sampled this often along it. */
const SAMPLE_PIXELS = 4;
/** With no way to the harbor the boat drifts this far, then holds, so the picture keeps it. */
const ADRIFT_PIXELS = 50;
/**
 * A heading that gains so little ground that the zigzag needs more legs than this is counted as
 * gaining none: the legs would be finer than the line that draws them, and the voyage would outlast
 * the clock many times over.
 */
const MAX_LEGS = 60;

/**
 * A piece of the course: a straight run, or the arc of a turn. Lengths are canvas pixels, and x runs
 * from the line to the harbor, which the picture puts down its middle. Each piece knows how long the
 * boat takes over it. A turn is drawn as an arc, which cuts the corner, but a boat loses way through
 * a tack, so the arc takes the time the corner would have. The voyage then takes what the curve says
 * it should: the distance upwind over the speed made good, however many turns the lane forces.
 */
type Straight = {
  readonly kind: 'straight';
  readonly from: Vector;
  readonly to: Vector;
  readonly length: number;
  readonly seconds: number;
};
type Arc = {
  readonly kind: 'arc';
  readonly center: Vector;
  readonly radius: number;
  readonly startAngle: number;
  /** Signed, in radians. Positive runs clockwise on the canvas. */
  readonly sweep: number;
  readonly length: number;
  readonly seconds: number;
};
type Piece = Straight | Arc;
type Course = {readonly pieces: readonly Piece[]; readonly seconds: number};

/**
 * How far off the wind the boat points on each leg. It starts at the best angle on the curve below,
 * so a nudge either way shows the trade.
 */
export const tack = slider({label: 'Tack angle', min: 0, max: 90, value: best.headingDegrees, step: 1, unit: 'deg'});
export const clock = play({label: 'voyage', duration: VOYAGE_SECONDS, loop: true});

// A new tack angle is a new voyage, so the clock goes back to the start and the boat with it.
effect(() => {
  tack.get();
  clock.set(0);
});

const start = {x: 0, y: START_Y};
const harbor = {x: 0, y: HARBOR_Y};
caption(
  'A zigzag route to the harbor at the selected Tack angle. The faint line shows the planned course, and the solid line shows the part sailed so far.'
);

/**
 * The corners of the zigzag, start and harbor included, or nothing when the heading gains no ground
 * worth the name. The boat crosses the wind as many times as the lane requires, in legs of equal
 * width, so the last leg lands on the harbor rather than beside it.
 */
function planCorners(sailing: Sailing): readonly Vector[] | undefined {
  if (sailing.madeGood <= 0) {
    return undefined;
  }
  const slope = Math.abs(sailing.velocity.x) / sailing.madeGood;
  const across = (START_Y - HARBOR_Y) * slope;
  const legs = Math.max(2, Math.ceil(across / (2 * LANE_HALF_WIDTH)) + 1);
  if (legs > MAX_LEGS) {
    return undefined;
  }
  const halfWidth = across / (2 * (legs - 1));
  const corners = Array.from({length: legs - 1}, (_, index) => {
    const traveled = halfWidth * (2 * index + 1);
    const side = index % 2 === 0 ? 1 : -1;
    return {x: side * halfWidth, y: START_Y - traveled / slope};
  });
  return [start, ...corners, harbor];
}

/** The course a heading sails, timed at its settled speed, or nothing when it never gets there. */
function planCourse(sailing: Sailing): Course | undefined {
  const corners = planCorners(sailing);
  return corners === undefined ? undefined : buildCourse(corners, sailing.speed * PIXELS_PER_UNIT);
}

/**
 * The course through the corners with each turn rounded: an arc tangent to both legs it joins. A turn
 * may take no more than a quarter of either leg, so short legs across the wind get tight turns and
 * the zigzag keeps its width, rather than dissolving into a wiggle up the middle of the lane.
 */
function buildCourse(corners: readonly Vector[], pixelsPerSecond: number): Course {
  const turns = corners.slice(1, -1).map((corner, index) => {
    const before = corners[index] ?? corner;
    const after = corners[index + 2] ?? corner;
    const inbound = unit(subtract(corner, before));
    const outbound = unit(subtract(after, corner));
    const turn = Math.acos(Math.max(-1, Math.min(1, dot(inbound, outbound))));
    const room = Math.min(length(subtract(corner, before)), length(subtract(after, corner))) / LEG_SHARE_PER_TURN;
    const trim = Math.min(room, TURN_RADIUS * Math.tan(turn / 2));
    const radius = trim / Math.tan(turn / 2);
    const entry = add(corner, scale(inbound, -trim));
    const exit = add(corner, scale(outbound, trim));
    const inside = Math.sign(dot(perpendicular(inbound), outbound));
    const center = add(entry, scale(perpendicular(inbound), inside * radius));
    const startAngle = Math.atan2(entry.y - center.y, entry.x - center.x);
    const endAngle = Math.atan2(exit.y - center.y, exit.x - center.x);
    const sweep = wrapAngle(endAngle - startAngle);
    // The arc is shorter than the two half-legs it replaces, but it takes their time.
    const arc = {
      kind: 'arc' as const,
      center,
      radius,
      startAngle,
      sweep,
      length: radius * Math.abs(sweep),
      seconds: (2 * trim) / pixelsPerSecond
    };
    return {entry, exit, arc};
  });
  const stops = [corners[0] ?? start, ...turns.flatMap(turn => [turn.entry, turn.exit]), corners.at(-1) ?? harbor];
  const straights = Array.from({length: stops.length / 2}, (_, index) => {
    const from = stops[index * 2] ?? start;
    const to = stops[index * 2 + 1] ?? from;
    const run = length(subtract(to, from));
    return {kind: 'straight' as const, from, to, length: run, seconds: run / pixelsPerSecond};
  });
  const pieces = straights.flatMap((straight, index) => {
    const arc = turns[index]?.arc;
    return arc === undefined ? [straight] : [straight, arc];
  });
  return {pieces, seconds: pieces.reduce((total, piece) => total + piece.seconds, 0)};
}

/** How far along the course the boat has got after some seconds, slowing through each turn. */
function computeDistance(course: Course, seconds: number): number {
  const state = course.pieces.reduce(
    ({left, distance}, piece) => {
      if (left >= piece.seconds) {
        return {left: left - piece.seconds, distance: distance + piece.length};
      }
      return {left: 0, distance: distance + piece.length * (left / piece.seconds)};
    },
    {left: Math.max(0, seconds), distance: 0}
  );
  return state.distance;
}

/** An angle folded into (-π, π], so a sweep is the short way round. */
function wrapAngle(radians: number): number {
  return Math.atan2(Math.sin(radians), Math.cos(radians));
}

/** Where the boat is and which way it points, a distance along the course. */
function locate(course: Course, distance: number): {readonly at: Vector; readonly tangent: Vector} {
  const remaining = Math.max(0, Math.min(computeLength(course), distance));
  const found = course.pieces.reduce<{readonly left: number; readonly piece: Piece | undefined}>(
    (state, piece) => {
      if (state.piece !== undefined) {
        return state;
      }
      if (state.left > piece.length) {
        return {left: state.left - piece.length, piece: undefined};
      }
      return {left: state.left, piece};
    },
    {left: remaining, piece: undefined}
  );
  const piece = found.piece ?? course.pieces.at(-1);
  if (piece === undefined) {
    return {at: start, tangent: {x: 0, y: -1}};
  }
  const along = found.piece === undefined ? piece.length : found.left;
  if (piece.kind === 'straight') {
    const tangent = unit(subtract(piece.to, piece.from));
    return {at: add(piece.from, scale(tangent, along)), tangent};
  }
  const angle = piece.startAngle + piece.sweep * (along / piece.length);
  const at = add(piece.center, {x: Math.cos(angle) * piece.radius, y: Math.sin(angle) * piece.radius});
  // Along the arc, the position's derivative is the radial turned a quarter turn, run backward for
  // a negative sweep.
  const radial = {x: Math.cos(angle), y: Math.sin(angle)};
  return {at, tangent: scale(perpendicular(radial), Math.sign(piece.sweep))};
}

/** Where a boat with no course has got to: in irons it is blown astern, past a beam reach it slides off. */
function locateAdrift(sailing: Sailing, seconds: number): {readonly at: Vector; readonly tangent: Vector} {
  const drift = Math.min(ADRIFT_PIXELS, Math.abs(sailing.speed) * PIXELS_PER_UNIT * seconds);
  const way = unit({x: sailing.velocity.x, y: -sailing.velocity.y});
  return {at: add(start, scale(way, drift)), tangent: {x: 0, y: -1}};
}

function computeLength(course: Course): number {
  return course.pieces.reduce((total, piece) => total + piece.length, 0);
}

/** How long the course at a tack angle takes, or nothing when it never gets there. */
export function computeArrivalSeconds(degrees: number): number | undefined {
  return planCourse(computeSailing(degrees))?.seconds;
}

function tracePath(context: CanvasRenderingContext2D, course: Course, upTo: number): void {
  const samples = Math.ceil(upTo / SAMPLE_PIXELS);
  context.beginPath();
  for (let sample = 0; sample <= samples; sample += 1) {
    const {at} = locate(course, Math.min(upTo, sample * SAMPLE_PIXELS));
    if (sample === 0) {
      context.moveTo(at.x, at.y);
    } else {
      context.lineTo(at.x, at.y);
    }
  }
  context.stroke();
}

// What the picture is saying right now, set by the drawing and shown by the host as text.
const status = signal('');
readout(status);

canvas(scene => {
  const sailing = computeSailing(tack.get());
  const seconds = clock.get();
  drawWind(scene, scene.color(INK.wind), {seconds});

  // The course is laid out about the line to the harbor, which runs up the middle of the picture.
  const {context} = scene;
  context.save();
  context.translate(scene.width / 2, 0);
  context.fillStyle = scene.ink;
  context.font = LABEL_FONT;
  context.textAlign = 'center';
  context.beginPath();
  context.arc(harbor.x, harbor.y, HARBOR_RADIUS, 0, Math.PI * 2);
  context.fill();
  context.fillText('harbor', harbor.x, harbor.y - 22);

  // The whole course is laid out faintly, so a reader sees it reach the harbor before the boat does.
  const course = planCourse(sailing);
  const arrival = course === undefined ? Infinity : course.seconds;
  const now = Math.min(seconds, arrival);
  const traveled = course === undefined ? 0 : computeDistance(course, now);
  if (course !== undefined) {
    context.strokeStyle = scene.color(INK.forward);
    context.lineWidth = 2;
    context.globalAlpha = 0.25;
    tracePath(context, course, computeLength(course));
    context.globalAlpha = 1;
    context.lineWidth = 3;
    tracePath(context, course, traveled);
  }

  const here = course === undefined ? locateAdrift(sailing, seconds) : locate(course, traveled);
  const headingDegrees = course === undefined ? tack.get() : toHeadingDegrees(here.tangent);
  drawBoat(scene, {origin: here.at, pixelsPerUnit: 1}, computeSailing(headingDegrees), BOAT_PIXELS);
  context.restore();
  status.set(describeVoyage(now, arrival, sailing));
});

function describeVoyage(now: number, arrival: number, sailing: Sailing): string {
  if (arrival === Infinity) {
    return describeAdrift(sailing);
  }
  if (now >= arrival) {
    return `arrived after ${Math.round(arrival)} s`;
  }
  return `${Math.round(now)} s`;
}

function describeAdrift(sailing: Sailing): string {
  if (sailing.isLuffing) {
    return 'in irons, blown astern';
  }
  if (sailing.speed < 0) {
    return 'the sail only part full, blown astern';
  }
  if (sailing.madeGood < 0) {
    return 'losing ground';
  }
  return 'all but no ground gained';
}
```

```html {for=beating}
<canvas data-view width="640" height="700"></canvas>
```

```css {for=beating}
canvas {
  max-width: 420px;
}
```

```ts {#polar}
import {canvas, caption} from 'typerion:view';
import {best, CURVE, WIND_SPEED} from 'cell:forces';
import {tack} from 'cell:beating';
import {LABEL_FONT} from 'cell:drawing';

// Room on the left for the axis's words, which are right-aligned against it.
const LEFT = 100;
const RIGHT = 600;
const TOP = 40;
const BOTTOM = 340;
const MADE_GOOD_MAX = WIND_SPEED / 2;

caption(
  'Speed toward the harbor at each heading off the wind. The large dot follows Tack angle, and the small dot marks the model’s best upwind heading.'
);
const xOf = (degrees: number) => LEFT + (degrees / 180) * (RIGHT - LEFT);
const yOf = (madeGood: number) => TOP + ((MADE_GOOD_MAX - madeGood) / (2 * MADE_GOOD_MAX)) * (BOTTOM - TOP);

canvas(({context, ink}) => {
  const degrees = tack.get();
  context.save();
  context.strokeStyle = ink;
  context.fillStyle = ink;
  context.font = LABEL_FONT;
  context.lineWidth = 2;

  // Axes: heading across, ground gained toward the harbor up, lost below the line.
  context.globalAlpha = 0.4;
  context.beginPath();
  context.moveTo(LEFT, yOf(0));
  context.lineTo(RIGHT, yOf(0));
  context.moveTo(LEFT, TOP);
  context.lineTo(LEFT, BOTTOM);
  context.stroke();
  context.globalAlpha = 1;
  context.textAlign = 'center';
  for (const mark of [0, 45, 90, 135, 180]) {
    context.fillText(`${mark}°`, xOf(mark), BOTTOM + 30);
  }
  context.textAlign = 'right';
  context.fillText('gains', LEFT - 10, TOP + 12);
  context.fillText('loses', LEFT - 10, BOTTOM - 4);

  context.lineWidth = 4;
  context.beginPath();
  for (const [index, sailing] of CURVE.entries()) {
    const x = xOf(sailing.headingDegrees);
    const y = yOf(sailing.madeGood);
    if (index === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  }
  context.stroke();

  // The best heading, and where the tack slider is.
  context.globalAlpha = 0.5;
  context.beginPath();
  context.arc(xOf(best.headingDegrees), yOf(best.madeGood), 7, 0, Math.PI * 2);
  context.fill();
  context.globalAlpha = 1;
  const here = CURVE[Math.round(degrees)];
  if (here !== undefined) {
    context.beginPath();
    context.arc(xOf(here.headingDegrees), yOf(here.madeGood), 11, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
});
```

```html {for=polar}
<canvas data-view width="640" height="400"></canvas>
```

```css {for=polar}
canvas {
  max-width: 480px;
}
```

```ts {#course-numbers read=""}
import {computeArrivalSeconds, tack} from 'cell:beating';
import {best, computeSailing} from 'cell:forces';

const degrees = tack.get();
const course = computeSailing(degrees);
const arrival = computeArrivalSeconds(degrees);
const bestArrival = computeArrivalSeconds(best.headingDegrees);

/**
 * The trade at this tack angle against the best one, as a whole sentence, so it is true at every
 * stop of the slider. The seconds are compared rounded, as they are printed.
 */
export const courseSentence = describeCourse();

function describeCourse(): string {
  if (course.isLuffing) {
    return `At ${degrees}° the sail flaps and the boat is in irons, drifting away from the harbor.`;
  }
  if (course.speed <= 0) {
    return `At ${degrees}° the sail is only partly filled. Drag overcomes its forward lift component, and the boat is blown backward.`;
  }
  if (arrival === undefined || bestArrival === undefined) {
    return `At ${degrees}° nearly all the boat's speed is across the wind, with no useful progress toward the harbor.`;
  }
  const seconds = Math.round(arrival);
  const bestSeconds = Math.round(bestArrival);
  if (degrees === best.headingDegrees) {
    return `At ${degrees}° the model puts the harbor ${seconds} seconds away, sooner than at any other whole-degree angle.`;
  }
  if (seconds === bestSeconds) {
    return `At ${degrees}° the harbor is ${seconds} seconds away, as soon as at the best angle, ${best.headingDegrees}°.`;
  }
  return `At ${degrees}° the harbor is ${seconds} seconds away, ${seconds - bestSeconds} more than at the best angle, ${best.headingDegrees}°.`;
}
```

<!-- cell the-best-angle -->
For an upwind destination, the useful part of the boat's speed is the component toward the harbor,
called its speed *made good*. Point too close to the wind and the sail barely fills. Point too far
off and more of the boat's speed carries it across the wind rather than toward the harbor.
${cell.courseNumbers.courseSentence} The graph above shows this tradeoff across the model's headings.
Its peak marks the best angle. Near head-to-wind, the curve falls below the horizontal zero line
because the boat is blown astern. It crosses that line again on a beam reach, when the boat moves
across the wind without gaining ground upwind.

The curve also shows a downwind tradeoff. At dead downwind the model relies on drag. A little off
that heading, lift contributes too, and the boat can travel away from the harbor faster despite
sailing at an angle to it. Racing crews may zigzag downwind for the same reason: progress toward
their destination matters more than taking the shortest path.

<!-- cell take-the-helm -->
## Take the helm

The next diagram adds acceleration and steering. The autopilot sails alternating upwind legs and
tacks between them, aiming to reach the harbor. Watch how the orange force arrow changes through
each turn, and compare it with the wake. On the upwind legs, the push is mostly sideways even while
the boat gains ground toward the harbor.

Drag on the water or move **Heading** to take the helm. Point too close to the wind and the sail
luffs. If the boat loses its forward speed, it can begin drifting away from the harbor. Choose a
heading to either side, let it gather speed, then turn through the wind onto the other tack. Spending
too long head-to-wind can leave it in irons. Choose **Autopilot** under **Helm** to hand back control.

The wake records the result of those choices. A successful upwind leg brings the boat closer without
pointing straight at the harbor. The sail supplies a forward component of force, and the keel
resists the much larger sideways component. Steering links those legs into a route to the destination.

```ts {#helm}
import {choice, play, slider} from 'typerion:input';
import {signal} from 'typerion:signal';
import {canvas, caption, legend, readout, view} from 'typerion:view';
import type {Scene} from 'typerion:view';
import {add, length, scale, subtract, unit} from 'cell:vectors';
import type {Vector} from 'cell:vectors';
import {best, computeAt, computeHullDrag} from 'cell:forces';
import {CLOTH_CLEARANCE, computeMiddle, computeSailCenter, drawArrow, drawBoat, drawWake, drawWater, drawWind, EMPTY_TRAIL, extendTrail, INK, LABEL_FONT, toFollowingCanvas, toHeadingDegrees} from 'cell:drawing';
import type {Camera, Trail} from 'cell:drawing';

/** A small boat on a fixed camera, so the whole voyage from the start to the harbor fits the canvas. */
const BOAT_PIXELS = 80;
const PIXELS_PER_UNIT = 7;
const PUSH_PIXELS_PER_UNIT = 1.6;
const BOAT_MASS = 24;
/** The tiller is not instant: the boat swings toward the asked heading this fast. */
const TURN_DEGREES_PER_SECOND = 90;
const LONGEST_STEP_SECONDS = 0.1;
/** The harbor lies this far straight upwind of the start, in model units, and this close counts as in. */
const HARBOR_DISTANCE = 80;
const HARBOR_RADIUS = 4;
const HARBOR_DOT = 9;
/** The start sits this far below the canvas center, which puts the harbor near the top. */
const START_BELOW_CENTER = 280;
/** The autopilot's angle off the wind, the best one on the curve, and how far from the line to the harbor it lets the boat stray. */
const TACK_DEGREES = best.headingDegrees;
const LANE_HALF_WIDTH = 30;
/** A boat this far past the canvas edge, in model units, is out of sight and starts over. */
const OUT_OF_SIGHT = 6;
/** After making the harbor, the boat rests this long before the next voyage starts. */
const REST_SECONDS = 4;
const VOYAGE_SECONDS = 600;
const HALF_TURN_DEGREES = 180;
const FULL_TURN_DEGREES = 360;
/** A beam reach, the wind straight across the boat, and how far either side of it still reads as one: neither gaining nor losing much ground upwind. */
const QUARTER_TURN_DEGREES = 90;
const REACH_HALF_WIDTH = 15;

type Helm = 'autopilot' | 'you';

type Voyage = {
  readonly seconds: number;
  readonly headingDegrees: number;
  readonly speed: number;
  readonly position: Vector;
  readonly trail: Trail;
  /** When the boat made the harbor, if it has. */
  readonly arrivedAt: number | undefined;
  /** Who was steering, which side of the wind the autopilot is on, and the heading it last asked for. */
  readonly helm: Helm;
  readonly tack: 1 | -1;
  readonly asked: number;
};

/** Where the bow points, from straight into the wind: left of it below zero, right of it above. */
export const heading = slider({label: 'Heading', min: -180, max: 180, value: TACK_DEGREES, step: 1, unit: 'deg'});
/** Who steers. Dragging on the water, or moving the slider, takes the helm. This hands it back. */
export const helm = choice({label: 'Helm', options: [{value: 'autopilot', label: 'Autopilot'}, {value: 'you', label: 'You'}], value: 'autopilot'});
const clock = play({label: 'voyage', duration: VOYAGE_SECONDS, loop: true, autoplay: true});

const harbor = {x: 0, y: HARBOR_DISTANCE};
legend([
  {ink: INK.wind, label: 'the wind'},
  {ink: INK.water, label: 'the water'},
  {ink: INK.push, label: 'push on the sail'}
]);
caption(
  'The autopilot alternates upwind legs and turns through the wind to reach the harbor. Drag on the water to steer, then choose Autopilot under Helm to return control.'
);

/** The camera holds still, with the start low on the canvas and the harbor straight up from it. */
function computeCamera(picture: {readonly width: number; readonly height: number}): Camera {
  return {origin: {x: picture.width / 2, y: picture.height / 2 + START_BELOW_CENTER}, boat: {x: 0, y: 0}, pixelsPerUnit: PIXELS_PER_UNIT};
}

/** A fresh voyage at the start. Every voyage begins on autopilot, and the reader takes over by dragging. */
function atRest(seconds: number, askedNow: number): Voyage {
  return {
    seconds,
    headingDegrees: askedNow,
    speed: 0,
    position: {x: 0, y: 0},
    trail: EMPTY_TRAIL,
    arrivedAt: undefined,
    helm: 'autopilot',
    tack: 1,
    asked: askedNow
  };
}

/** The shorter way round from one heading to another, in signed degrees. */
function computeSwing(fromDegrees: number, toDegrees: number): number {
  const difference = (toDegrees - fromDegrees) % FULL_TURN_DEGREES;
  if (difference > HALF_TURN_DEGREES) {
    return difference - FULL_TURN_DEGREES;
  }
  if (difference < -HALF_TURN_DEGREES) {
    return difference + FULL_TURN_DEGREES;
  }
  return difference;
}

/**
 * What a sailor does: hold a tack until the boat reaches the edge of the lane, or the line from which
 * the other tack lands on the harbor, then turn through the wind.
 */
function steerAutopilot(voyage: Voyage): {readonly tack: 1 | -1; readonly asked: number} {
  const reach = harbor.y - voyage.position.y;
  const limit = Math.min(LANE_HALF_WIDTH, reach);
  const tack = voyage.tack * voyage.position.x >= limit ? -voyage.tack : voyage.tack;
  return {tack: tack === 1 ? 1 : -1, asked: tack * TACK_DEGREES};
}

function advance(scene: Scene, voyage: Voyage, seconds: number, helmNow: Helm, askedNow: number): Voyage {
  const step = Math.min(LONGEST_STEP_SECONDS, Math.max(0, seconds - voyage.seconds));
  if (voyage.arrivedAt !== undefined) {
    return seconds - voyage.arrivedAt > REST_SECONDS ? atRest(seconds, askedNow) : {...voyage, seconds, helm: helmNow};
  }
  const steering = helmNow === 'autopilot' ? steerAutopilot(voyage) : {tack: voyage.tack, asked: askedNow};
  const swing = computeSwing(voyage.headingDegrees, steering.asked);
  const turn = Math.sign(swing) * Math.min(Math.abs(swing), TURN_DEGREES_PER_SECOND * step);
  const headingDegrees = voyage.headingDegrees + turn;
  const sailing = computeAt(headingDegrees, voyage.speed);
  const acceleration = (sailing.forward - computeHullDrag(voyage.speed)) / BOAT_MASS;
  const speed = voyage.speed + acceleration * step;
  const position = add(voyage.position, scale(sailing.heading, speed * step));
  if (checkIsOutOfSight(scene, position)) {
    return atRest(seconds, askedNow);
  }
  const isIn = length(subtract(harbor, position)) <= HARBOR_RADIUS;
  return {
    seconds,
    headingDegrees,
    speed,
    position,
    trail: extendTrail(voyage.trail, position, seconds),
    arrivedAt: isIn ? seconds : undefined,
    helm: helmNow,
    tack: steering.tack,
    asked: steering.asked
  };
}

function checkIsOutOfSight(scene: Scene, position: Vector): boolean {
  const at = toFollowingCanvas(computeCamera(scene), position);
  const margin = OUT_OF_SIGHT * PIXELS_PER_UNIT;
  return at.x < -margin || at.x > scene.width + margin || at.y < -margin || at.y > scene.height + margin;
}

function drawHarbor(scene: Scene): void {
  const at = toFollowingCanvas(computeCamera(scene), harbor);
  const {context} = scene;
  context.save();
  context.fillStyle = scene.ink;
  context.font = LABEL_FONT;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.beginPath();
  context.arc(at.x, at.y, HARBOR_DOT, 0, Math.PI * 2);
  context.fill();
  context.fillText('harbor', at.x, at.y - 24);
  context.restore();
}

// One phrase for each way the boat can be going, so the readout changes when the sailing does and not
// with every degree. Who steers is on the helm control, and the zigzag scene already keeps the time.
function describe(voyage: Voyage): string {
  if (voyage.arrivedAt !== undefined) {
    return 'made the harbor';
  }
  if (computeAt(voyage.headingDegrees, voyage.speed).isLuffing) {
    return describeLuffing(voyage);
  }
  const offTheWind = Math.abs(computeSwing(0, voyage.headingDegrees));
  if (offTheWind < QUARTER_TURN_DEGREES - REACH_HALF_WIDTH) {
    return 'beating upwind, gaining ground';
  }
  if (offTheWind <= QUARTER_TURN_DEGREES + REACH_HALF_WIDTH) {
    return 'on a reach, across the wind';
  }
  return 'running downwind, losing ground';
}

/**
 * A flapping sail is three different moments. Turning with way on toward a heading where the sail fills
 * again is a tack. Still moving forward otherwise, the boat is slowing. Stopped or moving backwards, it
 * is in irons.
 */
function describeLuffing(voyage: Voyage): string {
  const isTurning = computeSwing(voyage.headingDegrees, voyage.asked) !== 0;
  const isAskedFilling = !computeAt(voyage.asked, voyage.speed).isLuffing;
  if (voyage.speed > 0 && isTurning && isAskedFilling) {
    return 'tacking, turning through the wind';
  }
  if (voyage.speed > 0) {
    return 'head to wind, losing way';
  }
  return 'in irons, blown astern';
}

function draw(scene: Scene, voyage: Voyage): void {
  const camera = computeCamera(scene);
  const sailing = computeAt(voyage.headingDegrees, voyage.speed);
  const middle = computeMiddle(voyage.position, sailing, BOAT_PIXELS, PIXELS_PER_UNIT);
  const frame = {origin: toFollowingCanvas(camera, middle), pixelsPerUnit: 1};
  drawWater(scene, {x: 0, y: 0}, scene.color(INK.water));
  drawWind(scene, scene.color(INK.wind), {seconds: voyage.seconds});
  drawWake(scene, camera, voyage.trail, voyage.position);
  drawHarbor(scene);
  drawBoat(scene, frame, sailing, BOAT_PIXELS);

  const sailCenter = computeSailCenter(frame, sailing, BOAT_PIXELS);
  const push = scale(sailing.push, PUSH_PIXELS_PER_UNIT);
  const pushStart = add(sailCenter, scale(unit(push), CLOTH_CLEARANCE));
  drawArrow(scene, frame, pushStart, add(pushStart, push), scene.color(INK.push));
  status.set(describe(voyage));
}

// What the picture is saying right now, set by the drawing and shown by the host as text.
const status = signal('');
readout(status);

// The voyage carried from frame to frame. It is first made inside the drawing, because a control read
// at the cell's top level would run the whole cell again, and start a new voyage, at every nudge.
let voyage: Voyage | undefined;

const picture = canvas(scene => {
  const seconds = clock.get();
  const helmNow = helm.get();
  const askedNow = heading.get();
  // A slider moved while the autopilot held it is the reader taking over.
  if (voyage !== undefined && voyage.helm === 'autopilot' && helmNow === 'autopilot' && askedNow !== voyage.asked) {
    helm.set('you');
    return;
  }
  const current = voyage === undefined || seconds < voyage.seconds ? atRest(seconds, askedNow) : advance(scene, voyage, seconds, helmNow, askedNow);
  voyage = current;
  // A fresh voyage hands the helm back, and the control says so.
  if (current.helm !== helmNow) {
    helm.set(current.helm);
  }
  // The autopilot moves the slider, so the reader sees what it asks for and can take over from there.
  if (helmNow === 'autopilot' && askedNow !== current.asked) {
    heading.set(current.asked);
  }
  draw(scene, current);
});

// Dragging on the water points the bow at the finger and takes the helm. The slider follows, since
// setting its signal moves it too, and stays the way to steer by keyboard.
function steerToward(event: PointerEvent): void {
  if (voyage === undefined) {
    return;
  }
  const pointer = picture.locate(event);
  const sailing = computeAt(voyage.headingDegrees, voyage.speed);
  const boat = toFollowingCanvas(computeCamera(picture), computeMiddle(voyage.position, sailing, BOAT_PIXELS, PIXELS_PER_UNIT));
  helm.set('you');
  heading.set(Math.round(toHeadingDegrees(subtract(pointer, boat))));
}
view.addEventListener('pointerdown', event => {
  view.setPointerCapture(event.pointerId);
  steerToward(event);
});
view.addEventListener('pointermove', event => {
  if (event.buttons !== 0) {
    steerToward(event);
  }
});
```

```html {for=helm}
<canvas data-view width="640" height="700"></canvas>
```

```css {for=helm}
canvas {
  max-width: 480px;
}
canvas {
  touch-action: none;
  cursor: crosshair;
}
```

<!-- cell two-wings -->
## Two wings

The keel diagram shows the water flowing around the hull, but the keel itself is a wing below the
waterline. Leeway gives it the angle it needs to produce lift. Sail and keel therefore work as a
pair: one deflects air, the other water. Their sideways forces balance during a steady upwind leg,
while the sail's forward component balances hull drag at a steady speed.

These diagrams use a toy model: a flat-plate sail, hull drag proportional to speed squared, and a
small leeway angle set by hand for the drawing. The calculated path follows the heading rather than
including that slip. Real sails and hulls have more complicated behavior, including stall and
heeling, so the curve is not a prediction of a real boat's speed or best heading. It illustrates
the force balance and the choice of course that make upwind sailing possible.

```bibtex {.references}
@article{kappa1927,
  author = {Kappa},
  title = {Model Yacht Designing: The Keel},
  journal = {The Model Engineer and Light Machinery Review},
  year = {1927},
  pages = {138--140},
  url = {https://usvmyg.org/archives/the-model-engineer-and-amateur-electrician-1927/}
}
```
