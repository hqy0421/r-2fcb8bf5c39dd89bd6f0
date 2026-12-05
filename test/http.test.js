import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../server/main.js';
import { catalog } from '../data/catalog.js';

async function start(storePath) {
  const server = createApp({ storePath });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {
    async get(path) { return fetch(origin + path); },
    async post(path, input) {
      return fetch(origin + path, { method: 'POST', body: JSON.stringify(input) });
    },
    async close() { await new Promise((resolve, reject) =>
      server.close(error => error ? reject(error) : resolve())); },
  };
}

test('serves the browser entry and keeps one adopted plan and its closure across restarts', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'marshgate-'));
  const store = join(temp, 'sessions.json');
  let app;
  try {
    app = await start(store);
    const response = await app.get('/');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /现场回程校对/);
    assert.equal((await app.get('/app.js')).status, 200);
    assert.equal((await app.get('/style.css')).status, 200);

    const request = { start: 45, deadline: 180, plots: ['R1', 'S2', 'H3'] };
    const preview = await (await app.post('/api/plan', request)).json();
    const adoption = await app.post('/api/sessions', request);
    assert.equal(adoption.status, 201);
    const session = await adoption.json();
    assert.deepEqual(session.plan, preview);

    const path = '/api/sessions/' + session.id;
    const initialBriefing = await (await app.get(path + '/briefing')).json();
    assert.equal(initialBriefing.asOf, null);
    assert.equal(initialBriefing.checkedReturn, null);
    assert.equal(initialBriefing.published.blocked, 0);
    assert.deepEqual(initialBriefing.originalUnderNotices, initialBriefing.published);
    const check = await app.post(path, {
      node: 'reed', minute: 105, completed: ['R1'], closure: { segmentId: 'reed-fork', end: 180 },
    });
    assert.equal(check.status, 200);
    const checked = await check.json();
    assert.deepEqual(checked.plan, session.plan);
    assert.equal(checked.latest.safe, true);
    assert.equal(checked.latest.arrival, 140);
    assert.deepEqual(checked.latest.outstanding, ['S2', 'H3']);
    const fieldBriefing = await (await app.get(path + '/briefing')).json();
    assert.equal(fieldBriefing.asOf, 105);
    assert.deepEqual(fieldBriefing.published, initialBriefing.published);
    assert.equal(fieldBriefing.checkedReturn.blocked, 0);
    assert.equal(fieldBriefing.checkedReturn.observedMinutes, 35);

    const baseBands = await (await app.get('/api/windows')).json();
    assert.equal(baseBands.segments.some(segment =>
      segment.bands.some(band => band.status === 'closure')), false);
    const updated = await (await app.get('/api/windows?session=' + session.id)).json();
    assert.deepEqual(updated.segments.find(segment => segment.id === 'reed-fork').bands
      .find(band => band.status === 'closure'), { start: 105, end: 180, status: 'closure' });
    const invalid = await app.post(path, { node: 'gate', minute: 104, completed: [] });
    assert.equal(invalid.status, 400);
    await invalid.json();
    await app.close();
    app = null;

    app = await start(store);
    assert.deepEqual(await (await app.get(path)).json(), checked);
    assert.deepEqual(await (await app.get(path + '/briefing')).json(), fieldBriefing);
    assert.equal((await app.get('/api/sessions/nonexistent/briefing')).status, 404);
    const impossible = await app.post(path, { node: 'reed', minute: 175, completed: ['R1'] });
    assert.equal(impossible.status, 200);
    assert.equal((await impossible.json()).latest.safe, false);
  } finally {
    if (app) await app.close();
    await rm(temp, { recursive: true, force: true });
  }
});

test('a saved training catalog drives real sessions and compares by clock time', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'marshgate-catalog-'));
  const store = join(temp, 'sessions.json');
  let app;
  try {
    app = await start(store);
    const input = structuredClone(catalog);
    input.label = '浅湾演练副本';
    input.clockStart = '06:40';
    input.tides[0].cm = null;
    const preview = await app.post('/api/scenarios/inspect', input);
    assert.equal(preview.status, 200);
    assert.equal((await preview.json()).forecast.missing, 35);
    const invalid = await app.post('/api/scenarios', { ...input, base: 'not-present' });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).field, 'base');
    assert.equal((await (await app.get('/api/scenarios')).json()).length, 1);
    const saved = await app.post('/api/scenarios', input);
    assert.equal(saved.status, 201);
    const { id } = await saved.json();
    const scenarios = '/api/scenarios/' + id;
    const active = await (await app.get(scenarios)).json();
    assert.equal(active.label, input.label);
    const diff = await (await app.get('/api/scenarios/compare?before=white-reed&after=' + id)).json();
    assert.deepEqual(diff.span, { from: 400, until: 720 });
    assert.equal(diff.before.missing, 5);
    assert.equal(diff.after.missing, 35);
    assert.ok(diff.segments.some(item => item.lost));
    const booked = await app.post('/api/sessions?scenario=' + id, { start: 45, deadline: 180, plots: ['R1'] });
    const session = await booked.json();
    assert.equal(session.scenarioId, id);
    await app.close();
    app = await start(store);
    const attached = await (await app.get('/api/catalog?scenario=white-reed&session=' + session.id)).json();
    assert.equal(attached.clockStart, '06:40');
    assert.equal(attached.id, id);
    assert.equal((await (await app.get('/api/catalog')).json()).clockStart, '06:00');
  } finally {
    if (app) await app.close();
    await rm(temp, { recursive: true, force: true });
  }
});

test('completed samples accept zero or missing readings and retain revisions and print output', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'marshgate-observations-'));
  const store = join(temp, 'sessions.json');
  let app;
  try {
    app = await start(store);
    const booking = await app.post('/api/sessions', { start: 45, deadline: 180, plots: ['R1'] });
    const session = await booking.json();
    const base = '/api/sessions/' + session.id;
    const url = base + '/observations';
    const record = { version: 0, plot: 'R1', kind: 'shoots', tag: '@quadrant-A',
      value: 0, observer: '白班', quality: 'direct', note: '' };
    assert.equal((await app.post(url, record)).status, 400);
    assert.equal((await app.post(base, { node: 'reed', minute: 105, completed: ['R1'] })).status, 200);
    let recorded = await app.post(url, record);
    assert.equal(recorded.status, 201);
    recorded = await recorded.json();
    assert.equal(recorded.readings[0].value, 0);
    assert.equal((await app.post(url, record)).status, 409);
    assert.equal((await app.post(url, { ...record, version: 1 })).status, 409);
    const after = await (await app.post(url, { ...record, id: recorded.readings[0].id, version: 1,
      quality: 'unusable', value: null, note: '泥浆遮住观察面' })).json();
    assert.equal(after.readings[0].value, null);
    assert.deepEqual(after.history.map(item => item.value), [0, null]);
    const latest = await (await app.get(url + '/csv')).text();
    const all = await (await app.get(url + '/csv?history=1')).text();
    assert.match(latest, /无法读数/);
    assert.match(all, /实测/);
    assert.match(all, /'@quadrant-A/);
    assert.doesNotMatch(latest, /实测/);
    assert.equal((await app.get('/briefing/print?session=' + session.id)).status, 200);
    await app.close();
    app = await start(store);
    assert.deepEqual(await (await app.get(url)).json(), after);
  } finally {
    if (app) await app.close();
    await rm(temp, { recursive: true, force: true });
  }
});
