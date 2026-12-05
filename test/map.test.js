import assert from 'node:assert/strict';
import test from 'node:test';
import { catalog } from '../data/catalog.js';
import { mapLayout, occupancyStatus } from '../web/map-layout.js';

test('opposite directed edges stay distinct and use full-duration departure checks', () => {
  const map = mapLayout(catalog);
  assert.equal(map.point.size, catalog.nodes.length);
  assert.equal(map.edges.length, catalog.segments.length);
  const first = map.edges.find(item => item.id === 'fork-reed');
  const second = map.edges.find(item => item.id === 'reed-fork');
  assert.notDeepEqual([first.controlX, first.controlY], [second.controlX, second.controlY]);
  const window = [{ start: 4, end: 11, status: 'open' }, { start: 11, end: 13, status: 'closure' }];
  assert.deepEqual(occupancyStatus(window, 8, 3), { kind: 'open', available: 3 });
  assert.deepEqual(occupancyStatus(window, 9, 3), { kind: 'too-short', available: 2 });
  assert.deepEqual(occupancyStatus(window, 11, 3), { kind: 'closure', available: 0 });
});
