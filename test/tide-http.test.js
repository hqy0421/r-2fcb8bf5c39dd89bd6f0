import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../server/main.js';
import { catalog } from '../data/catalog.js';
import { plan } from '../journeys/planner.js';

async function start(storePath) {
  const server = createApp({ storePath });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {
    origin,
    async get(path) { return fetch(origin + path); },
    async post(path, input) {
      return fetch(origin + path, { method: 'POST', body: JSON.stringify(input ?? {}) });
    },
    async close() {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
  };
}

async function fixture() {
  const temp = await mkdtemp(join(tmpdir(), 'marshgate-tide-'));
  const app = await start(join(temp, 'sessions.json'));
  return {
    app,
    async cleanup() {
      await app.close();
      await rm(temp, { recursive: true, force: true });
    },
  };
}

test('GET /api/windows 返回转向表与路段上的顺/逆潮配置', async () => {
  const setup = await fixture();
  try {
    const { app } = setup;
    const response = await app.get('/api/windows');
    assert.equal(response.status, 200);
    const report = await response.json();
    assert.deepEqual(report.turns.map(turn => turn.at), [95, 225, 310]);
    assert.match(report.turns[0].label, /^07:35 涨潮转向（落潮转涨潮）$/);
    const reedFork = report.segments.find(segment => segment.id === 'reed-fork');
    assert.deepEqual(reedFork.tide, { rising: 'against', withMinutes: 13, againstMinutes: 18 });
    const forkReed = report.segments.find(segment => segment.id === 'fork-reed');
    assert.deepEqual(forkReed.tide, { rising: 'with', withMinutes: 10, againstMinutes: 11 });

    const asset = await app.get('/tide-panel.js');
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('content-type'), /text\/javascript/);
    const source = await asset.text();
    assert.match(source, /mountTidePanel/);
    assert.match(source, /挡住原行程的转向/);
  } finally {
    await setup.cleanup();
  }
});

test('POST /api/tide-check 的 journey 模式指出 07:35 转向挡住 canonical 行程', async () => {
  const setup = await fixture();
  try {
    const { app } = setup;
    const canonical = plan(catalog, { start: 45, deadline: 106, plots: ['R1', 'S2'] });

    const response = await app.post('/api/tide-check', { steps: canonical.steps, deadline: 106 });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.kind, 'journey');
    assert.equal(data.feasible, false);
    assert.equal(data.arrival, 107);
    assert.equal(data.blockingTurn.stepIndex, 4);
    assert.equal(data.blockingTurn.segmentId, 'reed-fork');
    assert.equal(data.blockingTurn.turn.at, 95);
    assert.equal(data.blockingTurn.turn.clock, '07:35');
    assert.match(data.headline, /07:35 涨潮转向（落潮转涨潮）/);
    assert.match(data.headline, /挡住了原行程/);
    assert.doesNotMatch(data.headline, /07:35 07:35/);

    const boundary = await app.post('/api/tide-check', { steps: canonical.steps, deadline: 107 });
    assert.equal(boundary.status, 200);
    const boundaryData = await boundary.json();
    assert.equal(boundaryData.feasible, true);
    assert.equal(boundaryData.arrival, 107);
  } finally {
    await setup.cleanup();
  }
});

test('POST /api/tide-check 的 segment 模式核对单段并保留反向路段对照', async () => {
  const setup = await fixture();
  try {
    const { app } = setup;
    const response = await app.post('/api/tide-check', {
      segmentId: 'reed-fork', start: 84, deadline: 106,
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.kind, 'segment');
    assert.equal(data.feasible, true);
    assert.equal(data.arrival, 98);
    assert.equal(data.blockingTurn, null);
    assert.equal(data.counterparts[0].segmentId, 'fork-reed');
    assert.equal(data.counterparts[0].modeAtStart, 'against');

    // 封闭同一水道的反向边不影响本方向核对，且对照中如实显示反向边封闭。
    const kept = await app.post('/api/tide-check', {
      segmentId: 'reed-fork', start: 84, deadline: 106,
      closures: [{ segmentId: 'fork-reed', start: 0, end: 360 }],
    });
    assert.equal(kept.status, 200);
    const keptData = await kept.json();
    assert.equal(keptData.feasible, true);
    assert.equal(keptData.arrival, 98);
    assert.equal(keptData.counterparts[0].statusAtStart, 'closure');
    assert.equal(keptData.counterparts[0].closedAtStart, true);

    // 本方向自身超时则归因到途中转向。
    const late = await app.post('/api/tide-check', {
      segmentId: 'reed-fork', start: 84, deadline: 97,
    });
    const lateData = await late.json();
    assert.equal(late.status, 200);
    assert.equal(lateData.feasible, false);
    assert.equal(lateData.blockingTurn.at, 95);
  } finally {
    await setup.cleanup();
  }
});

test('POST /api/tide-check 校验输入并返回中文 400', async () => {
  const setup = await fixture();
  try {
    const { app } = setup;
    const unknownSegment = await app.post('/api/tide-check', {
      segmentId: 'ghost', start: 0, deadline: 10,
    });
    assert.equal(unknownSegment.status, 400);
    assert.match((await unknownSegment.json()).error, /有向路段/);

    const badTime = await app.post('/api/tide-check', {
      segmentId: 'reed-fork', start: 400, deadline: 10,
    });
    assert.equal(badTime.status, 400);
    assert.match((await badTime.json()).error, /出发时间/);

    const badStep = await app.post('/api/tide-check', {
      steps: [{ kind: 'walk', segmentId: 'ghost', start: 0, end: 5 }], deadline: 360,
    });
    assert.equal(badStep.status, 400);
    assert.match((await badStep.json()).error, /未知路段/);

    const badClosure = await app.post('/api/tide-check', {
      segmentId: 'reed-fork', start: 84, deadline: 106,
      closures: [{ segmentId: 'ghost', start: 0, end: 10 }],
    });
    assert.equal(badClosure.status, 400);
    assert.match((await badClosure.json()).error, /不存在的有向路段/);

    const notJson = await fetch(app.origin + '/api/tide-check', {
      method: 'POST', body: 'not-json', headers: { 'content-type': 'application/json' },
    });
    assert.equal(notJson.status, 400);
    assert.match((await notJson.json()).error, /JSON/);
  } finally {
    await setup.cleanup();
  }
});
