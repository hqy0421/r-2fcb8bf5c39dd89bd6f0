import { renderTideBriefing } from './tide-panel.js';

function table(title, report, clock, statusLabels) {
  const section = document.createElement('section');
  const caption = document.createElement('h4');
  caption.textContent = title;
  section.append(caption);
  if (!report) {
    section.append('暂无回程校对行程。');
    return section;
  }
  if (!report.inspected.length) {
    section.append('此时无需移动。');
    return section;
  }
  const summary = document.createElement('p');
  summary.textContent = '合计 ' + report.observedMinutes + ' 分钟，' + report.blocked + ' 项未完整可用。';
  section.append(summary);
  const wrap = document.createElement('div');
  wrap.className = 'table-scroll';
  const grid = document.createElement('table');
  wrap.append(grid);
  section.append(wrap);
  const header = grid.createTHead().insertRow();
  for (const value of ['步骤', '原占用时间', '可用分钟', '限制时段']) {
    const heading = document.createElement('th');
    heading.scope = 'col';
    heading.textContent = value;
    header.append(heading);
  }
  const body = grid.createTBody();
  for (const step of report.inspected) {
    const ranges = step.evidence.filter(part => part.status !== 'open').map(part =>
      clock(part.start) + '–' + clock(part.end) + ' ' + (statusLabels[part.status] ?? '不可等待'));
    const row = body.insertRow();
    for (const value of [step.label, clock(step.start) + '–' + clock(step.end), step.openMinutes, ranges.join('；') || '—']) {
      row.insertCell().textContent = value;
    }
  }
  return section;
}

export function showBriefing(target, data, clock, statusLabels) {
  const note = document.createElement('p');
  note.textContent = data.asOf === null ? '尚无现场记录。' : '最后现场记录 ' + clock(data.asOf) + '。';
  target.replaceChildren(note,
    table('采用时的行程', data.published, clock, statusLabels),
    table('原行程对照当前通告', data.originalUnderNotices, clock, statusLabels),
    table('最后校对的回程', data.checkedReturn, clock, statusLabels),
    renderTideBriefing(data.tideCheck, clock));
}
