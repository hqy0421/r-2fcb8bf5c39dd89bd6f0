import { showBriefing } from './briefing.js';
import { clockMinutes, clockText, node as element, param, request as api, table } from './forms.js';
import { FieldNotebook } from './notebook.js';
import { RouteMap } from './route-map.js';
import { mountTidePanel } from './tide-panel.js';

const byId = id => document.getElementById(id);
const statusLabels = {
  open: '可用', 'high-tide': '水位过高', closure: '现场封闭', unknown: '缺测',
};

const state = { catalog: null, windows: null, session: null, preview: null, planResult: null };
let busy = false;
const notebook = new FieldNotebook(byId('notebook-result'));
const network = new RouteMap(byId('route-map'), selection => {
  byId('window-object').value = selection;
  drawWindows();
});

function clock(minute) {
  return clockText(state.catalog.clockStart, minute);
}

function readTime(id) {
  return clockMinutes(byId(id).value) - clockMinutes(state.catalog.clockStart);
}

function label(group, id) {
  return state.catalog[group].find(item => item.id === id)?.label ?? id;
}

function phrase(ids) {
  return ids.map(id => label('plots', id)).join('、') || '无';
}

function timeRange(start, end) {
  return clock(start) + '–' + clock(end);
}

function stepName(step) {
  if (step.kind === 'sample') return '采样 · ' + label('plots', step.plotId);
  if (step.kind === 'wait') return '等待 · ' + label('nodes', step.node);
  return label('segments', step.segmentId) + ' · ' +
    label('nodes', step.from) + ' → ' + label('nodes', step.to);
}

function drawPlan(plan, adopted = false) {
  const summary = element('p', (adopted ? '已采用｜' : '') +
    '回闸 ' + clock(plan.arrival) + ' · 覆盖 ' + plan.covered.length + '/' + plan.plots.length);
  const coverage = element('p', '完成 ' + phrase(plan.covered) + '｜未覆盖 ' + phrase(plan.missed));
  byId('plan-result').replaceChildren(summary, coverage);
  if (plan.steps.length) byId('plan-result').append(table(['时段', '行程'], plan.steps.map(step =>
    [timeRange(step.start, step.end), stepName(step)])));
}

function drawWindows() {
  const report = state.windows;
  const select = byId('window-object');
  if (byId('route-view').open) network.set(report, select.value);
  const item = select.value.startsWith('plot:')
    ? report.plots.find(plot => 'plot:' + plot.id === select.value)
    : report.segments.find(segment => 'segment:' + segment.id === select.value);
  if (!item) {
    byId('bands').replaceChildren(element('p', '这份图册没有路段或样地。'));
    return;
  }
  const track = element('div', undefined, 'track');
  track.setAttribute('aria-hidden', 'true');
  for (const band of item.bands) {
    const bar = element('span', undefined, band.status);
    bar.style.flexGrow = band.end - band.start;
    track.append(bar);
  }
  const rule = element('p', '水位上限 ' + item.maxCm + ' cm · 单次占用 ' + item.minutes + ' 分钟');
  const rows = item.bands.map(band => [
    timeRange(band.start, band.end), statusLabels[band.status],
    band.status === 'open'
      ? (band.end - band.start < item.minutes ? '不足一次占用' :
        '最迟 ' + clock(band.end - item.minutes) + ' 开始')
      : '—',
  ]);
  byId('bands').replaceChildren(rule, track, table(['时段', '判定', '占用提示'], rows));
  const tideHost = element('div');
  tideHost.id = 'tide-panel';
  byId('bands').append(tideHost);
  mountTidePanel(tideHost, {
    catalog: state.catalog,
    report: state.windows,
    item,
    plan: state.planResult,
    closures: state.session?.closures ?? [],
    defaults: { start: readTime('start'), deadline: readTime('deadline') },
    check: payload => api(param('/api/tide-check', { scenario: state.catalog.id }), payload),
  });
}

function fillSelect(id, options) {
  byId(id).replaceChildren(...options.map(([value, name]) => new Option(name, value)));
}

function fillChecks(id, plots, checked) {
  const group = byId(id);
  group.querySelectorAll('label').forEach(node => node.remove());
  for (const plot of plots) {
    const entry = element('label');
    const box = element('input');
    box.type = 'checkbox';
    box.value = plot;
    box.checked = checked.includes(plot);
    entry.append(box, ' ' + label('plots', plot));
    group.append(entry);
  }
}

function selected(id) {
  return Array.from(byId(id).querySelectorAll('input:checked'), box => box.value);
}

function controls() {
  byId('workspace').setAttribute('aria-busy', String(busy));
  byId('plan-inputs').disabled = busy || !state.catalog || Boolean(state.session);
  byId('adopt').disabled = busy || !state.preview || Boolean(state.session);
  byId('field-inputs').disabled = busy;
  byId('window-object').disabled = busy || !state.windows || !byId('window-object').options.length;
}

async function run(work) {
  if (busy) return;
  busy = true;
  controls();
  byId('notice').textContent = '';
  try {
    await work();
  } catch (error) {
    byId('notice').textContent = error.message || '请求失败。';
  } finally {
    busy = false;
    controls();
  }
}

