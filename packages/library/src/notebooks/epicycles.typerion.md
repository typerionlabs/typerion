---
typerion: 1
title: "Draw a logo with spinning circles"
summary: "How a Fourier sum turns a logo's outline into a chain of spinning circles."
preview: "drawing"
---

<!-- cell intro -->
A point on a spinning circle traces a loop. Put another circle on that point, and the two motions
add. A chain of them can follow a logo's outline.

```csv {#mark read=""}
path
M70.000 20.429L70.000 23.679L68.276 23.872L66.574 24.105L62.969 24.720L59.123 25.528L54.956 26.557L54.956 3.086L54.844 3.017L35.083 5.981L34.956 6.072L34.956 33.350L32.405 34.435L29.958 35.528L27.602 36.635L25.140 37.853L22.990 38.974L20.768 40.199L18.852 41.318L16.899 42.531L15.098 43.729L13.587 44.811L12.099 45.968L10.887 47.003L9.741 48.100L8.856 49.071L8.136 50.005L7.588 50.898L7.363 51.367L7.192 51.821L7.076 52.261L7.022 52.616L7.008 53.027L7.041 53.357L7.134 53.737L7.257 54.041L7.420 54.328L7.666 54.651L7.914 54.901L8.261 55.180L9.033 55.629L10.069 56.029L11.188 56.313L12.586 56.535L14.021 56.656L15.746 56.701L17.464 56.663L19.480 56.535L21.634 56.318L23.909 56.013L23.909 59.995L29.896 58.860L29.909 54.912L32.332 54.363L34.956 53.710L34.956 86.000L54.942 82.003L54.956 46.947L57.696 45.775L60.350 44.575L62.896 43.358L65.524 42.027L67.821 40.792L70.160 39.455L72.174 38.226L74.189 36.908L76.021 35.610L77.660 34.339L79.096 33.102L80.233 31.996L81.251 30.844L81.986 29.828L82.516 28.863L82.702 28.402L82.834 27.956L82.917 27.455L82.928 27.044L82.882 26.649L82.778 26.272L82.614 25.914L82.394 25.581L82.118 25.272L81.788 24.988L81.405 24.728L80.969 24.493L80.483 24.282L79.854 24.065L78.511 23.750L77.000 23.549L76.998 19.000L70.000 20.429Z
M70.000 26.312L70.000 26.877L68.614 26.622L67.108 26.492L65.443 26.472L63.626 26.562L61.666 26.760L59.570 27.065L57.346 27.475L54.956 28.000L54.956 27.659L55.896 27.442L57.660 27.068L59.346 26.753L60.953 26.496L62.629 26.281L64.754 26.098L66.691 26.042L68.544 26.117L69.487 26.220L70.000 26.312Z
M73.008 28.386L74.059 28.172L74.338 28.540L74.637 29.118L74.830 29.795L74.899 30.445L74.852 31.181L74.739 31.728L74.559 32.285L74.314 32.851L73.958 33.499L73.573 34.083L73.063 34.750L72.470 35.427L71.876 36.035L70.497 37.271L68.977 38.450L67.115 39.725L65.147 40.935L62.815 42.236L60.413 43.463L57.803 44.693L54.956 45.939L54.956 45.660L57.731 44.419L60.482 43.083L62.871 41.816L65.188 40.467L66.914 39.359L68.470 38.259L69.849 37.169L71.043 36.095L72.111 34.965L72.587 34.374L72.950 33.863L73.302 33.288L73.554 32.793L73.753 32.306L73.897 31.827L73.987 31.358L74.021 30.899L73.998 30.449L73.917 30.011L73.777 29.579L73.581 29.166L73.332 28.783L73.008 28.386Z
M34.956 34.390L34.956 34.812L33.170 35.625L31.355 36.496L29.776 37.295L28.122 38.179L26.697 38.986L25.217 39.873L23.957 40.678L22.666 41.560L21.582 42.355L20.682 43.065L19.768 43.844L19.025 44.536L18.291 45.293L17.715 45.961L17.171 46.688L16.770 47.326L16.425 48.016L16.208 48.618L16.073 49.264L16.048 49.824L16.131 50.420L16.306 50.923L16.571 51.380L16.971 51.838L17.368 52.167L17.896 52.496L18.433 52.753L19.114 53.002L20.141 53.269L21.301 53.460L22.587 53.576L23.909 53.617L23.909 54.059L22.546 54.023L21.329 53.921L20.220 53.754L19.221 53.525L18.332 53.233L17.557 52.881L16.896 52.470L16.307 51.956L15.993 51.576L15.769 51.219L15.573 50.784L15.443 50.327L15.384 49.914L15.379 49.425L15.440 48.920L15.567 48.400L15.760 47.866L16.018 47.317L16.341 46.756L16.677 46.254L17.565 45.149L18.679 44.008L20.018 42.834L21.580 41.633L23.366 40.410L25.371 39.170L27.597 37.916L30.040 36.654L33.071 35.221L34.956 34.390Z
M34.956 35.700L34.956 36.068L33.426 36.871L31.899 37.734L30.475 38.607L29.158 39.486L27.438 40.770L26.047 41.976L25.318 42.704L24.737 43.356L24.238 43.998L23.823 44.626L23.466 45.301L23.235 45.897L23.096 46.474L23.050 47.030L23.112 47.615L23.272 48.122L23.569 48.655L23.966 49.158L24.438 49.604L24.983 49.993L25.602 50.327L26.292 50.604L27.053 50.826L27.964 51.005L28.957 51.117L30.032 51.164L31.088 51.150L32.315 51.072L33.621 50.930L34.956 50.731L34.956 51.151L32.976 51.429L31.232 51.580L29.639 51.621L28.108 51.547L26.832 51.370L25.643 51.070L25.115 50.879L24.631 50.660L24.193 50.414L23.799 50.143L23.451 49.845L23.149 49.522L22.892 49.174L22.681 48.801L22.516 48.405L22.400 47.994L22.333 47.572L22.315 47.139L22.346 46.695L22.427 46.241L22.711 45.365L22.934 44.886L23.208 44.398L23.854 43.463L24.678 42.506L25.680 41.529L26.861 40.536L28.221 39.531L29.871 38.449L31.606 37.428L33.929 36.202L34.956 35.700Z
M34.956 37.109L34.956 49.248L33.556 49.213L32.343 49.081L31.208 48.844L30.231 48.514L29.456 48.125L28.823 47.669L28.332 47.151L28.139 46.871L27.965 46.540L27.849 46.235L27.761 45.880L27.714 45.165L27.825 44.397L28.079 43.631L28.481 42.831L29.033 41.999L29.741 41.143L30.547 40.323L31.495 39.490L32.587 38.648L33.914 37.746L34.956 37.109Z
M54.956 43.168L54.956 30.678L56.178 30.639L57.279 30.664L58.589 30.786L59.811 31.019L60.860 31.350L61.319 31.550L61.775 31.798L62.138 32.042L62.456 32.307L62.727 32.590L62.973 32.925L63.145 33.244L63.269 33.579L63.351 33.966L63.376 34.333L63.338 34.847L63.231 35.341L63.054 35.854L62.807 36.386L62.490 36.935L62.102 37.498L61.644 38.074L61.114 38.660L59.905 39.805L58.433 40.970L56.786 42.087L54.956 43.168Z
M54.956 29.372L54.956 29.041L57.402 28.672L58.607 28.547L59.748 28.470L61.134 28.441L62.502 28.497L63.654 28.629L64.767 28.853L65.614 29.111L66.417 29.459L67.102 29.875L67.666 30.358L68.109 30.905L68.407 31.465L68.608 32.121L68.676 32.808L68.621 33.465L68.454 34.145L68.173 34.845L67.779 35.563L67.273 36.298L66.653 37.048L65.922 37.812L65.077 38.587L64.120 39.371L63.144 40.098L61.971 40.897L60.797 41.634L59.409 42.441L58.037 43.183L56.572 43.924L54.956 44.690L54.956 44.049L56.497 43.256L57.931 42.463L59.280 41.663L60.542 40.859L61.714 40.054L62.793 39.252L63.775 38.457L64.727 37.606L65.439 36.899L66.062 36.206L66.594 35.531L67.033 34.875L67.377 34.242L67.623 33.635L67.769 33.055L67.813 32.555L67.751 31.992L67.568 31.467L67.271 30.963L66.876 30.512L66.385 30.116L65.802 29.774L65.130 29.486L64.299 29.232L63.451 29.055L62.524 28.932L61.521 28.860L60.344 28.843L59.192 28.881L57.975 28.971L56.455 29.145L54.956 29.372Z
M29.909 53.159L32.456 52.742L34.956 52.237L34.956 52.592L32.361 53.140L29.909 53.561L29.909 53.159Z
M17.883 19.000L17.883 24.999L22.872 24.002L22.883 18.012L17.883 19.000Z
```

