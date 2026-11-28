---
typerion: 1
title: "Live earthquakes"
summary: "Compare the magnitudes, times and locations of earthquakes reported by USGS over the past day."
---

<!-- cell intro -->
Earthquakes reported over the past day vary in magnitude, depth and location. The
[US Geological Survey (USGS)](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php)
feed brings these events together. Use the table to inspect individual reports and the chart to
compare magnitudes over time.

USGS updates this public-domain feed every minute. The TypeScript code fetches it without an API
key, then uses valibot to check that the expected fields are present and have the expected types.
It passes the same rows to the table and chart.

The notebook fetches the feed once per run rather than polling for updates. Check the generation
time below before treating the display as current. Magnitudes and locations are preliminary:
USGS may revise them as more data arrives.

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

The feed generated at ${cell.fetchEarthquakes.generated.toISOString()} contains ${cell.series.earthquakes.length} events.
In the table below, blank magnitudes and places mean USGS supplied no value. A blank magnitude
is not a zero. Read the event details in the table, then compare magnitudes over time in the chart.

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
The notebook converts event times from milliseconds to UTC timestamps and extracts the fields
shown in the table. Each point in the chart represents an event with a reported magnitude.
Events without a magnitude remain in the table but are omitted from the chart.

```toml {.lock}
[npm]
axios = "1.21.1"
valibot = "1.5.0"
```
