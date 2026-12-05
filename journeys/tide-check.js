import { inspectOccupancy } from '../rules/occupancy.js';
import { windowReport } from '../rules/windows.js';
import {
  clockAt,
  crossTide,
  counterpartSegments,
  modeAt,
  tideTurns,
} from '../rules/tide.js';

export const tideModeLabels = {
  with: '顺潮',
  against: '逆潮',
  unknown: '潮向缺测',
  flat: '固定用时',
  mixed: '顺逆潮混合',
};

function blockerKind(status) {
  if (status === 'closure') return 'closure';
  if (status === 'high-tide') return 'water';
  return 'missing';
}

function evidenceBlockers(inspection, catalog, context) {
  const clock = minute => clockAt(catalog, minute);
  return inspection.evidence
    .filter(part => part.status !== 'open')
    .map(part => ({
      ...context,
      kind: blockerKind(part.status),
      status: part.status,
      start: part.start,
      end: part.end,
      message: part.status === 'closure'
        ? clock(part.start) + '–' + clock(part.end) + ' 处于现场封闭。'
        : part.status === 'high-tide'
          ? clock(part.start) + '–' + clock(part.end) + ' 水位超过路段上限。'
          : clock(part.start) + '–' + clock(part.end) + ' 水尺缺测，无法确认可通行。',
    }));
}

// 只有当转向之后的余程确实撞上限制，或时限失败可归因于转向减速时，
// 才把这次转向认定为“挡住原行程”的那一次。
function attributeTurn(crossing, blockers) {
  const turn = crossing.turns?.[0];
  if (!turn) return null;
  const deadlineBlock = blockers.some(blocker => blocker.kind === 'deadline');
  const afterTurnBlock = blockers.some(blocker =>
    blocker.kind !== 'deadline' &&
    blocker.start < turn.at + 1 && blocker.end > turn.at);
  return deadlineBlock || afterTurnBlock ? turn : null;
}

function counterpartView(catalog, report, segment, start) {
  return counterpartSegments(catalog, segment).map(other => {
    const item = report.segments.find(candidate => candidate.id === other.id);
    const band = item?.bands.find(entry => entry.start <= start && start < entry.end);
    return {
      segmentId: other.id,
      label: other.label,
      from: other.from,
      to: other.to,
      tide: Boolean(other.tide),
      modeAtStart: modeAt(catalog, other, start),
      statusAtStart: band?.status ?? 'unknown',
      closedAtStart: band?.status === 'closure',
    };
  });
}

function segmentHeadline(catalog, segment, input, crossing, inspection, blockers, blockingTurn) {
  const clock = minute => clockAt(catalog, minute);
  const deadline = input.deadline;
  const plannedEnd = input.start + segment.minutes;
  if (blockingTurn) {
    const tail = crossing.turns.length > 1
      ? '途中还遇到 ' + crossing.turns.length + ' 次转向，' : '';
    return '「' + segment.label + '」原走法在 ' + clock(input.start) +
      ' 出发时为顺潮；' + blockingTurn.label +
      '，流向翻转后余下路程改按逆潮计时（' + crossing.spec.againstMinutes +
      ' 分钟走完全程），本段按潮向核算 ' + clock(crossing.end) + ' 才抵达（固定用时 ' +
      segment.minutes + ' 分钟时原应 ' + clock(plannedEnd) + ' 到）。' + tail +
      (blockers.some(b => b.kind === 'deadline')
        ? '这已超过规定期限 ' + clock(deadline) + '。'
        : '重算占用还落入不可用时段。') +
      blockingTurn.label + '挡住了原行程。';
  }
  const turnNote = crossing.turns.length
    ? '途中在 ' + crossing.turns.map(turn => clock(turn.at) + ' ' + turn.name).join('；') +
      ' 转向，转向后余程按逆潮核算仍可通过。'
    : '途中没有遭遇流向翻转。';
  return '「' + segment.label + '」按规定方向 ' + clock(input.start) + ' 出发，潮向核算 ' +
    clock(crossing.end) + ' 走完（' + tideModeLabels[crossing.mode] + '，实际 ' +
    crossing.minutes + ' 分钟）；' + turnNote +
    (inspection.available && crossing.end <= deadline
      ? '可在 ' + clock(deadline) + ' 期限内完成。'
      : '但当前占用时段或期限不满足。');
}

