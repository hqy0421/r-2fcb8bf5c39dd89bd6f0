import { clockText, node, param, table } from './forms.js';

export const quality = Object.freeze({
  direct: '实测',
  estimated: '估读',
  unusable: '无法读数',
});

export function plotStatus(report) {
  const area = node('div');
  area.append(node('h3', '按样地核对'));
  if (!report.status.length) {
    area.append(node('p', '这次出勤未选择采样。'));
    return area;
  }
  area.append(table(['样地', '现场确认', '可用读数', '其中估读', '无法读数'],
    report.status.map(row => [
      row.label, row.complete ? '完成' : '待完成',
      row.available, row.estimated, row.unavailable,
    ])));
  return area;
}

export function notebookHistory(report, selection) {
  const active = report.readings.find(item => item.id === selection);
  if (!active) return null;
  const related = report.history.filter(item => item.id === selection);
  const group = node('div', undefined, 'revision-list');
  group.append(node('h3', active.label + ' · ' + active.tag + ' 的登记记录'));
  group.append(table(['序号', '记录时刻', '读数', '情况', '记录人', '备注'], related.map(visit => [
    visit.index, clockText(report.start, visit.lastCheckedAt), visit.value ?? '—',
    quality[visit.quality], visit.observer, visit.note,
  ])));
  return group;
}

export function readingsTable(report, rows, open, edits) {
  const frame = node('div', undefined, 'table-scroll');
  const data = node('table');
  const head = data.createTHead().insertRow();
  for (const label of ['样地', '分样', '项目', '数值', '情况', '时刻', '备注', '查看']) {
    const item = node('th', label);
    item.scope = 'col';
    head.append(item);
  }
  const body = data.createTBody();
  const completed = new Set(report.eligible.map(item => item.id));
  for (const row of rows) {
    const line = body.insertRow();
    if (row.quality === 'unusable') line.classList.add('no-reading');
    for (const value of [row.label, row.tag, row.protocol, row.value === null ? '—' : row.value + ' ' + row.unit,
      quality[row.quality], clockText(report.start, row.observedAt), row.note]) {
      line.insertCell().textContent = value;
    }
    const controls = line.insertCell();
    controls.className = 'reading-actions';
    const history = node('button', '历次', 'secondary');
    history.type = 'button';
    history.setAttribute('aria-label', '查看 ' + row.tag + ' 的登记记录');
    history.addEventListener('click', () => open(row.id));
    controls.append(history);
    if (completed.has(row.plot)) {
      const edit = node('button', '修正', 'secondary');
      edit.type = 'button';
      edit.setAttribute('aria-label', '修正 ' + row.tag);
      edit.addEventListener('click', () => edits(row));
      controls.append(edit);
    }
  }
  frame.append(data);
  return frame;
}

export function downloads(report) {
  const controls = node('div', undefined, 'notebook-downloads');
  const path = '/api/sessions/' + report.session + '/observations/csv';
  for (const [name, href] of [
    ['导出当前观察 CSV', path], ['导出历次登记 CSV', param(path, { history: '1' })],
  ]) {
    const link = node('a', name);
    link.href = href;
    link.download = '';
    controls.append(link);
  }
  return controls;
}
