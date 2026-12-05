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

function closureList(catalog, values) {
  if (values === undefined || values === null) return [];
  if (!Array.isArray(values)) throw new RequestError('封闭列表格式不正确。');
  return values.map(raw => {
    const closure = object(raw);
    if (!catalog.segments.some(segment => segment.id === closure.segmentId)) {
      throw new RequestError('封闭引用了不存在的有向路段。');
    }
    const start = boundedMinute(closure.start, 0, catalog.horizon, '封闭开始时间');
    const end = boundedMinute(closure.end, start + 1, catalog.horizon, '封闭结束时间');
    return { segmentId: closure.segmentId, start, end };
  });
}

// /api/tide-check 接受两种核对：
//   { steps, deadline, closures } 按潮向重放整条原行程并定位挡住行程的转向；
//   { segmentId, start, deadline, closures } 核对单条水道的一次穿越。
export function tideCheckInput(catalog, value) {
  const body = object(value);
  const closures = closureList(catalog, body.closures);
  if (Array.isArray(body.steps)) {
    const steps = body.steps.map((raw, index) => {
      const step = object(raw);
      if (!['walk', 'wait', 'sample'].includes(step.kind)) {
        throw new RequestError('第 ' + (index + 1) + ' 步的类型不正确。');
      }
      if (!Number.isInteger(step.start) || !Number.isInteger(step.end) || step.end <= step.start) {
        throw new RequestError('第 ' + (index + 1) + ' 步的占用时段应为正整数分钟。');
      }
      if (step.kind === 'walk' &&
          !catalog.segments.some(segment => segment.id === step.segmentId)) {
        throw new RequestError('行程第 ' + (index + 1) + ' 步引用了未知路段。');
      }
      if (step.kind === 'sample' &&
          !catalog.plots.some(plot => plot.id === step.plotId)) {
        throw new RequestError('行程第 ' + (index + 1) + ' 步引用了未知样地。');
      }
      return step;
    });
    const deadline = boundedMinute(body.deadline ?? catalog.horizon, 1, catalog.horizon, '回闸期限');
    return { mode: 'journey', steps, deadline, closures };
  }

  const { segmentId } = body;
  if (typeof segmentId !== 'string' ||
      !catalog.segments.some(segment => segment.id === segmentId)) {
    throw new RequestError('请选择要核对潮向的有向路段。');
  }
  const start = boundedMinute(body.start, 0, catalog.horizon - 1, '出发时间');
  const deadline = boundedMinute(body.deadline ?? catalog.horizon, start + 1, catalog.horizon, '核对期限');
  return { mode: 'segment', segmentId, start, deadline, closures };
}