// 核对单条有向水道的一次穿越（通行表的逐段核对入口）。
export function checkTideSegment(catalog, input = {}) {
  const { segmentId, start, deadline = catalog.horizon, closures = [] } = input;
  const segment = catalog.segments.find(item => item.id === segmentId);
  if (!segment) throw new RangeError('未知路段：' + String(segmentId));
  if (!Number.isInteger(start) || start < 0 || start >= catalog.horizon) {
    throw new RangeError('出发时间应为演练日内的整分钟。');
  }
  if (!Number.isInteger(deadline) || deadline <= start || deadline > catalog.horizon) {
    throw new RangeError('核对期限应为出发之后、演练结束之前的整分钟。');
  }

  const report = windowReport(catalog, closures);
  const item = report.segments.find(candidate => candidate.id === segmentId);
  const crossing = crossTide(catalog, segment, start);
  const inspection = inspectOccupancy(item.bands, start, crossing.end);

  const blockers = evidenceBlockers(inspection, catalog, { segmentId, label: segment.label });
  const deadlineOk = crossing.end <= deadline;
  if (!deadlineOk) {
    blockers.push({
      kind: 'deadline', segmentId, label: segment.label,
      start: crossing.end, end: crossing.end, at: crossing.end, deadline,
      message: '潮向核算 ' + clockAt(catalog, crossing.end) + ' 才能走完本段，晚于期限 ' +
        clockAt(catalog, deadline) + '。',
    });
  }

  const feasible = blockers.length === 0 && crossing.complete;
  const blockingTurn = feasible ? null : attributeTurn(crossing, blockers);
  const counterparts = counterpartView(catalog, report, segment, start);

  return {
    kind: 'segment',
    segmentId,
    label: segment.label,
    from: segment.from,
    to: segment.to,
    clockStart: catalog.clockStart,
    start,
    deadline,
    arrival: crossing.end,
    feasible,
    crossing,
    inspection,
    blockers,
    blockingTurn,
    counterparts,
    headline: segmentHeadline(catalog, segment, input, crossing, inspection, blockers, blockingTurn),
  };
}

