import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../data/catalog.js';
import { windowReport } from '../rules/windows.js';
import { plan } from '../journeys/planner.js';
import { checkTideJourney, checkTideSegment } from '../journeys/tide-check.js';
import { mountTidePanel, renderJourney, renderSegment, renderTideBriefing } from '../web/tide-panel.js';

// 无浏览器环境下的最小 DOM 桩：只实现 web/forms.js 与 tide-panel.js 用到的接口，
// 用于在 `npm test` 中实际执行浏览器渲染模块（真正的 CDP 检查见 checks/browser.mjs）。
class TextNode {
  constructor(text) { this._text = text; }
  get textContent() { return this._text; }
}
class FakeElement {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this._text = '';
    this.dataset = {};
    this.style = {};
    this.attrs = {};
    this.listeners = {};
    this.isConnected = true;
    this.value = '';
    this.type = '';
    this.id = '';
    this.required = false;
    this.scope = null;
    this.className = '';
    this.classList = {
      add: (...names) => {
        this.className = [...new Set((this.className ? this.className.split(/\s+/) : []).concat(names))].join(' ');
      },
      remove: () => {},
    };
  }
  set textContent(value) { this._text = String(value ?? ''); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  append(...kids) {
    for (const kid of kids) this.children.push(typeof kid === 'string' ? new TextNode(kid) : kid);
  }
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  setAttribute(name, value) { this.attrs[name] = value; if (name === 'id') this.id = value; }
  addEventListener(event, fn) { (this.listeners[event] ??= []).push(fn); }
  createTHead() { const head = new FakeElement('thead'); this.children.push(head); return head; }
  createTBody() { const body = new FakeElement('tbody'); this.children.push(body); return body; }
  insertRow() { const row = new FakeElement('tr'); this.children.push(row); return row; }
  insertCell() { const cell = new FakeElement('td'); this.children.push(cell); return cell; }
  focus() {}
}

function installDom() {
  globalThis.document = { createElement: tag => new FakeElement(tag) };
}
const tick = ms => new Promise(resolve => setTimeout(resolve, ms));
function walk(element, predicate, found = []) {
  if (predicate(element)) found.push(element);
  for (const child of element.children) if (child instanceof FakeElement) walk(child, predicate, found);
  return found;
}
const clock = minute => {
  const [hour, minuteOfDay] = catalog.clockStart.split(':').map(Number);
  const total = hour * 60 + minuteOfDay + minute;
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
};

const canonical = plan(catalog, { start: 45, deadline: 106, plots: ['R1', 'S2'] });
const blocked = checkTideJourney(catalog, { steps: canonical.steps, deadline: 106 });
const onBoundary = checkTideJourney(catalog, { steps: canonical.steps, deadline: 107 });
const segment = checkTideSegment(catalog, { segmentId: 'reed-fork', start: 84, deadline: 106 });

test('潮向渲染模块输出点名转向的中文结论且不含 NaN', () => {
  installDom();
  const blockedText = renderJourney(blocked, clock).textContent;
  assert.match(blockedText, /07:35 涨潮转向（落潮转涨潮）/);
  assert.match(blockedText, /挡住了原行程/);
  assert.match(blockedText, /07:24–07:38/);
  assert.doesNotMatch(blockedText, /NaN/);
  assert.match(renderJourney(onBoundary, clock).textContent, /核对通过/);

  const segmentText = renderSegment(segment, clock).textContent;
  assert.match(segmentText, /07:24 出发/);
  assert.match(segmentText, /85%/);
  assert.match(segmentText, /同一水道的另一有向路段/);
  assert.match(segmentText, /禁走某一逆向时，对应的正向路段仍保留/);
  assert.doesNotMatch(segmentText, /NaN/);

  const briefing = renderTideBriefing(blocked, clock).textContent;
  assert.match(briefing, /潮向转向核对（按当前通告重算原行程）/);
  assert.match(briefing, /挡住原行程的转向/);
});

test('mountTidePanel 自动重算行程、渲染转向表，并支持单段核对提交', async () => {
  installDom();
  const report = windowReport(catalog);
  const host = new FakeElement('div');
  mountTidePanel(host, {
    catalog, report,
    item: report.segments.find(item => item.id === 'reed-fork'),
    plan: canonical, closures: [],
    defaults: { start: 45, deadline: 106 },
    check: payload => Array.isArray(payload.steps)
      ? checkTideJourney(catalog, payload) : checkTideSegment(catalog, payload),
  });
  await tick(20);

  const text = host.textContent;
  assert.match(text, /潮水流向与转向/);
  assert.match(text, /07:35 涨潮转向（落潮转涨潮）/);
  assert.match(text, /顺潮全程 13 分钟、逆潮全程 18 分钟/);
  assert.match(text, /挡住原行程的转向：07:35 涨潮转向（落潮转涨潮）/);

  const verdict = walk(host, element => (element.className || '').includes('tide-verdict'))[0];
  assert.equal(verdict.dataset.feasible, 'false');
  assert.equal(verdict.dataset.blockingTurnAt, '95');

  const form = walk(host, element => element.tag === 'form')[0];
  assert.ok(form.listeners.submit.length);
  await form.listeners.submit[0]({ preventDefault() {} });
  await tick(20);
  const result = walk(host, element => element.id === 'tide-result')[0];
  assert.match(result.textContent, /水道进度/);
  assert.match(result.textContent, /85%/);
  assert.match(result.textContent, /17%/);
  assert.doesNotMatch(result.textContent, /NaN/);
});

test('选中样地时不渲染单段表单；核对失败时显示中文警告', async () => {
  installDom();
  const report = windowReport(catalog);

  const plotHost = new FakeElement('div');
  mountTidePanel(plotHost, {
    catalog, report,
    item: report.plots.find(plot => plot.id === 'R1'),
    plan: null, closures: [], defaults: { start: 45, deadline: 180 },
    check: async () => { throw new Error('不应在样地选中时调用核对'); },
  });
  await tick(10);
  assert.match(plotHost.textContent, /当前选中的是样地而非有向路段/);
  assert.equal(walk(plotHost, element => element.tag === 'form').length, 0);

  const errorHost = new FakeElement('div');
  mountTidePanel(errorHost, {
    catalog, report,
    item: report.segments.find(item => item.id === 'reed-fork'),
    plan: canonical, closures: [], defaults: { start: 45, deadline: 106 },
    check: async () => { throw new Error('网络断开'); },
  });
  await tick(20);
  assert.match(errorHost.textContent, /潮向核对失败：网络断开/);
});
