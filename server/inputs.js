export class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function boundedMinute(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RequestError(label + '应为 ' + min + '–' + max + ' 之间的整分钟。');
  }
  return value;
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RequestError('需要 JSON 对象。');
  }
  return value;
}

function plotIds(values, allowed) {
  if (!Array.isArray(values) || new Set(values).size !== values.length ||
      values.some(id => !allowed.includes(id))) {
    throw new RequestError('样地必须来自当前选择，而且不能重复。');
  }
  return values;
}

export function planInput(catalog, value) {
  const { start, deadline, plots } = object(value);
  return {
    start: boundedMinute(start, 0, catalog.horizon - 1, '出发时间'),
    deadline: boundedMinute(deadline, start + 1, catalog.horizon, '回闸期限'),
    plots: plotIds(plots, catalog.plots.map(plot => plot.id)),
  };
}

export function fieldInput(catalog, session, value) {
  const { node, minute, completed, closure } = object(value);
  if (!catalog.nodes.some(place => place.id === node)) {
    throw new RequestError('请选择当前确认的位置。');
  }
  const earliest = session.latest?.minute ?? session.plan.start;
  boundedMinute(minute, earliest, catalog.horizon, '校对时间');
  plotIds(completed, session.plan.plots);
  if (!closure) return { node, minute, completed, closure: null };

  const { segmentId, end } = object(closure);
  if (!catalog.segments.some(segment => segment.id === segmentId)) {
    throw new RequestError('请选择要关闭的有向路段。');
  }
  boundedMinute(end, minute + 1, catalog.horizon, '封闭结束时间');
  return { node, minute, completed, closure: { segmentId, start: minute, end } };
}
