---
typerion: 1
title: "A ray tracer in Lua"
summary: "How rays, a few dot products and one bounce make a picture, traced in Lua and painted in TypeScript."
preview: "picture"
---

<!-- cell intro -->
A ray tracer works backward from the eye. For each pixel it sends a ray into the scene, finds the
nearest thing the ray hits, and works out how much light leaves that point toward the eye
[@whitted1980]. Here Lua does all of it from scratch, and TypeScript paints the pixels.

```ts {#paint read=""}
type Frame = {readonly width: number; readonly height: number; readonly pixels: Readonly<Uint8Array>};

/** Paints a traced frame over the whole canvas, each traced pixel a sharp square. */
export function paint(context: CanvasRenderingContext2D, frame: Frame, width: number, height: number): void {
  const image = new OffscreenCanvas(frame.width, frame.height);
  const pixels = new ImageData(new Uint8ClampedArray(frame.pixels), frame.width, frame.height);
  image.getContext('2d')?.putImageData(pixels, 0, 0);
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0, width, height);
}
```

<!-- cell rays -->
## Rays from a camera

The camera sits on a circle around the scene and looks at its middle. Each of the 240 × 150 pixels
gets a ray from the eye through its own spot on a screen one unit ahead. `render` hands every ray to
a `shade` function, which returns a color. This first one paints the ray's direction.

```lua {#camera read="code"}
local value = require("typerion.value")

local WIDTH, HEIGHT = 240, 150
local ANGLE = 30
local ZOOM = 0.6

---@return {width: integer, height: integer, pixels: TyperionValueBytes}
local function render(shade, angle, light)
  local a = math.rad(angle)
  local ex, ey, ez = 5 * math.sin(a), 1.4, 5 * math.cos(a)
  local n = math.sqrt(ex * ex + ey * ey + ez * ez)
  local fx, fy, fz = -ex / n, -ey / n, -ez / n
  n = math.sqrt(fx * fx + fz * fz)
  local rx, rz = -fz / n, fx / n
  local ux, uy, uz = -rz * fy, rz * fx - rx * fz, rx * fy
  local rows, row = {}, {}
  for y = 1, HEIGHT do
    local v = (1 - 2 * (y - 0.5) / HEIGHT) * ZOOM
    for x = 1, WIDTH do
      local h = (2 * (x - 0.5) / WIDTH - 1) * ZOOM * WIDTH / HEIGHT
      local dx, dy, dz = fx + h * rx + v * ux, fy + v * uy, fz + h * rz + v * uz
      n = math.sqrt(dx * dx + dy * dy + dz * dz)
      local r, g, b = shade(ex, ey, ez, dx / n, dy / n, dz / n, light)
      row[4 * x - 3] = math.floor(math.min(r, 1) * 255)
      row[4 * x - 2] = math.floor(math.min(g, 1) * 255)
      row[4 * x - 1] = math.floor(math.min(b, 1) * 255)
      row[4 * x] = 255
    end
    rows[y] = string.char(table.unpack(row))
  end
  return {width = WIDTH, height = HEIGHT, pixels = value.bytes(table.concat(rows))}
end

local function direction(ox, oy, oz, dx, dy, dz)
  return 0.5 + 0.5 * dx, 0.5 + 0.5 * dy, 0.5 + 0.5 * dz
end

return {render = render, ANGLE = ANGLE, frame = render(direction, ANGLE)}
```

```ts {#camera-view read="output"}
import {frame} from 'cell:camera';
import {paint} from 'cell:paint';
import {canvas} from 'typerion:view';

canvas(({context, width, height}) => paint(context, frame, width, height));
```

```html {for=camera-view}
<canvas data-view width="240" height="150"></canvas>
```

<!-- cell spheres -->
## Spheres and a floor

A point on a ray is the eye plus *t* times the direction. It lies on a sphere when its distance from
the center equals the radius, which is a quadratic in *t*. The smaller root is the near side
[@shirley2025]. The floor is a flat plane, so finding where a ray meets it takes one division. `hit`
keeps the nearest, and `look` returns the point, the surface's normal there and its color.

