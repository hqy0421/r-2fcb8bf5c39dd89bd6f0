import { allowedPlots, entries, readings, protocols } from './observations.js';

const qualityNames = { direct: '实测', estimated: '估读', unusable: '无法读数' };

export function notebook(catalog, session) {
  const current = readings(session);
  const history = entries(session);
  const plan = new Set(session.plan.plots);
  const complete = new Set(session.latest?.completed ?? []);
  const plots = catalog.plots.filter(plot => plan.has(plot.id));
  const readouts = current.map(item => ({
    ...item, label: plots.find(plot => plot.id === item.plot)?.label ?? item.plot,
    protocol: protocols[item.kind].name, unit: protocols[item.kind].unit,
  }));
  return {
    session: session.id,
    label: catalog.label,
    start: catalog.clockStart,
    version: history.length,
    protocols,
    eligible: allowedPlots(catalog, session),
    status: plots.map(plot => {
      const rows = readouts.filter(item => item.plot === plot.id);
      return { plot: plot.id, label: plot.label, complete: complete.has(plot.id),
        available: rows.filter(item => item.quality !== 'unusable').length,
        estimated: rows.filter(item => item.quality === 'estimated').length,
        unavailable: rows.filter(item => item.quality === 'unusable').length };
    }),
    readings: readouts,
    history,
  };
}

function clock(start, minute) {
  const [hour, min] = start.split(':').map(Number);
  const total = hour * 60 + min + minute;
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const word = /^[=+\-@]/.test(value) ? "'" + value : value;
  return '"' + word.replaceAll('"', '""') + '"';
}

export function observationsCsv(catalog, session, includeRevisions = false) {
  const report = notebook(catalog, session);
  const source = includeRevisions ? report.history : report.readings;
  const header = ['图册', '出勤单', '样地', '项目', '单位', '分样', '数值',
    '情况', '观察时刻', '复核时刻', '记录人', '备注', '记录序号'];
  const rows = [header, ...source.map(row => {
    const information = protocols[row.kind];
    return [catalog.label, session.id, row.plot, information.name, information.unit,
      row.tag, row.value, qualityNames[row.quality], clock(catalog.clockStart, row.observedAt),
      clock(catalog.clockStart, row.lastCheckedAt), row.observer, row.note, row.index];
  })];
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
