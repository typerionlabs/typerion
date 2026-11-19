---
typerion: 1
title: "Live earthquakes"
summary: "The past day's earthquakes, fetched from USGS, checked, tabulated and charted."
---

<!-- cell intro -->
An API call is plain TypeScript. This notebook fetches the past day's earthquakes from the
[US Geological Survey (USGS)](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php),
checks the response with valibot, and shares the same rows with a table and a chart.

USGS updates this public-domain feed every minute, and needs no key. The notebook fetches it once
each time it runs, so opening it again brings the latest events. Magnitudes and locations are
preliminary and may change.

```ts {#config read="code output"}
export const FEED_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';
export const REQUEST_TIMEOUT_MS = 10_000;
```

```ts {#earthquake-client read="code output"}
import axios from 'axios';
import * as v from 'valibot';
import {FEED_URL, REQUEST_TIMEOUT_MS} from 'cell:config';

const FeedSchema = v.object({
  type: v.literal('FeatureCollection'),
  metadata: v.object({generated: v.number()}),
  features: v.array(v.object({
    type: v.literal('Feature'),
    id: v.string(),
    properties: v.object({
      mag: v.nullable(v.number()),
      place: v.nullable(v.string()),
      time: v.number(),
      url: v.string()
    }),
    geometry: v.object({
      type: v.literal('Point'),
      coordinates: v.tuple([v.number(), v.number(), v.number()])
    })
  }))
});

export type EarthquakeFeed = v.InferOutput<typeof FeedSchema>;

/** @sideEffect Fetches the USGS earthquake feed and checks the fields the notebook reads. */
export async function fetchEarthquakes(): Promise<EarthquakeFeed> {
  const response = await axios
    .get<unknown>(FEED_URL, {timeout: REQUEST_TIMEOUT_MS})
    .catch((error: unknown) => {
      throw new Error(describeFailure(error), {cause: error});
    });
  const result = v.safeParse(FeedSchema, response.data);
  if (!result.success) {
    throw new Error('The USGS earthquake feed has an unexpected shape.');
  }
  return result.output;
}

/** Says why the request failed in a reader's terms: the feed answered with an error, or never answered. */
function describeFailure(error: unknown): string {
  if (axios.isAxiosError(error) && error.response !== undefined) {
    return `The USGS earthquake feed answered with an error (${error.response.status}). Run this cell again in a minute.`;
  }
  return "Couldn't reach the USGS earthquake feed. Check your connection, then run this cell again.";
}
```

```ts {#fetch-earthquakes read="code output"}
import {fetchEarthquakes} from 'cell:earthquake-client';

export const feed = await fetchEarthquakes();
export const generated = new Date(feed.metadata.generated);
```

```ts {#series read="code output"}
import {feed} from 'cell:fetch-earthquakes';

export const earthquakes = feed.features.map(({id, properties, geometry}) => ({
  id,
  time: new Date(properties.time).toISOString(),
  magnitude: properties.mag,
  place: properties.place,
  longitude: geometry.coordinates[0],
  latitude: geometry.coordinates[1],
  depthKm: geometry.coordinates[2],
  url: properties.url
}));
```

<!-- cell latest -->
## The past day

${cell.series.earthquakes.length} events in the feed generated at ${cell.fetchEarthquakes.generated.toISOString()}.
Blank magnitudes and places are missing values from USGS, not zeroes or invented locations.

```ts {#earthquake-table read="code output"}
import {table} from 'typerion:view';
import {earthquakes} from 'cell:series';

table(earthquakes);
```

```ts {#earthquake-chart read="code output"}
import {chart} from 'typerion:view';
import {earthquakes} from 'cell:series';

chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'Earthquake magnitudes over the past day, from the US Geological Survey',
  data: {values: earthquakes.filter(earthquake => earthquake.magnitude !== null)},
  mark: {type: 'point', tooltip: true},
  encoding: {
    x: {field: 'time', type: 'temporal', title: 'Time (UTC)', scale: {type: 'utc'}},
    y: {field: 'magnitude', type: 'quantitative', title: 'Magnitude', scale: {zero: false}},
    tooltip: [
      {field: 'place', type: 'nominal', title: 'Place'},
      {field: 'time', type: 'nominal', title: 'Time (UTC)'},
      {field: 'magnitude', type: 'quantitative', title: 'Magnitude'},
      {field: 'depthKm', type: 'quantitative', title: 'Depth (km)'}
    ]
  }
});
```

<!-- cell credit -->
## Source

Data: [US Geological Survey, Earthquake Hazards Program](https://earthquake.usgs.gov/),
[all earthquakes in the past day](https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson).
USGS-authored data is [in the public domain](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits).
This notebook converts event times from milliseconds to UTC timestamps and extracts the fields above.
The table keeps every event. The chart leaves out events whose magnitude is missing.

```toml {.lock}
[npm]
axios = "1.21.1"
valibot = "1.5.0"
```
