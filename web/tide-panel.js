import { clockMinutes, clockText, node, table } from './forms.js';

export const tideModeLabels = {
  with: '顺潮',
  against: '逆潮',
  unknown: '潮向缺测',
  flat: '固定用时',
  mixed: '顺逆潮混合',
};

export function tideClock(catalog, minute) {
  return clockText(catalog.clockStart, minute);
}

function verdictBox(data, clock) {
  const box = node('div', undefined, 'tide-verdict ' + (data.feasible ? 'is-ok' : 'is-blocked'));
  box.dataset.feasible = String(Boolean(data.feasible));
  if (data.blockingTurn?.turn?.at != null) {
    box.dataset.blockingTurnAt = String(data.blockingTurn.turn.at);
  }
  box.append(node('p', data.headline, data.feasible ? undefined : 'warning'));
  if (data.blockingTurn?.turn) {
    const turn = data.blockingTurn.turn;
    const cite = node('p', undefined, 'tide-block-cite');
    cite.dataset.turnAt = String(turn.at);
    cite.textContent = '挡住原行程的转向：' + turn.label;
    box.append(cite);
  }
  return box;
}

function blockerRows(data) {
  return data.blockers.map(blocker => [
    blocker.message ?? (blocker.start + '–' + blocker.end),
    blocker.kind === 'deadline' ? '超过规定时间'
      : blocker.kind === 'closure' ? '现场封闭'
        : blocker.kind === 'water' ? '水位超限'
          : '水尺缺测',
  ]);
}

// 整条原行程的潮向重放结果（通行表自动核对 + 交接单共用）。
export function renderJourney(data, clock) {
  const section = node('div', undefined, 'tide-journey-report');
  section.append(verdictBox(data, clock));
  const rows = data.steps.map(step => {
    if (step.kind === 'walk') {
      const cross = step.crossing;
      const tideText = cross?.modeled
        ? tideModeLabels[step.mode] + ' · 核算 ' + clock(step.end) + ' 到（实际 ' +
          step.minutes + ' 分钟；原排 ' + clock(step.plannedEnd) + '）'
        : '固定 ' + step.minutes + ' 分钟';
      return [
        step.label,
        clock(step.plannedStart) + '–' + clock(step.plannedEnd),
        clock(step.start) + '–' + clock(step.end),
        tideText,
        step.available ? '完整可用' : '存在受限时段',
      ];
    }
    if (step.kind === 'sample') {
      return [
        '采样 · ' + step.label,
        clock(step.plannedStart) + '–' + clock(step.plannedEnd),
        clock(step.start) + '–' + clock(step.end),
        '采样 ' + step.minutes + ' 分钟',
        step.available ? '完整可用' : '存在受限时段',
      ];
    }
    return [
      '等待 · ' + step.label,
      clock(step.plannedStart) + '–' + clock(step.plannedEnd),
      clock(step.start) + '–' + clock(step.end),
      '等待 ' + step.minutes + ' 分钟',
      '—',
    ];
  });
  section.append(table(['行程步骤', '原计划时段', '潮向重算时段', '潮向 / 用时', '占用判定'], rows));
  if (data.blockers.length) {
    section.append(table(['受限 / 超时说明', '类型'], blockerRows(data).map(([message, kind]) => [message, kind])));
  }
  return section;
}

// 单条水道穿越的核对结果。
export function renderSegment(data, clock) {
  const section = node('div', undefined, 'tide-segment-report');
  section.append(verdictBox(data, clock));
  const crossing = data.crossing;
  section.append(table(['穿越分段', '时段', '潮向', '分钟', '水道进度'], crossing.legs.map(leg => [
    leg.mode === 'flat' ? '全程固定' : (tideModeLabels[leg.mode] ?? leg.mode),
    clock(leg.start) + '–' + clock(leg.end),
    tideModeLabels[leg.mode] ?? leg.mode,
    String(leg.minutes),
    Math.round(leg.distance * 100) + '%',
  ])));
  if (crossing.turns?.length) {
    section.append(node('p', '途中流向翻转：' +
      crossing.turns.map(turn => turn.label).join('；')));
  }
  if (data.counterparts?.length) {
    const statusText = { open: '可用', 'high-tide': '水位过高', closure: '现场封闭', unknown: '缺测' };
    section.append(table(['同一水道的另一有向路段', '出发时潮向', '出发时刻状态'],
      data.counterparts.map(other => [
        other.label + '（' + other.segmentId + '）',
        other.modeAtStart == null ? '未设潮向计时' : (tideModeLabels[other.modeAtStart] ?? other.modeAtStart),
        statusText[other.statusAtStart] ?? other.statusAtStart,
      ])));
    section.append(node('p', '潮向与封闭都按有向路段分别生效：禁走某一逆向时，对应的正向路段仍保留在通行表和编排中。'));
  }
  return section;
}