```lua {#hits read="code"}
local camera = require("cell.camera")

local FLOOR = -1
local NEAR = 1e-4
local SPHERES = {
  {x = 0, y = 0, z = 0, r = 1, red = 0.85, green = 0.25, blue = 0.2, shine = 0.35},
  {x = -2.1, y = -0.4, z = 0.9, r = 0.6, red = 0.2, green = 0.55, blue = 0.9, shine = 0.2},
  {x = 1.9, y = -0.25, z = -0.8, r = 0.75, red = 0.95, green = 0.85, blue = 0.3, shine = 0.5},
}

local function hit(ox, oy, oz, dx, dy, dz)
  local nearest, found = math.huge, 0
  for i, s in ipairs(SPHERES) do
    local cx, cy, cz = ox - s.x, oy - s.y, oz - s.z
    local b = cx * dx + cy * dy + cz * dz
    local h = b * b - (cx * cx + cy * cy + cz * cz) + s.r * s.r
    if h > 0 then
      local t = -b - math.sqrt(h)
      if t > NEAR and t < nearest then
        nearest, found = t, i
      end
    end
  end
  if dy < 0 then
    local t = (FLOOR - oy) / dy
    if t > NEAR and t < nearest then
      nearest, found = t, -1
    end
  end
  return nearest, found
end

local function look(ox, oy, oz, dx, dy, dz)
  local t, found = hit(ox, oy, oz, dx, dy, dz)
  if found == 0 then
    return nil
  end
  local px, py, pz = ox + t * dx, oy + t * dy, oz + t * dz
  if found < 0 then
    local c = (math.floor(px) + math.floor(pz)) % 2 == 0 and 0.9 or 0.3
    c = 0.6 + (c - 0.6) * math.min(1, 10 / t)
    return px, py, pz, 0, 1, 0, c, c, c, 0.15
  end
  local s = assert(SPHERES[found])
  return px, py, pz, (px - s.x) / s.r, (py - s.y) / s.r, (pz - s.z) / s.r, s.red, s.green, s.blue, s.shine
end

local function sky(dy)
  local k = 0.5 * (dy + 1)
  return 1 - 0.5 * k, 1 - 0.3 * k, 1
end

local function flat(ox, oy, oz, dx, dy, dz)
  local px, _, _, _, _, _, r, g, b = look(ox, oy, oz, dx, dy, dz)
  if not px then
    return sky(dy)
  end
  return r, g, b
end

return {SPHERES = SPHERES, hit = hit, look = look, sky = sky, frame = camera.render(flat, camera.ANGLE)}
```

```ts {#hits-view read="output"}
import {frame} from 'cell:hits';
import {paint} from 'cell:paint';
import {canvas} from 'typerion:view';

canvas(({context, width, height}) => paint(context, frame, width, height));
```

```html {for=hits-view}
<canvas data-view width="240" height="150"></canvas>
```

<!-- cell facing-the-light -->
## Facing the light

A surface square to the light catches all of it. Tilt it away and it catches less, by the cosine of
the angle between its normal and the direction to the light [@lambert1760]. With both as unit vectors,
that cosine is a dot product. A little ambient light keeps the far sides from going black.

```lua {#lambert read="code"}
local camera = require("cell.camera")
local hits = require("cell.hits")

local LIGHT = {x = -3, y = 5, z = 4}
local AMBIENT = 0.1

local function toward(light, px, py, pz)
  local lx, ly, lz = light.x - px, light.y - py, light.z - pz
  local far = math.sqrt(lx * lx + ly * ly + lz * lz)
  return lx / far, ly / far, lz / far, far
end

local function diffuse(nx, ny, nz, lx, ly, lz)
  return math.max(0, nx * lx + ny * ly + nz * lz)
end

local function shade(ox, oy, oz, dx, dy, dz, light)
  local px, py, pz, nx, ny, nz, r, g, b = hits.look(ox, oy, oz, dx, dy, dz)
  if not px then
    return hits.sky(dy)
  end
  local lx, ly, lz = toward(light, px, py, pz)
  local k = AMBIENT + (1 - AMBIENT) * diffuse(nx, ny, nz, lx, ly, lz)
  return r * k, g * k, b * k
end

return {
  LIGHT = LIGHT,
  AMBIENT = AMBIENT,
  toward = toward,
  diffuse = diffuse,
  frame = camera.render(shade, camera.ANGLE, LIGHT)
}
```

```ts {#lambert-view read="output"}
import {frame} from 'cell:lambert';
import {paint} from 'cell:paint';
import {canvas} from 'typerion:view';

canvas(({context, width, height}) => paint(context, frame, width, height));
```

```html {for=lambert-view}
<canvas data-view width="240" height="150"></canvas>
```

<!-- cell highlights -->
## Highlights

A shiny surface shows the light itself as a bright spot. The halfway vector lies midway between the
directions to the light and to the eye. The closer the normal is to it, the brighter the spot, and a
power of 40 keeps the spot small [@phong1975; @blinn1977].

