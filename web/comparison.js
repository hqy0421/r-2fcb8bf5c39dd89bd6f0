import { clockText, node, param, request, selectLabel, table } from './forms.js';

const time = minute => clockText('00:00', minute);
const action = { added: '新条目', removed: '已移除', modified: '有改动' };
const phase = { lost: '失去起步时刻', added: '新增起步时刻' };

function value(entry) {
  if (typeof entry === 'boolean') return entry ? '是' : '否';
  return String(entry);
}

function drawItems(data) {
  const section = node('div');
  section.append(node('h3', '图册条目'));
  if (data.base.old !== data.base.current) {
    section.append(node('p', '出发和回程点：' + data.base.old + ' → ' + data.base.current));
  }
  const labels = { nodes: '地点', segments: '路段', plots: '样地' };
  const rows = Object.entries(data.changes).flatMap(([kind, changes]) =>
    changes.map(item => [
      labels[kind], item.label + ' · ' + item.id, action[item.change],
      item.fields.map(field => field.title + ' ' + value(field.old) + ' → ' + value(field.current)).join('，'),
    ]));
  section.append(rows.length ? table(['类别', '名称', '变化', '详情'], rows) : node('p', '地点、路段和样地相同。'));
  return section;
}

function drawDepartures(title, rows) {
  const section = node('div');
  section.append(node('h3', title));
  if (!rows.length) {
    section.append(node('p', '没有可对比的同标识条目。'));
    return section;
  }
  const changes = rows.filter(item => item.lost || item.added || item.oldMinutes !== item.newMinutes);
  if (!changes.length) {
    section.append(node('p', rows.length + ' 个同标识条目的可用起步时间和占用时长一致。'));
    return section;
  }
  section.append(table(['名称', '原时长', '新时长', '失去起步数', '新增起步数', '仍可起步数'],
    changes.map(item => [item.label, item.oldMinutes, item.newMinutes, item.lost, item.added, item.retained])));
  for (const item of changes) {
    if (!item.intervals.length) continue;
    const view = node('details');
    view.append(node('summary', item.label + ' 的变化时刻'), table(['变化', '最早', '最迟'],
      item.intervals.map(row => [phase[row.kind], time(row.from), time(row.until - 1)])));
    section.append(view);
  }
  return section;
}

function drawConnectivity(rows) {
  const section = node('div');
  section.append(node('h3', '方向连通变化'));
  if (!rows.length) {
    section.append(node('p', '同名样地的方向连通一致。'));
    return section;
  }
  const allowed = value => value ? '通' : '不通';
  section.append(table(['样地', '原出发', '新出发', '原回程', '新回程'], rows.map(row => [
    row.label, allowed(row.old.from), allowed(row.current.from), allowed(row.old.back), allowed(row.current.back),
  ])));
  return section;
}

export class Comparison {
  constructor(panel, output, note) {
    this.panel = panel;
    this.output = output;
    this.note = note;
    this.cards = [];
    this.busy = false;
  }

  options(rows) {
    const old = this.panel.querySelector('[name="before"]')?.value;
    const latest = this.panel.querySelector('[name="after"]')?.value;
    this.cards = rows;
    if (rows.length < 2) {
      this.panel.replaceChildren(node('p', '保存第二份图册后可比较它们。'));
      return;
    }
    const options = rows.map(item => [item.id, item.label + ' · ' + item.start]);
    const form = node('form', undefined, 'compare-form');
    const [beforeLabel, before] = selectLabel('参考图册', old ?? rows[0].id, options);
    const [afterLabel, after] = selectLabel('对照图册', latest ?? rows.at(-1).id, options);
    before.name = 'before';
    after.name = 'after';
    const submit = node('button', '比较可用时段');
    submit.type = 'submit';
    form.append(beforeLabel, afterLabel, submit);
    form.addEventListener('submit', event => {
      event.preventDefault();
      this.compare(before.value, after.value, submit);
    });
    this.panel.replaceChildren(form);
  }

  async compare(before, after, submit) {
    if (this.busy) return;
    this.note.textContent = '';
    this.output.replaceChildren();
    if (before === after) {
      this.note.textContent = '请选择不同的图册。';
      return;
    }
    this.busy = true;
    submit.disabled = true;
    try {
      const report = await request(param('/api/scenarios/compare', { before, after }));
      this.render(report);
    } catch (error) {
      this.note.textContent = error.message;
    } finally {
      submit.disabled = false;
      this.busy = false;
    }
  }

  render(report) {
    this.note.textContent = report.before.label + ' → ' + report.after.label;
    const head = node('p', report.span
      ? '共同演练时间 ' + time(report.span.from) + '–' + time(report.span.until) + '，按实际钟表时间比较。'
      : '两份演练的时间不重叠。仍可对照地点、路段和方向。');
    const weather = node('p', '全程缺测从 ' + report.before.missing + ' 分钟变为 ' + report.after.missing + ' 分钟。');
    const panels = [head, weather, drawItems(report), drawConnectivity(report.routes)];
    if (report.span) {
      panels.push(drawDepartures('路段窗口变化', report.segments),
        drawDepartures('采样窗口变化', report.plots));
    }
    this.output.replaceChildren(...panels);
  }
}