// 挂到主工作台「通行与采样时段」表下方的潮向核对面板。
export function mountTidePanel(host, options) {
  const { catalog, report, item, plan, closures = [], check, defaults = {} } = options;
  const clock = minute => tideClock(catalog, minute);
  host.replaceChildren();
  host.classList.add('tide-panel');

  const turns = report?.turns ?? [];
  const turnBlock = node('section', undefined, 'tide-turn-block');
  turnBlock.append(node('h4', '潮水流向与转向'));
  if (!turns.length) {
    turnBlock.append(node('p', '水尺读数中没有可判定的流向反转；各路段按固定用时核算。'));
  } else {
    turnBlock.append(table(['转向时刻', '是哪次转向', '说明'], turns.map(turn => [
      clock(turn.at), turn.label, turn.detail,
    ])));
  }
  host.append(turnBlock);

  if (!item) return;
  const spec = item.tide ?? null;
  const specText = spec
    ? '同一条水道顺潮和逆潮所需时间不同：「' + item.label + '」顺潮全程 ' +
      spec.withMinutes + ' 分钟、逆潮全程 ' + spec.againstMinutes + ' 分钟；涨潮阶段水流' +
      (spec.rising === 'with' ? '与该路段方向相同（涨潮时此方向为顺潮）'
        : '与该路段方向相反（涨潮时此方向为逆潮，落潮时才是顺潮）') + '。'
    : '「' + item.label + '」未配置顺/逆潮计时，通行核对按固定占用 ' + item.minutes + ' 分钟进行。';
  host.append(node('p', specText, 'tide-spec-line'));

  const journeyHost = node('div');
  journeyHost.id = 'tide-journey';
  host.append(journeyHost);
  let journeyToken = 0;
  if (plan?.steps?.length) {
    runJourney();
  } else {
    journeyHost.append(node('p', '计算或采用一份行程后，这里会按潮向重算原行程，并指出是哪次转向挡住了它。'));
  }

  const planStep = plan?.steps?.find(step => step.kind === 'walk' && step.segmentId === item.id);
  const defaultStart = planStep?.start ?? defaults.start ?? 0;
  const defaultDeadline = plan?.deadline ?? defaults.deadline ?? catalog.horizon;
  const isSegment = Boolean(item.from && item.to);

  let resultHost = null;
  if (isSegment) {
    const form = node('form');
    form.id = 'tide-check-form';
    form.className = 'tide-check-form';
    const startLabel = node('label', '本段出发');
    const startInput = node('input');
    startInput.type = 'time';
    startInput.id = 'tide-start';
    startInput.required = true;
    startInput.value = clock(defaultStart);
    startLabel.append(startInput);
    const deadlineLabel = node('label', '核对期限');
    const deadlineInput = node('input');
    deadlineInput.type = 'time';
    deadlineInput.id = 'tide-deadline';
    deadlineInput.required = true;
    deadlineInput.value = clock(defaultDeadline);
    deadlineLabel.append(deadlineInput);
    const submit = node('button', '核对这段余程');
    submit.type = 'submit';
    submit.id = 'tide-submit';
    form.append(startLabel, deadlineLabel, submit);

    resultHost = node('div');
    resultHost.id = 'tide-result';
    resultHost.setAttribute('aria-live', 'polite');
    form.addEventListener('submit', event => {
      event.preventDefault();
      runSegment(startInput, deadlineInput);
    });
    host.append(form, resultHost);
  } else {
    host.append(node('p', '当前选中的是样地而非有向路段；在上方下拉或路网中选择一条水道（如「出湾浅埂」）后，可对这一段做单独的潮向核对。'));
  }

  async function runJourney() {
    const token = ++journeyToken;
    journeyHost.replaceChildren(node('p', '正在按潮向重算原行程…'));
    try {
      const data = await check({ steps: plan.steps, deadline: plan.deadline, closures });
      if (token !== journeyToken || !host.isConnected) return;
      journeyHost.replaceChildren(renderJourney(data, clock));
    } catch (error) {
      if (token !== journeyToken) return;
      journeyHost.replaceChildren(node('p', '潮向核对失败：' + (error.message ?? '请求失败。'), 'warning'));
    }
  }

  async function runSegment(startInput, deadlineInput) {
    if (!resultHost) return;
    const start = clockMinutes(startInput.value) - clockMinutes(catalog.clockStart);
    const deadline = clockMinutes(deadlineInput.value) - clockMinutes(catalog.clockStart);
    resultHost.replaceChildren(node('p', '正在核对…'));
    try {
      const data = await check({ segmentId: item.id, start, deadline, closures });
      if (!host.isConnected) return;
      resultHost.replaceChildren(renderSegment(data, clock));
    } catch (error) {
      resultHost.replaceChildren(node('p', '核对失败：' + (error.message ?? '请求失败。'), 'warning'));
    }
  }
}

export function renderTideBriefing(data, clock) {
  const section = node('section', undefined, 'tide-briefing-section');
  section.append(node('h4', '潮向转向核对（按当前通告重算原行程）'));
  if (!data) {
    section.append(node('p', '暂无潮向核对结果。'));
    return section;
  }
  section.append(renderJourney(data, clock));
  return section;
}
