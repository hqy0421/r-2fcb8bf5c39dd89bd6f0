import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../data/catalog.js';
import { covers, tideAt, windowBands } from '../rules/windows.js';

const ford = catalog.segments.find(segment => segment.id === 'fork-reed');

test('a reading takes effect at its boundary, including missing readings', () => {
  assert.equal(tideAt(catalog, 54), 85);
  assert.equal(tideAt(catalog, 55), 55);
  assert.equal(tideAt(catalog, 145), 80);
  assert.equal(tideAt(catalog, 355), null);
  assert.equal(tideAt(catalog, 360), null);
});

test('window endpoints govern full occupancy, including equal limit and exact fit', () => {
  const bands = windowBands(catalog, ford);
  assert.deepEqual(bands.filter(band => band.status === 'open'), [
    { start: 55, end: 175, status: 'open' },
    { start: 265, end: 345, status: 'open' },
  ]);
  assert.equal(covers(bands, 164, 175), true);
  assert.equal(covers(bands, 165, 176), false);
  assert.equal(covers(bands, 355, 356), false);
});

test('overlapping closures merge for one direction and leave the reverse alone', () => {
  const closures = [
    { segmentId: ford.id, start: 70, end: 80 },
    { segmentId: ford.id, start: 75, end: 90 },
  ];
  const reverse = catalog.segments.find(segment => segment.id === 'reed-fork');
  const bands = windowBands(catalog, ford, closures);
  assert.deepEqual(bands.find(band => band.status === 'closure'), {
    start: 70, end: 90, status: 'closure',
  });
  assert.equal(covers(bands, 90, 101), true);
  assert.equal(covers(bands, 65, 76), false);
  assert.equal(covers(windowBands(catalog, reverse, closures), 71, 84), true);
});