```lua {#specular read="code"}
local camera = require("cell.camera")
local hits = require("cell.hits")
local lambert = require("cell.lambert")

local SHINE = 40

local function highlight(nx, ny, nz, lx, ly, lz, dx, dy, dz)
  local hx, hy, hz = lx - dx, ly - dy, lz - dz
  local n = math.sqrt(hx * hx + hy * hy + hz * hz)
  return math.max(0, (nx * hx + ny * hy + nz * hz) / n) ^ SHINE
end

local function shade(ox, oy, oz, dx, dy, dz, light)
  local px, py, pz, nx, ny, nz, r, g, b = hits.look(ox, oy, oz, dx, dy, dz)
  if not px then
    return hits.sky(dy)
  end
  local lx, ly, lz = lambert.toward(light, px, py, pz)
  local d = lambert.diffuse(nx, ny, nz, lx, ly, lz)
  local s = d > 0 and highlight(nx, ny, nz, lx, ly, lz, dx, dy, dz) or 0
  local k = lambert.AMBIENT + (1 - lambert.AMBIENT) * d
  return r * k + s, g * k + s, b * k + s
end

return {highlight = highlight, frame = camera.render(shade, camera.ANGLE, lambert.LIGHT)}
```

```ts {#specular-view read="output"}
import {frame} from 'cell:specular';
import {paint} from 'cell:paint';
import {canvas} from 'typerion:view';

canvas(({context, width, height}) => paint(context, frame, width, height));
```

```html {for=specular-view}
<canvas data-view width="240" height="150"></canvas>
```

<!-- cell shadows -->
## Shadows

A point is in shadow when something sits between it and the light. One more ray, sent toward the
light, finds out. If it hits anything nearer than the light, only the ambient light is left.

```lua {#shadow read="code"}
local camera = require("cell.camera")
local hits = require("cell.hits")
local lambert = require("cell.lambert")
local specular = require("cell.specular")

local function blocked(px, py, pz, lx, ly, lz, far)
  return hits.hit(px, py, pz, lx, ly, lz) < far
end

local function lighting(px, py, pz, nx, ny, nz, dx, dy, dz, light)
  local lx, ly, lz, far = lambert.toward(light, px, py, pz)
  if blocked(px, py, pz, lx, ly, lz, far) then
    return lambert.AMBIENT, 0
  end
  local d = lambert.diffuse(nx, ny, nz, lx, ly, lz)
  local s = d > 0 and specular.highlight(nx, ny, nz, lx, ly, lz, dx, dy, dz) or 0
  return lambert.AMBIENT + (1 - lambert.AMBIENT) * d, s
end

local function shade(ox, oy, oz, dx, dy, dz, light)
  local px, py, pz, nx, ny, nz, r, g, b = hits.look(ox, oy, oz, dx, dy, dz)
  if not px then
    return hits.sky(dy)
  end
  local k, s = lighting(px, py, pz, nx, ny, nz, dx, dy, dz, light)
  return r * k + s, g * k + s, b * k + s
end

return {lighting = lighting, frame = camera.render(shade, camera.ANGLE, lambert.LIGHT)}
```

```ts {#shadow-view read="output"}
import {frame} from 'cell:shadow';
import {paint} from 'cell:paint';
import {canvas} from 'typerion:view';

canvas(({context, width, height}) => paint(context, frame, width, height));
```

```html {for=shadow-view}
<canvas data-view width="240" height="150"></canvas>
```

<!-- cell mirrors -->
## One bounce

A mirror sends the ray on, reflected about the normal. `trace` follows the reflected ray once and
mixes in what it finds, more for a shinier surface [@whitted1980].

```lua {#reflection read="code"}
local camera = require("cell.camera")
local hits = require("cell.hits")
local lambert = require("cell.lambert")
local shadow = require("cell.shadow")

local function trace(ox, oy, oz, dx, dy, dz, light, bounces)
  local px, py, pz, nx, ny, nz, r, g, b, shine = hits.look(ox, oy, oz, dx, dy, dz)
  if not px then
    return hits.sky(dy)
  end
  local k, s = shadow.lighting(px, py, pz, nx, ny, nz, dx, dy, dz, light)
  r, g, b = r * k + s, g * k + s, b * k + s
  if bounces > 0 then
    local twice = 2 * (dx * nx + dy * ny + dz * nz)
    local mr, mg, mb = trace(px, py, pz, dx - twice * nx, dy - twice * ny, dz - twice * nz, light, bounces - 1)
    r, g, b = r + shine * (mr - r), g + shine * (mg - g), b + shine * (mb - b)
  end
  return r, g, b
end

local function shade(ox, oy, oz, dx, dy, dz, light)
  return trace(ox, oy, oz, dx, dy, dz, light, 1)
end

return {shade = shade, frame = camera.render(shade, camera.ANGLE, lambert.LIGHT)}
```

