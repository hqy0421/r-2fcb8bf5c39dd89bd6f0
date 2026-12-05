import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../data/catalog.js';
import { plan, returnCheck } from '../journeys/planner.js';

test('waits on the permitted approach, samples for the full duration, and returns at the deadline', () => {
  const result = plan(catalog, { start: 45, deadline: 106, plots: ['R1', 'S2'] });
  assert.deepEqual(result.covered, ['R1']);
  assert.deepEqual(result.missed, ['S2']);
  assert.equal(result.arrival, 106);
  const [wait] = result.steps.filter(step => step.kind === 'wait');
  assert.ok(['gate', 'fork'].includes(wait.node));
  assert.equal(wait.end - wait.start, 1);
  assert.equal(result.steps[0].start, 45);
  assert.deepEqual(result.steps.slice(2), [
    { kind: 'walk', segmentId: 'fork-reed', from: 'fork', to: 'reed', start: 55, end: 66 },
    { kind: 'sample', plotId: 'R1', node: 'reed', start: 66, end: 84 },
    { kind: 'walk', segmentId: 'reed-fork', from: 'reed', to: 'fork', start: 84, end: 97 },
    { kind: 'walk', segmentId: 'fork-gate', from: 'fork', to: 'gate', start: 97, end: 106 },
  ]);
});

test('prioritizes more samples over an earlier empty return', () => {
  const result = plan(catalog, { start: 45, deadline: 180, plots: ['R1', 'S2', 'H3'] });
  assert.deepEqual([...result.covered].sort(), ['H3', 'R1', 'S2']);
  assert.equal(result.steps.at(-1).to, 'gate');
  assert.ok(result.arrival <= 180);
  assert.ok(result.steps.every((step, index, steps) => !index || steps[index - 1].end === step.start));
});

test('picks a different physical path with the shallow return closed', () => {
  const departure = { node: 'reed', minute: 105, deadline: 180 };
  assert.equal(returnCheck(catalog, { ...departure, closures: [] }).arrival, 127);
  const result = returnCheck(catalog, {
    ...departure, closures: [{ segmentId: 'reed-fork', start: 105, end: 180 }],
  });
  assert.equal(result.arrival, 140);
  assert.deepEqual(result.steps.map(step => step.segmentId), ['reed-rise', 'rise-fork', 'fork-gate']);
});

test('cannot wait out high tide at the low plot or claim a return after the deadline', () => {
  assert.deepEqual(returnCheck(catalog, {
    node: 'reed', minute: 175, deadline: 360, closures: [],
  }), { safe: false, arrival: null, steps: [] });
  assert.equal(returnCheck(catalog, {
    node: 'gate', minute: 108, deadline: 107, closures: [],
  }).safe, false);
});
