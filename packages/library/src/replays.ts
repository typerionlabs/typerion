/*
 * An article that reads a live feed shows different data on every run, so a run would never match its
 * record. Whatever compares a page with its record, or writes one, answers each feed with the answer
 * kept here, which the record was made from. A reader still gets the live feed. Each answer is a real
 * one, cut to the fields its article reads.
 */

// Relative, since Playwright loads this in Node, whose resolver refuses a `#/` import.
import usgsAllDay from './replays/usgs-all-day.json' with {type: 'json'};

/*
 * Constants.
 */

/** Each live feed a library article reads, with the answer its record was made from. */
const REPLAYS: readonly {readonly url: string; readonly answer: unknown}[] = [
  {url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson', answer: usgsAllDay}
];

/** A cell's request comes from the sandbox origin, which the feeds allow, as these answers must. */
const CORS_HEADERS = {'access-control-allow-origin': '*'};

/*
 * Helpers.
 */

/**
 * Answers every live feed a library article reads with the answer its record was made from, on a
 * browser page whose requests can be answered, such as Playwright's.
 * @sideEffect Routes `page`'s requests to those feeds.
 */
export async function replayLibraryFeeds(page: {
  route(
    url: string,
    handler: (route: {
      fulfill(answer: {readonly json: unknown; readonly headers: Record<string, string>}): Promise<void>;
    }) => Promise<void>
  ): Promise<unknown>;
}): Promise<void> {
  for (const {url, answer} of REPLAYS) {
    await page.route(url, route => route.fulfill({json: answer, headers: CORS_HEADERS}));
  }
}
