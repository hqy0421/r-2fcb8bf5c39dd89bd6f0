import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server/main.js';

async function until(predicate, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await predicate()) return;
    await delay(70);
  }
  throw new Error('Timed out: ' + description);
}

async function connect(child) {
  let info = '';
  let failure;
  child.stderr.on('data', chunk => { info += chunk; });
  child.once('error', error => { failure = error; });
  await until(() => {
    if (failure) throw failure;
    return info.includes('DevTools listening on ws://127.0.0.1:');
  }, 'local browser started');
  const port = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(info)[1];
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const socket = new WebSocket(tabs.find(item => item.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const result = JSON.parse(event.data);
    if (pending.has(result.id)) pending.get(result.id)(result);
  });
  async function send(method, params = {}) {
    const id = ++sequence;
    let timer;
    const reply = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Browser request timed out: ' + method)), 8_000);
      pending.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    }).finally(() => {
      clearTimeout(timer);
      pending.delete(id);
    });
    if (reply.error) throw new Error(reply.error.message);
    return reply.result;
  }
  return {
    close: () => socket.close(), send,
    async evaluate(action) {
      const outcome = await send('Runtime.evaluate', {
        expression: '(' + action.toString() + ')()', returnByValue: true, awaitPromise: true,
      });
      if (outcome.exceptionDetails) throw new Error(outcome.exceptionDetails.exception?.description ?? outcome.exceptionDetails.text);
      return outcome.result.value;
    },
  };
}

const directory = await mkdtemp(join(tmpdir(), 'marshgate-browser-'));
const server = createApp({ storePath: join(directory, 'state.json') });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = spawn(process.env.CHROMIUM_BIN ?? 'chromium', [
  '--headless', '--disable-gpu', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
  '--window-size=1360,1024', '--user-data-dir=' + join(directory, 'profile'), 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const finished = new Promise(resolve => browser.once('close', resolve));
let page;
try {
  page = await connect(browser);
  const evaluate = page.evaluate;
  await page.send('Page.navigate', { url: origin + '/training' });
  await until(() => evaluate(() => {
    const check = document.getElementById('check-draft');
    return check && !check.disabled && document.querySelector('#scene-meta [data-field="label"]');
  }), 'catalog editor ready');
  await evaluate(() => {
    const field = document.querySelector('#scene-meta [data-field="label"]');
    field.value = '潮窗演练二';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#check-draft').click();
  });
  await until(() => evaluate(() => !document.querySelector('#forecast-panel').hidden &&
    !document.querySelector('#persist-draft').disabled), 'catalog sample windows');
  await evaluate(() => document.querySelector('#persist-draft').click());
  await until(() => evaluate(() => document.querySelector('#studio-notice a')), 'saved catalog');
  await evaluate(() => document.querySelector('#comparison-controls button').click());
  await until(() => evaluate(() => document.querySelector('#comparison-result')?.textContent.includes('共同演练时间')),
    'saved catalog comparison');
  const href = await evaluate(() => document.querySelector('#scenarios article:last-child a').href);
  await page.send('Page.navigate', { url: href });
  await until(() => evaluate(() => document.querySelector('#workspace')?.getAttribute('aria-busy') === 'false'),
    'new catalog workbench');
  assert.equal(await evaluate(() => document.querySelector('#place-title').textContent), '潮窗演练二');
  await evaluate(() => { document.querySelector('#route-view').open = true; });
  await until(() => evaluate(() => document.querySelector('[data-path="reed-fork"]')), 'route map');
  await evaluate(() => {
    document.querySelector('[data-path="reed-fork"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    document.querySelector('#plan-form').requestSubmit();
  });
  assert.equal(await evaluate(() => document.querySelector('#window-object').value), 'segment:reed-fork');
  await until(() => evaluate(() => !document.querySelector('#adopt')?.disabled), 'working plan');
  await evaluate(() => document.querySelector('#adopt').click());
  await until(() => evaluate(() => !document.querySelector('#field-panel')?.hidden &&
    document.querySelector('#workspace').getAttribute('aria-busy') === 'false'), 'adopted plan');
  await evaluate(() => {
    document.querySelector('#completed input[value="R1"]').checked = true;
    document.querySelector('#field-form').requestSubmit();
  });
  await until(() => evaluate(() => document.querySelector('#field-result')?.textContent.includes('已完成 芦苇带 R1')),
    'confirmed field sample');
  await evaluate(() => { document.querySelector('#notebook').open = true; });
  await until(() => evaluate(() => document.querySelector('.observation-form input[name="tag"]')), 'sample observations');
  await evaluate(() => {
    const form = document.querySelector('.observation-form');
    form.elements.tag.value = 'A-1';
    form.elements.value.value = '0';
    form.elements.observer.value = '演练员';
    form.requestSubmit();
  });
  await until(() => evaluate(() => document.querySelector('#notebook-result')?.textContent.includes('A-1')),
    'persisted a zero measurement');
  const handoff = await evaluate(() => document.querySelector('#handoff-link').href);
  await page.send('Page.navigate', { url: handoff });
  await until(() => evaluate(() => document.querySelector('#handoff-print') && !document.querySelector('#handoff-print').disabled),
    'printable briefing');
  assert.match(await evaluate(() => document.querySelector('#handoff-plots').textContent), /芦苇带 R1.*1 条/);
  console.log('PASS: edited and compared catalog, selected map edge, adopted plan, saved an observation, printed briefing page loaded');
} finally {
  page?.close();
  browser.kill();
  await finished;
  await new Promise(resolve => server.close(resolve));
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