<!-- cell python-heading -->
## The outline as circles

The logo has ten separate outlines, sampled from its SVG paths at 256 points each. A Fourier
transform splits each outline into circles with different radii, starting angles and speeds.
**Circles** sets how many to keep in each chain. Move it from 3 toward 50 to sharpen the drawing below.

```python {#fourier read="code output"}
import numpy as np
import typerion.input as ui
from svg.path import parse_path
from cell.mark import rows

circles = ui.slider(label='Circles', min=3, max=50, value=12, step=1)
coefficients = []
for stroke, row in enumerate(rows):
    outline = parse_path(row['path'])
    points = np.array([outline.point(t) - (44 + 44j)
        for t in np.arange(256) / 256])
    spectrum = np.fft.fft(points) / len(points)
    for frequency, z in zip(np.fft.fftfreq(256, 1 / 256), spectrum):
        if frequency != 0:
            coefficients.append(dict(stroke=stroke, frequency=int(frequency),
                amplitude=float(abs(z)), phase=float(np.angle(z)),
                cx=float(spectrum[0].real), cy=float(spectrum[0].imag)))
__all__ = ['circles', 'coefficients']
```

<!-- cell sql-heading -->
## The biggest circles first

Large circles carry the broad shape. Small ones add corners and fine detail. The query keeps the
largest circles in each outline and adds their squared radii to measure how much of the outline's
variation they retain, leaving out its center.

