import { CatalogEditor } from './editor.js';
import { clockText, node, param, request } from './forms.js';
import { renderForecast } from './forecast.js';
import { Comparison } from './comparison.js';

const byId = id => document.getElementById(id);

let editVersion = 0;
let checkedVersion = -1;
let busy = false;
let changed = false;

const editor = new CatalogEditor(byId('scene-meta'), byId('edit-groups'), () => {
  editVersion++;
  changed = true;
  setControls();
});
const comparison = new Comparison(byId('comparison-controls'), byId('comparison-result'), byId('comparison-note'));

function setControls() {
  byId('check-draft').disabled = busy || !editor.target;
  byId('download-draft').disabled = busy || !editor.target;
  byId('persist-draft').disabled = busy || checkedVersion !== editVersion;
  byId('open-catalog').disabled = busy;
  byId('refresh-library').disabled = busy;
  for (const action of byId('scenarios').querySelectorAll('button')) action.disabled = busy;
}

async function perform(action) {
  if (busy) return;
  busy = true;
  setControls();
  byId('studio-notice').textContent = '';
  try {
    await action();
  } catch (error) {
    byId('studio-notice').textContent = (error.field ? error.field + '：' : '') + error.message;
    editor.focus(error.field);
  } finally {
    busy = false;
    setControls();
  }
}

function canReplace() {
  return !changed || confirm('替换当前正在编辑的副本？可先下载当前 JSON。');
}

function forecastPanel(item, label) {
  const { site } = item;
  byId('forecast-caption').textContent = label + ' · ' + site.label + ' · ' + site.start + '–' +
    clockText(site.start, site.duration);
  renderForecast(byId('forecast-view'), item);
  byId('forecast-panel').hidden = false;
}

function card(summary) {
  const item = node('article', undefined, 'scenario-card');
  const info = node('div');
  info.append(node('h3', summary.label), node('p', summary.start + ' 起 · ' + summary.duration +
    ' 分钟 · ' + summary.nodes + ' 个地点 · ' + summary.plots + ' 个样地'));
  const actions = node('div', undefined, 'buttons');
  const preview = node('button', '查看时段', 'secondary');
  preview.type = 'button';
  preview.addEventListener('click', () => perform(async () => {
    const data = await request('/api/scenarios/' + summary.id + '/forecast');
    forecastPanel(data, '已保存图册');
    byId('forecast-heading').scrollIntoView({ block: 'start' });
  }));
  const copy = node('button', '复制编辑', 'secondary');
  copy.type = 'button';
  copy.addEventListener('click', () => perform(async () => {
    if (!canReplace()) return;
    const source = await request('/api/scenarios/' + summary.id);
    editor.load(source, source.label + ' 副本');
    changed = false;
    byId('edit-title').scrollIntoView({ block: 'start' });
  }));
  const start = node('a', '进入工作台');
  start.href = param('/', { scenario: summary.id });
  actions.append(preview, copy, start);
  item.append(info, actions);
  return item;
}

async function refresh() {
  const rows = await request('/api/scenarios');
  byId('scenarios').replaceChildren(...rows.map(card));
  comparison.options(rows);
}

function download() {
  const blob = new Blob([JSON.stringify(editor.target, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = node('a');
  link.href = url;
  link.download = 'marshgate-scenario.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 800);
}

byId('draft-form').addEventListener('submit', event => {
  event.preventDefault();
  perform(async () => {
    const submitted = editVersion;
    const report = await request('/api/scenarios/inspect', editor.target);
    if (submitted !== editVersion) throw new Error('图册有新改动，请重新检查。');
    checkedVersion = submitted;
    forecastPanel(report, '当前副本预览');
    byId('studio-notice').textContent = '图册已经检查，可用时段列在下方。';
  });
});
byId('persist-draft').addEventListener('click', () => perform(async () => {
  if (checkedVersion !== editVersion) throw new Error('图册改动后还需要检查。');
  const submitted = editVersion;
  const saved = await request('/api/scenarios', editor.target);
  changed = editVersion !== submitted;
  checkedVersion = -1;
  await refresh();
  const link = node('a', '用这份图册编排');
  link.href = saved.workbench;
  byId('studio-notice').replaceChildren('已保存“' + saved.label + '”。', link);
}));
byId('open-catalog').addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  perform(async () => {
    if (!canReplace()) return;
    if (file.size > 110_000) throw new Error('JSON 文件过大。');
    const raw = JSON.parse(await file.text());
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('请选择一份图册对象。');
    editor.load(raw);
    byId('studio-notice').textContent = '已打开 ' + file.name + '，请检查可用时段。';
  });
});
byId('download-draft').addEventListener('click', download);
byId('refresh-library').addEventListener('click', () => perform(refresh));
await perform(async () => {
  await refresh();
  const baseline = await request('/api/catalog');
  editor.load(baseline, baseline.label + ' 副本');
  changed = false;
});
