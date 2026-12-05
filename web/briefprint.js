import { showBriefing } from './briefing.js';
import { clockText, node, param, request, table } from './forms.js';

const text = {
  open: '可用', 'high-tide': '水位过高', closure: '现场封闭', unknown: '缺测',
  'waiting-forbidden': '不可等候',
};

const byId = id => document.getElementById(id);

function describePlots(session, library, summary) {
  const drafts = session.plan.plots.map(id => library.plots.find(item => item.id === id));
  if (!drafts.length) return node('p', '本次出勤未安排采样。');
  return table(['点位', '计划覆盖', '现场确认', '登记观察'], drafts.map(item => {
    const entry = summary.status.find(row => row.plot === item.id);
    const count = entry ? entry.available + entry.unavailable : 0;
    return [item.label, session.plan.covered.includes(item.id) ? '覆盖' : '未覆盖',
      session.latest?.completed.includes(item.id) ? '完成' : '待确认', count + ' 条'];
  }));
}

function notices(closures, items, clock) {
  if (!closures.length) return node('p', '本次出勤无新增封闭。');
  return table(['路段', '开始', '结束'], closures.map(entry => [
    items.get(entry.segmentId) ?? entry.segmentId, clock(entry.start), clock(entry.end),
  ]));
}

async function ready() {
  const id = new URL(location.href).searchParams.get('session');
  if (!id) throw new Error('请从一张已采用的出勤单打开交接页。');
  const root = '/api/sessions/' + encodeURIComponent(id);
  const [session, catalog, summary, briefing] = await Promise.all([
    request(root), request(param('/api/catalog', { session: id })),
    request(root + '/observations'), request(root + '/briefing'),
  ]);
  const clock = minute => clockText(catalog.clockStart, minute);
  const stamp = session.latest ? '最后校对 ' + clock(session.latest.minute) : '未进行现场校对';
  byId('handoff-place').textContent = catalog.label + ' · 出勤 ' + id.slice(0, 8);
  byId('handoff-timing').textContent = '出发 ' + clock(session.plan.start) + ' · 回程期限 ' +
    clock(session.plan.deadline) + ' · ' + stamp;
  byId('field-return').href = param('/', { session: id });
  byId('handoff-plots').replaceChildren(describePlots(session, catalog, summary));
  byId('handoff-notices').replaceChildren(notices(session.closures,
    new Map(catalog.segments.map(item => [item.id, item.label])), clock));
  showBriefing(byId('handoff-briefing'), briefing, clock, text);
  byId('handoff-print').addEventListener('click', () => window.print());
  byId('handoff-print').disabled = false;
}

try {
  await ready();
} catch (error) {
  byId('handoff-error').textContent = error.message;
  for (const section of document.querySelectorAll('main > section')) section.hidden = true;
}
