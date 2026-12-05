import { startMinute } from './schema.js';
import { forecast } from '../rules/forecast.js';
import { checkSite } from './connectivity.js';

const properties = {
  nodes: { label: '名称', wait: '可等待' },
  segments: { label: '名称', from: '出发地点', to: '目标地点', minutes: '占用时间', maxCm: '水位上限' },
  plots: { label: '名称', node: '所在地点', minutes: '采样耗时', maxCm: '水位上限' },
};

function diffItems(kind, before, after) {
  const old = new Map(before.map(item => [item.id, item]));
  const current = new Map(after.map(item => [item.id, item]));
  const keys = [...new Set([...old.keys(), ...current.keys()])];
  const changes = [];
  for (const id of keys) {
    const left = old.get(id);
    const right = current.get(id);
    if (!left || !right) {
      changes.push({ id, label: (left ?? right).label, change: left ? 'removed' : 'added', fields: [] });
      continue;
    }
    const fields = Object.entries(properties[kind]).filter(([key]) => left[key] !== right[key])
      .map(([key, title]) => ({ title, old: left[key], current: right[key] }));
    if (fields.length) changes.push({ id, label: right.label, change: 'modified', fields });
  }
  return changes;
}

function usableAt(item, start, lower, upper) {
  const result = new Uint8Array(upper - lower);
  for (const window of item.playable) {
    const begin = Math.max(start + window.first, lower);
    const end = Math.min(start + window.last + 1, upper);
    if (begin < end) result.fill(1, begin - lower, end - lower);
  }
  return result;
}

function changedDepartures(before, after, left, right, from, until) {
  const old = usableAt(before, left, from, until);
  const current = usableAt(after, right, from, until);
  let lost = 0;
  let added = 0;
  let retained = 0;
  const intervals = [];
  for (let index = 0; index < old.length; index++) {
    if (old[index] && current[index]) {
      retained++;
      continue;
    }
    if (old[index] === current[index]) continue;
    const kind = old[index] ? 'lost' : 'added';
    if (kind === 'lost') lost++;
    else added++;
    const at = from + index;
    if (intervals.at(-1)?.kind === kind && intervals.at(-1).until === at) {
      intervals.at(-1).until++;
    } else {
      intervals.push({ kind, from: at, until: at + 1 });
    }
  }
  return { lost, added, retained, intervals };
}

function compareOpportunities(left, right, source, current, from, until) {
  const active = new Map(right.map(item => [item.id, item]));
  return left.filter(item => active.has(item.id)).map(old => {
    const next = active.get(old.id);
    const differences = changedDepartures(old, next, source, current, from, until);
    return { id: next.id, label: next.label, oldMinutes: old.minutes, newMinutes: next.minutes, ...differences };
  });
}

function accessDiff(left, right) {
  const before = new Map(left.plots.map(item => [item.id, item]));
  const changes = [];
  for (const item of right.plots) {
    const old = before.get(item.id);
    if (old && (item.fromBase !== old.fromBase || item.toBase !== old.toBase)) {
      changes.push({ id: item.id, label: item.label, old: { from: old.fromBase, back: old.toBase },
        current: { from: item.fromBase, back: item.toBase } });
    }
  }
  return changes;
}

export function compareScenarios(before, after) {
  const earlier = startMinute(before.clockStart);
  const later = startMinute(after.clockStart);
  const from = Math.max(earlier, later);
  const until = Math.min(earlier + before.horizon, later + after.horizon);
  const span = from < until ? { from, until } : null;
  const old = forecast(before);
  const current = forecast(after);
  const measures = kind => span ? compareOpportunities(old[kind], current[kind], earlier, later, from, until) : [];
  return {
    before: { id: before.id, label: before.label, start: before.clockStart, missing: old.missing },
    after: { id: after.id, label: after.label, start: after.clockStart, missing: current.missing },
    span,
    base: { old: before.base, current: after.base },
    changes: {
      nodes: diffItems('nodes', before.nodes, after.nodes),
      segments: diffItems('segments', before.segments, after.segments),
      plots: diffItems('plots', before.plots, after.plots),
    },
    segments: measures('segments'),
    plots: measures('plots'),
    routes: accessDiff(checkSite(before), checkSite(after)),
  };
}
