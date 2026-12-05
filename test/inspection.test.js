import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectOccupancy } from '../rules/occupancy.js';

test('a planned occupancy keeps its exact unavailable interval and time outside the day', () => {
  const bands = [
    { start: 0, end: 10, status: 'open' },
    { start: 10, end: 14, status: 'closure' },
    { start: 14, end: 20, status: 'open' },
  ];
  assert.equal(inspectOccupancy(bands, 8, 10).available, true);
  const report = inspectOccupancy(bands, 8, 22);
  assert.equal(report.available, false);
  assert.equal(report.openMinutes, 8);
  assert.deepEqual(report.evidence, [
    { start: 8, end: 10, status: 'open' },
    { start: 10, end: 14, status: 'closure' },
    { start: 14, end: 20, status: 'open' },
    { start: 20, end: 22, status: 'unknown' },
  ]);
});
