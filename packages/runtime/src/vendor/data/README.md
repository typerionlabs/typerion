# Sandbox data

## `countries-110m.json`

The world's 177 countries as TopoJSON, at Natural Earth's 1:110 million scale, from
[world-atlas](https://github.com/topojson/world-atlas) 2.0.2 by Michael Bostock, with its `land` object
left out and Macedonia named North Macedonia, as Natural Earth names it now. Each country's
`properties.name` is Natural Earth's `NAME`.

world-atlas is under the ISC licence, Copyright 2013-2019 Michael Bostock: permission to use, copy,
modify and distribute it for any purpose, with or without fee, is granted, provided its copyright
notice and permission notice appear in all copies. [Natural Earth](https://www.naturalearthdata.com)'s
data is in the public domain.

The sandbox serves this built-in file at `/data/countries-110m.json`. TypeScript fetches it, Vega-Lite
and Altair load its `countries` feature, and Python and R can open its path. A notebook's locked file
at the same path takes precedence in cell code. Display frames can read only the built-in asset, not
notebook files. Plotly's own basemap at `cdn.plot.ly/un/world_110m.json` remains blocked.

## `cat.webp`

An original photograph by Gregory Linscheid, redistributed unchanged with the photographer's
permission. The files notebook uses it until a reader chooses a photo of their own.

The sandbox serves it at `/data/cat.webp`. The file is 83,108 bytes, with SHA-256
`276e35d28b7225524cbbfeee6d7fbe713e50dc4eb14c91fcd1aa8b85ef710e55`.

## `exoplanets.csv`

The 6,451 confirmed planets in the NASA Exoplanet Archive's Planetary Systems Composite Parameters
table ([doi:10.26133/NEA13](https://doi.org/10.26133/NEA13)), retrieved 26 October 2026. The original
example's CSV is redistributed unchanged. It omits `pl_eqt` and rounds numbers to five significant
figures. `st_lum` is log10 of the star's luminosity in solar units. An empty field has no value.

The archive's [published-use guidance](https://exoplanetarchive.ipac.caltech.edu/docs/acknowledge.html)
requests this acknowledgement and a citation of Christiansen et al. (2025), The Planetary Science
Journal 6, 186, [doi:10.3847/psj/ade3c2](https://doi.org/10.3847/psj/ade3c2):

> This research has made use of the NASA Exoplanet Archive, which is operated by the California
> Institute of Technology, under contract with the National Aeronautics and Space Administration under
> the Exoplanet Exploration Program.

The sandbox serves it at `/data/exoplanets.csv`. The file is 594,465 bytes, with SHA-256
`dd4cf9905c3615a25fb56564f2051310ef40584dc5bcf124619dff0c473e3279`.
