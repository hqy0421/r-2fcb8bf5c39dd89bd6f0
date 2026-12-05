import { tideTurns } from './tide.js';

export function tideAt(catalog, minute) {
  if (minute < 0 || minute >= catalog.horizon) return null;
  let value = null;
  for (const sample of catalog.tides) {
    if (sample.at > minute) break;
    value = sample.cm;
  }
  return value;
}

function availability(catalog, item, minute, closures) {
  if (closures.some(closure => closure.segmentId === item.id &&
      closure.start <= minute && minute < closure.end)) return 'closure';
  const tide = tideAt(catalog, minute);
  if (tide === null) return 'unknown';
  return tide <= item.maxCm ? 'open' : 'high-tide';
}

export function windowBands(catalog, item, closures = []) {
  const bands = [];
  for (let minute = 0; minute < catalog.horizon; minute++) {
    const status = availability(catalog, item, minute, closures);
    const last = bands.at(-1);
    if (last?.status === status) {
      last.end++;
    } else {
      bands.push({ start: minute, end: minute + 1, status });
    }
  }
  return bands;
}

export function windowReport(catalog, closures = []) {
  const describe = item => ({ ...item, bands: windowBands(catalog, item, closures) });
  return {
    turns: tideTurns(catalog),
    segments: catalog.segments.map(describe),
    plots: catalog.plots.map(describe),
  };
}

export function covers(bands, start, end) {
  return start < end && bands.some(band =>
    band.status === 'open' && band.start <= start && end <= band.end);
}