```ts {#reflection-view read="output"}
import {frame} from 'cell:reflection';
import {paint} from 'cell:paint';
import {canvas} from 'typerion:view';

canvas(({context, width, height}) => paint(context, frame, width, height));
```

```html {for=reflection-view}
<canvas data-view width="240" height="150"></canvas>
```

<!-- cell plain-numbers -->
## Plain numbers

Every vector here is three plain numbers: `hit` takes six and `look` returns ten. A table per vector
reads more like the math, but Lua makes every table on the heap, and its collector has to free each
one. Here is the sphere test written that way.

```lua {#tables read="code"}
local camera = require("cell.camera")
local hits = require("cell.hits")

local made = 0

local function vector(x, y, z)
  made = made + 1
  return {x = x, y = y, z = z}
end

local function sub(a, b)
  return vector(a.x - b.x, a.y - b.y, a.z - b.z)
end

local function dot(a, b)
  return a.x * b.x + a.y * b.y + a.z * b.z
end

local function nearest(ox, oy, oz, dx, dy, dz)
  local eye, ray, best = vector(ox, oy, oz), vector(dx, dy, dz), math.huge
  for _, s in ipairs(hits.SPHERES) do
    local c = sub(eye, vector(s.x, s.y, s.z))
    local b = dot(c, ray)
    local h = b * b - dot(c, c) + s.r * s.r
    if h > 0 then
      best = math.min(best, -b - math.sqrt(h))
    end
  end
  return best, best, best
end

camera.render(nearest, camera.ANGLE)
return {made = made}
```

<!-- cell plain-numbers-count -->
This builds ${cell.tables.made} tables for one flat picture. The whole tracer written with tables
built 895,341 for a frame and took about three times as long on one recent Mac: 200 ms against
64 ms in Chromium, 294 ms against 98 ms in Firefox and 180 ms against 63 ms in WebKit.

<!-- cell painting -->
## Painting the bytes

`render` packs each row into a string, four bytes a pixel in the order a canvas keeps them, and
returns the frame with `value.bytes`. TypeScript receives a `Uint8Array` and puts it on a canvas
as it is. The canvas draws at the screen's own density and scales each traced pixel up to a sharp
square, so a sharper screen costs no more tracing. Move either slider and Lua traces again.

```lua {#scene read="code output"}
local ui = require("typerion.input")
local camera = require("cell.camera")
local reflection = require("cell.reflection")

local angle = ui.slider({min = -180, max = 180, value = -20, step = 1, unit = "deg", label = "Camera angle"})
local turn = ui.slider({min = -180, max = 180, value = -37, step = 1, unit = "deg", label = "Light angle"})
local a = turn * math.pi / 180
local light = {x = 5 * math.sin(a), y = 5, z = 5 * math.cos(a)}

return {frame = camera.render(reflection.shade, angle, light)}
```

```ts {#picture read="code output"}
import {frame} from 'cell:scene';
import {canvas} from 'typerion:view';

const {width, height, pixels} = frame;
const image = new OffscreenCanvas(width, height);
image.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);

canvas(({context, width: shown, height: tall}) => {
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0, shown, tall);
});
```

```html {for=picture}
<canvas data-view width="240" height="150"></canvas>
```

```bibtex {.references}
@article{whitted1980,
  author = {Whitted, Turner},
  title = {An Improved Illumination Model for Shaded Display},
  journal = {Communications of the ACM},
  year = {1980},
  volume = {23},
  number = {6},
  pages = {343--349},
  doi = {10.1145/358876.358882}
}

@book{shirley2025,
  author = {Shirley, Peter and Black, Trevor David and Hollasch, Steve},
  title = {Ray Tracing in One Weekend},
  edition = {4.0.2},
  year = {2025},
  url = {https://raytracing.github.io/books/RayTracingInOneWeekend.html}
}

@book{lambert1760,
  author = {Lambert, Johann Heinrich},
  title = {Photometria, sive de mensura et gradibus luminis, colorum et umbrae},
  publisher = {Eberhard Klett},
  address = {Augsburg},
  year = {1760}
}

@article{phong1975,
  author = {Phong, Bui Tuong},
  title = {Illumination for Computer Generated Pictures},
  journal = {Communications of the ACM},
  year = {1975},
  volume = {18},
  number = {6},
  pages = {311--317},
  doi = {10.1145/360825.360839}
}

@inproceedings{blinn1977,
  author = {Blinn, James F.},
  title = {Models of Light Reflection for Computer Synthesized Pictures},
  booktitle = {Proceedings of the 4th Annual Conference on Computer Graphics and Interactive Techniques},
  year = {1977},
  pages = {192--198},
  doi = {10.1145/563858.563893}
}
```
