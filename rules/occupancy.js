export function inspectOccupancy(bands, start, end) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) {
    throw new RangeError('Expected a positive interval in whole minutes.');
  }
  const evidence = [];
  let cursor = start;
  for (const band of bands) {
    const from = Math.max(cursor, band.start);
    const until = Math.min(end, band.end);
    if (from >= until) continue;
    if (cursor < from) evidence.push({ start: cursor, end: from, status: 'unknown' });
    evidence.push({ start: from, end: until, status: band.status });
    cursor = until;
    if (cursor === end) break;
  }
  if (cursor < end) evidence.push({ start: cursor, end, status: 'unknown' });
  const openMinutes = evidence.reduce((sum, part) =>
    sum + (part.status === 'open' ? part.end - part.start : 0), 0);
  return { start, end, openMinutes, evidence, available: openMinutes === end - start };
}
