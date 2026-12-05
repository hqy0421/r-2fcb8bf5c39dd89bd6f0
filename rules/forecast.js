import { tideAt, windowReport } from './windows.js';

export function tideBands(catalog) {
  const result = [];
  for (let minute = 0; minute < catalog.horizon; minute++) {
    const value = tideAt(catalog, minute);
    const last = result.at(-1);
    if (last?.cm === value) {
      last.end = minute + 1;
    } else {
      result.push({ start: minute, end: minute + 1, cm: value });
    }
  }
  return result;
}

export function opportunity(bands, duration) {
  const playable = [];
  const blocks = { unknown: 0, 'high-tide': 0, closure: 0 };
  let longestOpen = 0;
  let tooShort = 0;
  for (const entry of bands) {
    const span = entry.end - entry.start;
    if (entry.status === 'open') {
      longestOpen = Math.max(longestOpen, span);
      if (duration > span) tooShort += span;
      else playable.push({ first: entry.start, last: entry.end - duration, end: entry.end });
    } else {
      blocks[entry.status] += span;
    }
  }
  return {
    playable, blocks, longestOpen, tooShort,
    departures: playable.reduce((total, row) => total + row.last - row.first + 1, 0),
  };
}

export function forecast(catalog, closures = []) {
  const report = windowReport(catalog, closures);
  const describe = item => ({
    id: item.id, label: item.label, minutes: item.minutes, maxCm: item.maxCm,
    ...opportunity(item.bands, item.minutes),
  });
  const tide = tideBands(catalog);
  const valid = tide.filter(row => row.cm !== null).map(row => row.cm);
  return {
    start: catalog.clockStart, duration: catalog.horizon, tide,
    missing: tide.filter(row => row.cm === null).reduce((total, row) => total + row.end - row.start, 0),
    low: valid.length ? Math.min(...valid) : null,
    high: valid.length ? Math.max(...valid) : null,
    segments: report.segments.map(describe),
    plots: report.plots.map(describe),
  };
}