// 按潮向重放整条原行程：等待与采样保持原耗时，步行段用 crossTide 重算到达，
// 延误沿后续步骤传播；最后对照回闸期限，并定位是哪一次转向挡住了原行程。
export function checkTideJourney(catalog, input = {}) {
  const steps = Array.isArray(input.steps) ? input.steps : [];
  const deadline = Number.isInteger(input.deadline) ? input.deadline : catalog.horizon;
  const closures = input.closures ?? [];
  const report = windowReport(catalog, closures);
  const segmentItems = new Map(report.segments.map(item => [item.id, item]));
  const plotItems = new Map(report.plots.map(item => [item.id, item]));

  let cursor = Number.isInteger(input.start)
    ? input.start
    : (steps[0]?.start ?? 0);
  const checked = [];
  const blockers = [];

  steps.forEach((step, index) => {
    const plannedMinutes = step.end - step.start;
    if (step.kind === 'walk') {
      const segment = catalog.segments.find(item => item.id === step.segmentId);
      if (!segment) throw new RangeError('行程引用了未知路段：' + String(step.segmentId));
      const crossing = crossTide(catalog, segment, cursor);
      const item = segmentItems.get(segment.id);
      const inspection = inspectOccupancy(item.bands, cursor, crossing.end);
      const row = {
        index,
        kind: 'walk',
        segmentId: segment.id,
        label: segment.label,
        from: step.from ?? segment.from,
        to: step.to ?? segment.to,
        plannedStart: step.start,
        plannedEnd: step.end,
        start: cursor,
        end: crossing.end,
        plannedMinutes,
        minutes: crossing.minutes,
        mode: crossing.mode,
        crossing,
        inspection,
        available: inspection.available,
      };
      checked.push(row);
      blockers.push(...evidenceBlockers(inspection, catalog, {
        stepIndex: index, segmentId: segment.id, label: segment.label,
      }));
      cursor = crossing.end;
      return;
    }
    if (step.kind === 'sample') {
      const plot = catalog.plots.find(item => item.id === step.plotId);
      const end = cursor + plannedMinutes;
      const item = plotItems.get(step.plotId);
      const inspection = item ? inspectOccupancy(item.bands, cursor, end) : null;
      const row = {
        index, kind: 'sample', plotId: step.plotId,
        label: plot?.label ?? step.plotId,
        plannedStart: step.start, plannedEnd: step.end,
        start: cursor, end, plannedMinutes, minutes: plannedMinutes,
        inspection, available: inspection ? inspection.available : true,
      };
      checked.push(row);
      if (inspection) {
        blockers.push(...evidenceBlockers(inspection, catalog, {
          stepIndex: index, plotId: step.plotId, label: row.label,
        }));
      }
      cursor = end;
      return;
    }
    const end = cursor + plannedMinutes;
    checked.push({
      index, kind: 'wait', node: step.node,
      label: catalog.nodes.find(node => node.id === step.node)?.label ?? step.node,
      plannedStart: step.start, plannedEnd: step.end,
      start: cursor, end, plannedMinutes, minutes: plannedMinutes, available: true,
    });
    cursor = end;
  });

  const arrival = cursor;
  const deadlineOk = arrival <= deadline;
  if (!deadlineOk) {
    blockers.push({
      kind: 'deadline', start: arrival, end: arrival, at: arrival, deadline,
      message: '按潮向重算后全程在 ' + clockAt(catalog, arrival) + ' 结束，晚于回闸期限 ' +
        clockAt(catalog, deadline) + '。',
    });
  }

  let blockingTurn = null;
  if (blockers.length) {
    const turnRows = checked.filter(row => row.kind === 'walk' && row.crossing?.turns?.length);
    for (const row of turnRows) {
      const rowBlockers = blockers.filter(blocker => blocker.stepIndex === row.index);
      const turn = attributeTurn(row.crossing, rowBlockers.length ? rowBlockers : blockers);
      if (turn && (rowBlockers.length || blockers.some(b => b.kind === 'deadline'))) {
        blockingTurn = {
          stepIndex: row.index, segmentId: row.segmentId, label: row.label, turn,
        };
        break;
      }
    }
    if (!blockingTurn && blockers.some(blocker => blocker.kind === 'deadline')) {
      const delayed = turnRows.find(row => row.crossing.delay > 0) ?? turnRows[0];
      if (delayed) {
        blockingTurn = {
          stepIndex: delayed.index, segmentId: delayed.segmentId,
          label: delayed.label, turn: delayed.crossing.turns[0],
        };
      }
    }
  }

  const feasible = blockers.length === 0;
  const clock = minute => clockAt(catalog, minute);
  let headline;
  if (blockingTurn) {
    const { label, turn } = blockingTurn;
    headline = '潮向核对：原行程不能在规定方向、' + clock(deadline) +
      ' 期限内走完。' + turn.label + ' 翻转流向，「' + label +
      '」出发时虽为顺潮，过半后余下路程转为逆潮；延误沿回程传播，重算全程预计 ' +
      clock(arrival) + ' 结束。' + turn.label + '挡住了原行程。';
  } else if (feasible) {
    const encountered = checked.flatMap(row => row.crossing?.turns ?? []);
    headline = '潮向核对通过：按规定方向重算全程预计 ' + clock(arrival) +
      ' 结束，不晚于 ' + clock(deadline) + '。' +
      (encountered.length
        ? '途中经过 ' + encountered.map(turn => clock(turn.at) + ' ' + turn.name).join('；') +
          '，转向后的余程仍可在期限内走完。'
        : '各步行段途中均未遭遇流向翻转。');
  } else {
    headline = '潮向核对发现不可行占用：' + blockers.map(blocker => blocker.message).join(' ');
  }

  return {
    kind: 'journey',
    deadline,
    arrival,
    feasible,
    steps: checked,
    blockers,
    blockingTurn,
    headline,
    turns: tideTurns(catalog),
  };
}

export function tideCheck(catalog, input = {}) {
  if (Array.isArray(input.steps)) return checkTideJourney(catalog, input);
  return checkTideSegment(catalog, input);
}
