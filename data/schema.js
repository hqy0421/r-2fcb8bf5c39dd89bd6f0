const keyFormat = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/;
const clockFormat = /^([01]\d|2[0-3]):([0-5]\d)$/;

export class ScenarioError extends Error {
  constructor(message, field) {
    super(message);
    this.field = field;
  }
}

function expect(condition, field, message) {
  if (!condition) throw new ScenarioError(message, field);
}

function object(value, field) {
  expect(value && typeof value === 'object' && !Array.isArray(value), field, '需要一个对象。');
  return value;
}

function sequence(value, field, minimum, maximum) {
  expect(Array.isArray(value) && minimum <= value.length && value.length <= maximum,
    field, '数量应在 ' + minimum + ' 到 ' + maximum + ' 之间。');
  return value;
}

function integer(value, field, minimum, maximum) {
  expect(Number.isInteger(value) && minimum <= value && value <= maximum,
    field, '需要 ' + minimum + ' 到 ' + maximum + ' 之间的整数。');
  return value;
}

function key(value, field) {
  expect(typeof value === 'string' && keyFormat.test(value), field,
    '标识最多 32 字符，由字母、数字、下划线或连字符组成，并以字母或数字开头。');
  return value;
}

function title(value, field, limit = 70) {
  expect(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= limit &&
    !/[\u0000-\u001f\u007f]/.test(value), field, '请输入至多 ' + limit + ' 字的单行名称。');
  return value.trim();
}

function member(value, choices, field) {
  expect(choices.has(value), field, '应引用图册里已有的地点。');
  return value;
}

function identified(values, field, minimum, maximum, read) {
  const ids = new Set();
  return sequence(values, field, minimum, maximum).map((value, index) => {
    const at = field + '[' + index + ']';
    const entry = object(value, at);
    const id = key(entry.id, at + '.id');
    expect(!ids.has(id), at + '.id', '这一类条目的标识不能重复。');
    ids.add(id);
    return { id, label: title(entry.label, at + '.label'), ...read(entry, at) };
  });
}

export function startMinute(clockStart) {
  const match = typeof clockStart === 'string' && clockFormat.exec(clockStart);
  expect(match, 'clockStart', '开始时刻应填写 HH:MM。');
  return 60 * Number(match[1]) + Number(match[2]);
}

function tideSpec(raw, field, horizon) {
  if (raw === undefined || raw === null) return null;
  const value = object(raw, field + '.tide');
  const orientation = value.rising;
  expect(['with', 'against', 'forward', 'backward'].includes(orientation),
    field + '.tide.rising', '潮向应填写 with（涨潮顺向）或 against（涨潮逆向）。');
  const withMinutes = integer(value.withMinutes, field + '.tide.withMinutes', 1, horizon);
  const againstMinutes = integer(value.againstMinutes, field + '.tide.againstMinutes', 1, horizon);
  return {
    rising: orientation === 'with' || orientation === 'forward' ? 'with' : 'against',
    withMinutes,
    againstMinutes,
  };
}

export function scenario(value, id) {
  const source = object(value, '图册');
  const horizon = integer(source.horizon, 'horizon', 10, 600);
  const offset = startMinute(source.clockStart);
  expect(offset + horizon < 1440, 'horizon', '演练须在同一天结束。');
  const nodes = identified(source.nodes, 'nodes', 1, 30, (entry, field) => {
    expect(typeof entry.wait === 'boolean', field + '.wait', '请明确是否允许停留。');
    return { wait: entry.wait };
  });
  const nodeIds = new Set(nodes.map(node => node.id));
  const base = member(source.base, nodeIds, 'base');
  expect(nodes.find(node => node.id === base).wait, 'base', '起点须允许等待。');

  const segments = identified(source.segments, 'segments', 0, 90, (entry, field) => {
    const from = member(entry.from, nodeIds, field + '.from');
    const to = member(entry.to, nodeIds, field + '.to');
    expect(from !== to, field + '.to', '路段须连接两个不同地点。');
    return { from, to, minutes: integer(entry.minutes, field + '.minutes', 1, horizon),
      maxCm: integer(entry.maxCm, field + '.maxCm', -200, 300),
      tide: tideSpec(entry.tide, field, horizon) };
  });
  const plots = identified(source.plots, 'plots', 0, 8, (entry, field) => ({
    node: member(entry.node, nodeIds, field + '.node'),
    minutes: integer(entry.minutes, field + '.minutes', 1, horizon),
    maxCm: integer(entry.maxCm, field + '.maxCm', -200, 300),
  }));
  let previous = -1;
  const tides = sequence(source.tides, 'tides', 1, 150).map((raw, index) => {
    const field = 'tides[' + index + ']';
    const entry = object(raw, field);
    const at = integer(entry.at, field + '.at', 0, horizon - 1);
    expect(at > previous, field + '.at', '水尺读数按时间先后填写，同一分钟只填一条。');
    previous = at;
    return { at, cm: entry.cm === null ? null : integer(entry.cm, field + '.cm', -200, 300) };
  });
  return { id: key(id, 'id'), label: title(source.label, 'label'), horizon,
    clockStart: source.clockStart, base, nodes, segments, plots, tides };
}