function configure() {
  const { plots, nodes, segments, tides, label, horizon, id } = state.catalog;
  byId('place-title').textContent = label;
  byId('new-exercise').href = param('/', { scenario: id });
  for (const [key, minimum, maximum] of [
    ['start', 0, horizon - 1], ['deadline', 1, horizon],
    ['minute', 0, horizon], ['closure-end', 1, horizon],
  ]) {
    byId(key).min = clock(minimum);
    byId(key).max = clock(maximum);
  }
  byId('start').value = clock(id === 'white-reed' ? 45 : 0);
  byId('deadline').value = clock(id === 'white-reed' ? 180 : horizon);
  network.load(state.catalog, id === 'white-reed' ? 45 : 0);
  const edges = segments.map(segment => [segment.id, segment.label]);
  fillSelect('window-object', [
    ...edges.map(([id, name]) => ['segment:' + id, name]),
    ...plots.map(plot => ['plot:' + plot.id, plot.label]),
  ]);
  if (id === 'white-reed') byId('window-object').value = 'segment:fork-reed';
  fillSelect('node', nodes.map(node => [node.id, node.label]));
  fillSelect('closure', [['', '本次无新增封闭'], ...edges]);
  const ids = plots.map(plot => plot.id);
  fillChecks('plots', ids, ids);
  byId('tides').append(table(['生效时刻', '水位'], tides.map(sample =>
    [clock(sample.at), sample.cm === null ? '缺测' : sample.cm + ' cm'])));
}

function showSession(session) {
  state.session = session;
  state.planResult = session.plan;
  const { plan, latest, closures } = session;
  byId('field-panel').hidden = false;
  byId('handoff-link').href = param('/briefing/print', { session: session.id });
  byId('session-caption').textContent = '回闸期限 ' + clock(plan.deadline);
  byId('start').value = clock(plan.start);
  byId('deadline').value = clock(plan.deadline);
  fillChecks('plots', state.catalog.plots.map(plot => plot.id), plan.plots);
  drawPlan(plan, true);
  byId('node').value = latest?.node ?? state.catalog.base;
  byId('minute').min = clock(latest?.minute ?? plan.start);
  byId('minute').value = byId('minute').min;
  fillChecks('completed', plan.plots, latest?.completed ?? []);
  byId('closure').value = '';
  byId('closure-end').value = '';
  byId('closure-end').disabled = true;

  const result = byId('field-result');
  if (latest) {
    const headline = latest.safe ? '可回闸 · ' + clock(latest.arrival) : '期限内无可行回闸行程';
    result.replaceChildren(
      element('p', headline, latest.safe ? undefined : 'warning'),
      element('p', clock(latest.minute) + ' · ' + label('nodes', latest.node) +
        '｜已完成 ' + phrase(latest.completed) + '｜待完成 ' + phrase(latest.outstanding)),
    );
    if (latest.steps.length) result.append(table(['时段', '校对回程'],
      latest.steps.map(step => [timeRange(step.start, step.end), stepName(step)])));
  }
  if (closures.length) byId('closure-log').replaceChildren(
    element('h3', '本次出勤封闭登记'),
    table(['占用区间', '路段'], closures.map(closure =>
      [timeRange(closure.start, closure.end), label('segments', closure.segmentId)])),
  );
}

async function refreshWindows() {
  const id = state.session?.id;
  state.windows = await api(param('/api/windows', { session: id, scenario: state.catalog.id }));
  drawWindows();
  if (id && byId('briefing').open) await refreshBriefing();
  if (id && byId('notebook').open) await notebook.load(id);
}

async function refreshBriefing() {
  const id = state.session?.id;
  if (!id) return;
  const report = await api('/api/sessions/' + encodeURIComponent(id) + '/briefing');
  showBriefing(byId('briefing-result'), report, clock, statusLabels);
}

byId('briefing').addEventListener('toggle', () => {
  if (byId('briefing').open) run(refreshBriefing);
});
byId('notebook').addEventListener('toggle', () => {
  if (byId('notebook').open && state.session) notebook.load(state.session.id);
});
byId('window-object').addEventListener('change', drawWindows);
byId('route-view').addEventListener('toggle', () => {
  if (byId('route-view').open && state.windows) drawWindows();
});
byId('plan-form').addEventListener('input', () => {
  if (!state.preview || state.session) return;
  state.preview = null;
  state.planResult = null;
  byId('plan-result').replaceChildren();
  controls();
  if (state.windows) drawWindows();
});
byId('plan-form').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    const input = { start: readTime('start'), deadline: readTime('deadline'), plots: selected('plots') };
    const result = await api(param('/api/plan', { scenario: state.catalog.id }), input);
    state.preview = input;
    state.planResult = result;
    drawPlan(result);
    drawWindows();
  });
});
byId('adopt').addEventListener('click', () => run(async () => {
  const session = await api(param('/api/sessions', { scenario: state.catalog.id }), state.preview);
  const url = new URL(location.href);
  url.searchParams.set('session', session.id);
  history.replaceState(null, '', url);
  showSession(session);
  byId('field-title').scrollIntoView({ block: 'start' });
  await refreshWindows();
}));
byId('closure').addEventListener('change', () => {
  byId('closure-end').disabled = !byId('closure').value;
  byId('closure-end').required = Boolean(byId('closure').value);
});
byId('field-form').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    const segmentId = byId('closure').value;
    const session = await api('/api/sessions/' + state.session.id, {
      node: byId('node').value, minute: readTime('minute'), completed: selected('completed'),
      closure: segmentId ? { segmentId, end: readTime('closure-end') } : null,
    });
    showSession(session);
    await refreshWindows();
  });
});

await run(async () => {
  const params = new URL(location.href).searchParams;
  const id = params.get('session');
  const chosen = params.get('scenario');
  let session = null;
  let unavailable = '';
  if (id) {
    try {
      session = await api('/api/sessions/' + encodeURIComponent(id));
    } catch (error) {
      if (error.status !== 404) throw error;
      unavailable = error.message;
    }
  }
  state.catalog = await api(param('/api/catalog', { session: session?.id, scenario: chosen }));
  configure();
  if (session) {
    showSession(session);
  }
  await refreshWindows();
  if (unavailable) byId('notice').textContent = unavailable + ' 可以从此图册另起演练。';
});
