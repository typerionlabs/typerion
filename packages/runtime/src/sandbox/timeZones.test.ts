import {afterEach, describe, expect, test} from 'vite-plus/test';

import {formatWallClock, toInstant} from '#/lib/calendar.ts';
import {disposers, readCellResult, readExport, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
import type {RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Types.
 */

/** A zone's clock reading, which TypeScript turns into the moment every language must agree on. */
type Reading = {readonly zone: string; readonly clock: string};

/*
 * Constants.
 */

const NATIVE_TEST_TIMEOUT_MS = 180_000;

/**
 * Odd offsets, a half-hour summer time, the far side of the date line, a skipped hour in two zones and
 * a repeated hour, which TypeScript reads as its earlier moment.
 */
const READINGS: readonly Reading[] = [
  {zone: 'Pacific/Kiritimati', clock: '2026-10-29T09:00'},
  {zone: 'Asia/Kathmandu', clock: '2026-10-29T09:00'},
  {zone: 'Asia/Kolkata', clock: '2026-10-29T09:00'},
  {zone: 'Pacific/Chatham', clock: '2026-10-29T09:00'},
  {zone: 'Australia/Lord_Howe', clock: '2026-10-29T09:00'},
  {zone: 'America/St_Johns', clock: '2026-10-29T09:00'},
  {zone: 'America/St_Johns', clock: '2026-03-08T02:30'},
  {zone: 'Australia/Lord_Howe', clock: '2026-10-04T02:15'},
  {zone: 'America/New_York', clock: '2026-11-01T01:30'},
  {zone: 'Asia/Kolkata', clock: '1950-06-01T12:00'}
];

const ZONES_PYTHON = `[${READINGS.map(reading => `'${reading.zone}'`).join(', ')}]`;

const ZONES_R = `c(${READINGS.map(reading => `"${reading.zone}"`).join(', ')})`;

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

describe('a time of day across TypeScript, Python and R', () => {
  test(
    'is the same moment, and reads the same on its zone clock, in every language',
    async () => {
      const moments = READINGS.map(reading => toInstant(reading.clock, reading.zone));
      const epochs = moments.map(moment => moment.getTime());
      const clocks = READINGS.map((reading, index) =>
        formatWallClock(moments[index] ?? new Date(Number.NaN), reading.zone)
      );
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'moments',
          javascript: `export const moments = [${epochs.map(epoch => `new Date(${epoch})`).join(', ')}];`
        },
        {
          name: 'in-python',
          language: 'python',
          source: `import zoneinfo
from cell.moments import moments
zones = ${ZONES_PYTHON}
epochs = ${JSON.stringify(epochs)}
clocks = ${JSON.stringify(clocks)}
mismatches = [
    f'{zone}: {round(moment.timestamp() * 1000)} {moment.astimezone(zoneinfo.ZoneInfo(zone)):%Y-%m-%dT%H:%M}'
    for moment, zone, epoch, clock in zip(moments, zones, epochs, clocks)
    if round(moment.timestamp() * 1000) != epoch
    or f'{moment.astimezone(zoneinfo.ZoneInfo(zone)):%Y-%m-%dT%H:%M}' != clock
]
count = len(moments)
mismatch_count = len(mismatches)
__all__ = ['mismatches', 'mismatch_count', 'count']`
        },
        {
          name: 'in-r',
          language: 'r',
          source: `moments <- cell.moments::moments
zones <- ${ZONES_R}
epochs <- c(${epochs.join(', ')})
clocks <- c(${clocks.map(clock => `"${clock}"`).join(', ')})
#' @export
mismatches <- unlist(lapply(seq_along(zones), function(i) {
  epoch <- round(as.numeric(moments[[i]]) * 1000)
  clock <- format(moments[[i]], "%Y-%m-%dT%H:%M", tz = zones[[i]])
  if (epoch == epochs[[i]] && clock == clocks[[i]]) NULL else paste(zones[[i]], format(epoch, scientific = FALSE), clock)
}))
#' @export
mismatch_count <- length(mismatches)
#' @export
count <- length(moments)`
        }
      ]);

      for (const cellName of ['in-python', 'in-r']) {
        const finished = readFinished(runtime, cellName);
        const mismatches = readExport(finished, cellName, 'mismatches');
        expect(readExport(finished, cellName, 'count'), cellName).toBe(String(READINGS.length));
        expect(readExport(finished, cellName, 'mismatch_count'), `${cellName}: ${mismatches}`).toBe('0');
      }
    },
    NATIVE_TEST_TIMEOUT_MS
  );

  test(
    "carries a zone from Python to R and from R to Python as the same moment, and the control's zone is real",
    async () => {
      const kathmandu = toInstant('2026-10-29T09:00', 'Asia/Kathmandu');
      const kolkata = toInstant('2026-10-29T09:00', 'Asia/Kolkata');
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'from-python',
          language: 'python',
          source: `from typerion.input import datetime as when
launch = when(value='2026-10-29T09:00', tz='Asia/Kathmandu')
zone_kind = type(launch.tzinfo).__name__
moment = launch
__all__ = ['moment', 'zone_kind']`
        },
        {
          name: 'python-relay',
          javascript: `import {moment} from 'cell:from-python';\nexport const relayed = moment;`
        },
        {
          name: 'from-r',
          language: 'r',
          source: `#' @export
moment <- as.POSIXct("2026-10-29 09:00", tz = "Asia/Kolkata")
#' @export
python_epoch <- round(as.numeric(cell.python_relay::relayed) * 1000)`
        },
        {
          name: 'r-relay',
          javascript: `import {moment} from 'cell:from-r';\nexport const relayed = moment;`
        },
        {
          name: 'back-in-python',
          language: 'python',
          source: `from cell.r_relay import relayed
r_epoch = round(relayed.timestamp() * 1000)
__all__ = ['r_epoch']`
        }
      ]);

      expect(readExport(readFinished(runtime, 'from-python'), 'from-python', 'zone_kind')).toBe('"ZoneInfo"');
      expect(readJson(runtime, 'from-r', 'python_epoch')).toBe(String(kathmandu.getTime()));
      expect(readJson(runtime, 'back-in-python', 'r_epoch')).toBe(String(kolkata.getTime()));
    },
    NATIVE_TEST_TIMEOUT_MS
  );

  test(
    'loads the zone database only for a cell that reads zones',
    async () => {
      const runtime = startRuntime();
      const probe = `import importlib.metadata
try:
    importlib.metadata.version('tzdata')
    has_zones = True
except importlib.metadata.PackageNotFoundError:
    has_zones = False
__all__ = ['has_zones']`;
      await runAndWait(runtime, [{name: 'plain', language: 'python', source: `import datetime\n${probe}`}]);
      expect(readExport(readFinished(runtime, 'plain'), 'plain', 'has_zones')).toBe('false');

      await runAndWait(runtime, [{name: 'zoned', language: 'python', source: `import zoneinfo\n${probe}`}]);
      expect(readExport(readFinished(runtime, 'zoned'), 'zoned', 'has_zones')).toBe('true');
    },
    NATIVE_TEST_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

function readFinished(
  runtime: Runtime,
  cellName: string
): Extract<RuntimeMessage, {readonly type: 'cell-finished'}> {
  const result = runtime.messages.findLast(message => readCellResult(message)?.name === cellName);
  if (result?.type !== 'cell-finished') {
    throw new Error(`The cell did not finish: ${JSON.stringify(result)}`);
  }
  return result;
}

/** An export's preview with its spacing taken out, so Python's and R's lists read as JSON does. */
function readJson(runtime: Runtime, cellName: string, exportName: string): string | undefined {
  return readExport(readFinished(runtime, cellName), cellName, exportName)?.replaceAll(' ', '');
}
