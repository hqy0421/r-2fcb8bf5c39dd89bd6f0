// 潮水流向与转向核算。
//
// 白苇滩的水尺读数按整分钟保持（见 rules/windows.js 的 tideAt）：相邻读数的
// 升降趋势反转的那一分钟就是一次“转向”。同一条水道的两个有向路段分别记录
// 顺潮 / 逆潮全程用时（segment.tide），一次穿越若在途中遇到转向，就按转向
// 前后所处的流向分别以对应速度推进，得到保守的整分钟抵达边界。
//
// 没有 tide 配置的路段完全沿用 segment.minutes 的固定用时，保持基线行为。

const EPS = 1e-9;

export function clockAt(catalog, minute) {
  const [hour, minuteOfDay] = String(catalog.clockStart ?? '06:00').split(':').map(Number);
  const total = (Number.isFinite(hour) ? hour * 60 : 360) + (Number.isFinite(minuteOfDay) ? minuteOfDay : 0) + minute;
  return [Math.floor(total / 60), total % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
}

// 与 rules/windows.js 的 tideAt 相同的“读数延续到下一次更新”语义，
// 这里本地实现以避免 rules 模块之间出现循环依赖。
function heldCm(catalog, minute) {
  if (!Number.isInteger(minute) || minute < 0 || minute >= catalog.horizon) return null;
  let value = null;
  for (const sample of catalog.tides ?? []) {
    if (sample.at > minute) break;
    value = sample.cm;
  }
  return value;
}

// 所有流向反转事件，按时刻升序。
// kind:
//   'low'  水位由降转升 —— 落潮结束、涨潮开始，即“涨潮转向”（07:35 那次）；
//   'high' 水位由升转降 —— 涨潮到顶、转为落潮（09:45 那次）。
export function tideTurns(catalog) {
  const samples = Array.isArray(catalog.tides) ? catalog.tides : [];
  const turns = [];
  for (let i = 1; i + 1 < samples.length; i += 1) {
    const before = samples[i - 1];
    const current = samples[i];
    const after = samples[i + 1];
    if (before.cm === null || current.cm === null || after.cm === null) continue;
    const first = Math.sign(current.cm - before.cm);
    const second = Math.sign(after.cm - current.cm);
    if (first === 0 || second === 0 || first === second) continue;
    const kind = first < 0 ? 'low' : 'high';
    const phaseFrom = first < 0 ? 'falling' : 'rising';
    const phaseTo = second > 0 ? 'rising' : 'falling';
    const clock = clockAt(catalog, current.at);
    turns.push({
      at: current.at,
      index: i,
      kind,
      phaseFrom,
      phaseTo,
      clock,
      name: kind === 'low' ? '落潮转涨潮' : '涨潮转落潮',
      tag: kind === 'low' ? '涨潮转向' : '涨潮顶转向',
      label: kind === 'low'
        ? clock + ' 涨潮转向（落潮转涨潮）'
        : clock + ' 转向（涨潮转落潮）',
      detail: kind === 'low'
        ? clock + ' 的转向：水位由下降转为上升，湾内水流改为入湾'
        : clock + ' 的转向：水位由上升转为下降，湾内水流改为出湾',
    });
  }
  return turns;
}

export const findTideTurns = tideTurns;
export const listTideTurns = tideTurns;

function initialPhase(catalog) {
  const samples = catalog.tides ?? [];
  if (!samples.length || samples[0].cm === null) return 'unknown';
  for (let i = 1; i < samples.length; i += 1) {
    if (samples[i].cm === null) continue;
    const direction = Math.sign(samples[i].cm - samples[0].cm);
    if (direction !== 0) return direction > 0 ? 'rising' : 'falling';
  }
  return 'unknown';
}

// 某一整分钟所处的潮汐阶段：'rising'（涨潮）| 'falling'（落潮）| 'unknown'（缺测/日外）。
// 转向在样本时刻的边界立即生效（与 tideAt 在 at 分钟取新读数一致）。
export function phaseAt(catalog, minute) {
  if (!Number.isInteger(minute) || minute < 0 || minute >= catalog.horizon) return 'unknown';
  if (heldCm(catalog, minute) === null) return 'unknown';
  let phase = initialPhase(catalog);
  for (const turn of tideTurns(catalog)) {
    if (turn.at <= minute) phase = turn.phaseTo;
    else break;
  }
  return phase;
}

export const tidePhaseAt = phaseAt;

// 规范化路段上的潮向计时配置。
// rising 表示“涨潮阶段的水流相对于该有向路段 from→to 的方向”：
//   'with'/'forward'    涨潮水流与路段同向（涨潮时走这段是顺潮）；
//   'against'/'backward' 涨潮水流与路段反向（涨潮时走这段是逆潮，落潮时反而顺潮）。
// withMinutes / againstMinutes 分别是顺潮、逆潮走完整条水道的分钟数。
export function normalizeTideSpec(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const orientation = raw.rising;
  if (!['with', 'against', 'forward', 'backward'].includes(orientation)) return null;
  const withMinutes = Number(raw.withMinutes ?? raw.with ?? raw.withTideMinutes);
  const againstMinutes = Number(raw.againstMinutes ?? raw.against ?? raw.againstTideMinutes);
  if (!Number.isInteger(withMinutes) || !Number.isInteger(againstMinutes) ||
      withMinutes < 1 || againstMinutes < 1) {
    return null;
  }
  return {
    rising: orientation === 'with' || orientation === 'forward' ? 'with' : 'against',
    withMinutes,
    againstMinutes,
  };
}

export function segmentTide(segment) {
  return normalizeTideSpec(segment?.tide);
}

// 某分钟在该有向路段上的流向判定：'with' 顺潮 | 'against' 逆潮 | 'unknown' 缺测 | null 未配置潮向。
export function modeAt(catalog, segment, minute, spec = segmentTide(segment)) {
  if (!spec) return null;
  const phase = phaseAt(catalog, minute);
  if (phase === 'unknown') return 'unknown';
  const risingWith = spec.rising === 'with';
  const withNow = phase === 'rising' ? risingWith : !risingWith;
  return withNow ? 'with' : 'against';
}

export const segmentModeAt = modeAt;

// 同一物理水道的另一条有向路段（端点相同、方向相反）。
export function counterpartSegments(catalog, segment) {
  return (catalog.segments ?? []).filter(other => other.id !== segment.id &&
    ((other.from === segment.from && other.to === segment.to) ||
     (other.from === segment.to && other.to === segment.from)));
}

// 核算一次从 start 整分钟出发的穿越。
// 采用整分钟槽位的线性推进：处于某种流向时，每个分钟槽走完 1/该流向全程用时
// 的水道距离；累计到 1 的那个槽位边界即保守抵达时刻（与全应用的整分钟、左闭右开
// 约定一致，截止边界允许抵达）。途中经过的转向记录在 turns 中。
export function crossTide(catalog, segment, start) {
  if (!segment || typeof segment !== 'object') throw new RangeError('缺少要核算的路段。');
  if (!Number.isInteger(start) || start < 0) throw new RangeError('出发分钟应为非负整数。');
  const base = { segmentId: segment.id, from: segment.from, to: segment.to, start };
  const spec = segmentTide(segment);

  if (!spec) {
    const end = start + segment.minutes;
    return {
      ...base,
      modeled: false,
      complete: true,
      end,
      minutes: segment.minutes,
      mode: 'flat',
      delay: 0,
      unknownMinutes: 0,
      legs: [{ start, end, mode: 'flat', minutes: segment.minutes, distance: 1 }],
      turns: [],
      turn: null,
    };
  }

  const turns = tideTurns(catalog);
  const maxDuration = Math.max(spec.withMinutes, spec.againstMinutes, segment.minutes);
  const slots = [];
  let fraction = 0;
  let cursor = start;
  const limit = start + maxDuration + 1;
  while (fraction < 1 - EPS && cursor < limit) {
    const mode = modeAt(catalog, segment, cursor, spec);
    const duration = mode === 'with'
      ? spec.withMinutes
      : mode === 'against'
        ? spec.againstMinutes
        : segment.minutes;
    const gain = 1 / duration;
    slots.push({ minute: cursor, mode, gain });
    fraction += gain;
    cursor += 1;
  }
  const end = cursor;

  const legs = [];
  for (const slot of slots) {
    const last = legs.at(-1);
    if (last && last.mode === slot.mode) {
      last.end = slot.minute + 1;
      last.minutes += 1;
      last.distance += slot.gain;
    } else {
      legs.push({
        start: slot.minute, end: slot.minute + 1,
        mode: slot.mode, minutes: 1, distance: slot.gain,
      });
    }
  }

  const midTurns = turns.filter(turn => turn.at > start && turn.at < end);
  const modes = new Set(legs.map(leg => leg.mode));
  const mode = modes.size === 1 ? [...modes][0] : 'mixed';
  const unknownMinutes = legs
    .filter(leg => leg.mode === 'unknown')
    .reduce((sum, leg) => sum + leg.minutes, 0);

  return {
    ...base,
    modeled: true,
    complete: fraction >= 1 - EPS,
    end,
    minutes: end - start,
    mode,
    delay: end - start - segment.minutes,
    unknownMinutes,
    spec: { ...spec },
    legs,
    turns: midTurns,
    turn: midTurns[0] ?? null,
  };
}

export const crossing = crossTide;
export const tideCrossing = crossTide;