```sql {#largest columns="stroke:number frequency:number amplitude:number phase:number cx:number cy:number share:number" read="code"}
with ranked as (
  select *, row_number() over (partition by stroke order by amplitude desc, frequency) as size_rank
  from cell.fourier.coefficients
)
select * exclude (size_rank),
  sum(amplitude ** 2) over (order by amplitude desc, stroke, frequency rows unbounded preceding)
    / (select sum(amplitude ** 2) from cell.fourier.coefficients) as share
from ranked where size_rank <= $cell.fourier.circles
order by amplitude desc, stroke, frequency
```

<!-- cell formula -->
$z(t)=c_0+\sum_{k=1}^{${cell.fourier.circles}} a_k e^{i(2\pi f_k t+\phi_k)}$ · ${cell.fourier.circles} circles per outline retain ${Math.round(10000 * cell.largest.rows.at(-1)!.share) / 100}% of the variation.

<!-- cell typescript-heading -->
## The tip draws the line

The end of each circle carries the next, and the last tip draws the line. The pen lifts between
outlines. Click the drawing to pause, or drag across it to scrub.

```ts {#drawing read="code output"}
import {rows} from 'cell:largest';
import {circles} from 'cell:fourier'; // F12: Python definition.
// F2 renames it across languages. Shift+F12 finds every use.
import {canvas, view, visible, reducedMotion} from 'typerion:view';
import {effect, signal} from 'typerion:signal';

const SAMPLES = 256, LAP_MS = 12000, SCALE = 3, TAU = 2 * Math.PI, DRAG_PX = 3;
const progress = signal(1), isPaused = signal(false);
const strokes = Array.from(
  {length: Math.max(...rows.map(r => r.stroke)) + 1},
  (_, n) => rows.filter(r => r.stroke === n)
);
function chain(parts: typeof rows, t: number) {
  let x = 320 + SCALE * parts[0]!.cx, y = 180 + SCALE * parts[0]!.cy;
  return [{x, y, radius: 0}, ...parts.map(({frequency, amplitude, phase}) => {
    const angle = TAU * frequency * t + phase;
    x += SCALE * amplitude * Math.cos(angle);
    y += SCALE * amplitude * Math.sin(angle);
    return {x, y, radius: SCALE * amplitude};
  })];
}
const traces = strokes.map(parts => Array.from(
  {length: SAMPLES + 1}, (_, n) => chain(parts, n / SAMPLES).at(-1)!
));
canvas(({context: c, color}) => {
  const t = progress.get() * strokes.length;
  const active = Math.min(strokes.length - 1, Math.floor(t));
  c.strokeStyle = color('blue');
  c.lineWidth = 2;
  for (let stroke = 0; stroke <= active; stroke++) {
    const end = stroke < active ? SAMPLES : Math.floor((t - active) * SAMPLES);
    c.beginPath();
    for (let n = 0; n <= end; n++) {
      const p = traces[stroke]![n]!;
      c.lineTo(p.x, p.y);
    }
    c.stroke();
  }
  const tips = chain(strokes[active]!, t - active);
  c.strokeStyle = color('grey');
  c.lineWidth = 1;
  for (let n = 1; n < tips.length; n++) {
    const from = tips[n - 1]!, to = tips[n]!;
    c.beginPath();
    c.arc(from.x, from.y, to.radius, 0, TAU);
    c.moveTo(from.x, from.y);
    c.lineTo(to.x, to.y);
    c.stroke();
  }
  const tip = tips.at(-1)!;
  c.fillStyle = color('orange');
  c.beginPath();
  c.arc(tip.x, tip.y, 4, 0, TAU);
  c.fill();
  const percent = Math.round(progress.get() * 100);
  view.setAttribute('aria-valuenow', String(percent));
  view.setAttribute('aria-valuetext', `${percent}% drawn with ${circles} circles`);
});
effect(() => {
  if (reducedMotion.get()) {
    progress.set(1);
    return;
  }
  if (!visible.get() || isPaused.get()) {
    return;
  }
  let last = performance.now(), frame = 0;
  const tick = (now: number) => {
    progress.set((progress.get() + (now - last) / LAP_MS) % 1);
    last = now;
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
});
let startX = 0, startTime = 1;
view.onpointerdown = event => {
  startX = event.clientX;
  startTime = progress.get();
  view.setPointerCapture(event.pointerId);
};
view.onpointermove = event => {
  const distance = event.clientX - startX;
  if (!view.hasPointerCapture(event.pointerId) || Math.abs(distance) < DRAG_PX) {
    return;
  }
  isPaused.set(true);
  progress.set(Math.max(0, Math.min(1, startTime + distance / view.clientWidth)));
};
view.onpointerup = event => {
  if (Math.abs(event.clientX - startX) < DRAG_PX) {
    isPaused.set(!isPaused.get());
  }
};
view.onkeydown = event => {
  if (event.key === ' ') {
    event.preventDefault();
    isPaused.set(!isPaused.get());
  }
  const next: Record<string, number> = {
    Home: 0, End: 1,
    ArrowLeft: progress.get() - 0.02, ArrowRight: progress.get() + 0.02
  };
  if (event.key in next) {
    event.preventDefault();
    isPaused.set(true);
    progress.set(Math.max(0, Math.min(1, next[event.key]!)));
  }
};
```

```html {for=drawing}
<canvas data-view data-autoplay width="640" height="360" tabindex="0" role="slider" aria-label="Drawing progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" aria-describedby="drawing-help"></canvas>
<span id="drawing-help" class="sr-only">Click to pause or play. Drag or use the arrow keys to scrub. Home and End jump to the start and finish. Space pauses or plays.</span>
```

```css {for=drawing}
canvas { max-width: 640px; touch-action: pan-y; cursor: ew-resize; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
```

```toml {.lock}
[pypi]
"svg.path" = {version = "7.1", sha256 = "2c4afb1457da48ff3b3ef802aacf50fd0f23f99e82b77c6f60abc0f1ddb9c312"}

[resolved.pypi]
"svg.path" = {version = "7.1", sha256 = "2c4afb1457da48ff3b3ef802aacf50fd0f23f99e82b77c6f60abc0f1ddb9c312", root = true, closure_sha256 = "7b6a6bfb5eb992e389329298c47e5530a7b087c70ad07ced9094678378379031"}
```
