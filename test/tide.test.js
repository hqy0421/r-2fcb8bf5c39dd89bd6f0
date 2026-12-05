import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../data/catalog.js';
import { plan, planTide, returnCheck, returnCheckTide } from '../journeys/planner.js';
import {
  clockAt,
  tideTurns,
  phaseAt,
  crossTide,
  modeAt,
  normalizeTideSpec,
  counterpartSegments,
} from '../rules/tide.js';
import { checkTideJourney, checkTideSegment, tideCheck } from '../journeys/tide-check.js';

// 与浏览器演练相同的“中途翻转”最小图册：
// 0–5 分落潮，5 分处由落潮转涨潮；a→b 路段在落潮时为顺潮（rising:'against'），
// 顺潮全程 10 分钟、逆潮全程 20 分钟，转向恰好发生在半程。
const halfCatalog = {
  id: 'half-flip',
  label: '半程转向样例',
  clockStart: '00:00',
  horizon: 120,
  base: 'a',
  nodes: [
    { id: 'a', label: '甲岸', wait: true },
    { id: 'b', label: '乙岸', wait: true },
  ],
  tides: [
    { at: 0, cm: 100 },
    { at: 5, cm: 90 },
    { at: 10, cm: 100 },
  ],
  segments: [
    {
      id: 'a-b', from: 'a', to: 'b', minutes: 10, maxCm: 999,
      tide: { rising: 'against', withMinutes: 10, againstMinutes: 20 },
    },
  ],
  plots: [],
};

test('从水尺升降趋势推导全部转向，白苇滩有三次可判定转向', () => {
  const turns = tideTurns(catalog);
  assert.deepEqual(turns.map(turn => turn.at), [95, 225, 310]);
  assert.deepEqual(turns.map(turn => turn.kind), ['low', 'high', 'low']);
  assert.equal(turns[0].clock, '07:35');
  assert.equal(turns[0].label, '07:35 涨潮转向（落潮转涨潮）');
  assert.equal(turns[1].label, '09:45 转向（涨潮转落潮）');
  assert.equal(turns[2].label, '11:10 涨潮转向（落潮转涨潮）');
  assert.match(turns[0].detail, /水位由下降转为上升/);
  assert.equal(clockAt(catalog, 45), '06:45');
  assert.equal(clockAt(catalog, 95), '07:35');
  assert.equal(clockAt(catalog, 106), '07:46');
  assert.equal(clockAt(catalog, 107), '07:47');
});

test('潮汐阶段在转向样本边界按左闭右开切换，缺测读数之后为 unknown', () => {
  assert.equal(phaseAt(catalog, 0), 'falling');
  assert.equal(phaseAt(catalog, 94), 'falling');
  assert.equal(phaseAt(catalog, 95), 'rising');
  assert.equal(phaseAt(catalog, 224), 'rising');
  assert.equal(phaseAt(catalog, 225), 'falling');
  assert.equal(phaseAt(catalog, 309), 'falling');
  assert.equal(phaseAt(catalog, 310), 'rising');
  assert.equal(phaseAt(catalog, 354), 'rising');
  assert.equal(phaseAt(catalog, 355), 'unknown');
  assert.equal(phaseAt(catalog, 360), 'unknown');
});

test('顺/逆潮计时配置接受别名并拒绝非法值', () => {
  assert.deepEqual(
    normalizeTideSpec({ rising: 'forward', withMinutes: 5, againstMinutes: 9 }),
    { rising: 'with', withMinutes: 5, againstMinutes: 9 },
  );
  assert.deepEqual(
    normalizeTideSpec({ rising: 'backward', with: 3, against: 7 }),
    { rising: 'against', withMinutes: 3, againstMinutes: 7 },
  );
  assert.equal(normalizeTideSpec(null), null);
  assert.equal(normalizeTideSpec({ rising: 'sideways', withMinutes: 1, againstMinutes: 2 }), null);
  assert.equal(normalizeTideSpec({ rising: 'with', withMinutes: 0, againstMinutes: 2 }), null);
  assert.equal(normalizeTideSpec({ rising: 'with', withMinutes: 1, againstMinutes: 'x' }), null);
  const segment = catalog.segments.find(item => item.id === 'reed-fork');
  assert.equal(modeAt(catalog, segment, 84), 'with');   // 落潮阶段，该方向落潮时顺潮
  assert.equal(modeAt(catalog, segment, 95), 'against'); // 07:35 转向后涨潮，该方向变逆潮
});

test('白苇滩出湾浅埂 07:24 出发，07:35 转向后余程改按逆潮推进', () => {
  const reedFork = catalog.segments.find(item => item.id === 'reed-fork');
  const crossing = crossTide(catalog, reedFork, 84);
  assert.equal(crossing.modeled, true);
  assert.equal(crossing.complete, true);
  assert.equal(crossing.end, 98);
  assert.equal(crossing.minutes, 14);
  assert.equal(crossing.mode, 'mixed');
  assert.equal(crossing.delay, 1);
  assert.deepEqual(
    crossing.legs.map(leg => [leg.start, leg.end, leg.mode, leg.minutes]),
    [[84, 95, 'with', 11], [95, 98, 'against', 3]],
  );
  assert.ok(Math.abs(crossing.legs[0].distance - 11 / 13) < 1e-9);
  assert.ok(Math.abs(crossing.legs[1].distance - 3 / 18) < 1e-9);
  assert.equal(crossing.turns.length, 1);
  assert.equal(crossing.turns[0].at, 95);
  assert.equal(crossing.turn.at, 95);

  // 同一条物理水道的反向入湾浅埂在 06:55 落潮期间出发时走逆潮，
  // 但 11 个整分钟槽恰好走完全程，与基线固定用时一致。
  const forkReed = catalog.segments.find(item => item.id === 'fork-reed');
  const outward = crossTide(catalog, forkReed, 55);
  assert.equal(outward.end, 66);
  assert.equal(outward.mode, 'against');
  assert.equal(outward.turns.length, 0);
});

test('合成样例精确复现“出发顺潮、过半翻转”的槽位推进', () => {
  const turn = tideTurns(halfCatalog)[0];
  assert.equal(turn.at, 5);
  assert.equal(turn.kind, 'low');
  const crossing = crossTide(halfCatalog, halfCatalog.segments[0], 0);
  assert.equal(crossing.complete, true);
  assert.equal(crossing.end, 15);
  assert.equal(crossing.mode, 'mixed');
  assert.deepEqual(
    crossing.legs.map(leg => [leg.start, leg.end, leg.mode, leg.minutes]),
    [[0, 5, 'with', 5], [5, 15, 'against', 10]],
  );
  assert.ok(Math.abs(crossing.legs[0].distance - 0.5) < 1e-9);
  assert.ok(Math.abs(crossing.legs[1].distance - 0.5) < 1e-9);
  assert.equal(crossing.turns[0].at, 5);

  // 期限卡在转向后的抵达边界之前时，核对层把这次转向认定为挡住行程的转向。
  const blocked = checkTideSegment(halfCatalog, { segmentId: 'a-b', start: 0, deadline: 14 });
  assert.equal(blocked.feasible, false);
  assert.equal(blocked.arrival, 15);
  assert.equal(blocked.blockingTurn.at, 5);
  assert.match(blocked.headline, /00:00 出发/);
  assert.match(blocked.headline, /涨潮转向|落潮转涨潮/);
  assert.match(blocked.headline, /挡住了原行程/);
  assert.doesNotMatch(blocked.headline, /NaN/);
  const onTime = checkTideSegment(halfCatalog, { segmentId: 'a-b', start: 0, deadline: 15 });
  assert.equal(onTime.feasible, true);
  assert.equal(onTime.blockingTurn, null);
});

test('未配置 tide 的路段完全沿用固定用时（基线行为不变）', () => {
  const plain = { id: 'plain-x', from: 'a', to: 'b', minutes: 7 };
  const crossing = crossTide(halfCatalog, plain, 3);
  assert.equal(crossing.modeled, false);
  assert.equal(crossing.end, 10);
  assert.equal(crossing.mode, 'flat');
  assert.equal(crossing.delay, 0);
  assert.deepEqual(crossing.legs, [{ start: 3, end: 10, mode: 'flat', minutes: 7, distance: 1 }]);
  assert.equal(crossing.turns.length, 0);
});

test('基线 canonical 行程（06:45 出发、07:46 期限）被 07:35 涨潮转向挡住', () => {
  const canonical = plan(catalog, { start: 45, deadline: 106, plots: ['R1', 'S2'] });
  assert.equal(canonical.arrival, 106); // 固定用时基线不变
  assert.equal(canonical.steps[4].segmentId, 'reed-fork');

  const result = checkTideJourney(catalog, { steps: canonical.steps, deadline: 106 });
  assert.equal(result.kind, 'journey');
  assert.equal(result.feasible, false);
  assert.equal(result.arrival, 107);
  assert.equal(result.blockers.some(blocker => blocker.kind === 'deadline'), true);
  assert.equal(result.blockingTurn.stepIndex, 4);
  assert.equal(result.blockingTurn.segmentId, 'reed-fork');
  assert.equal(result.blockingTurn.label, '出湾浅埂');
  assert.equal(result.blockingTurn.turn.at, 95);
  assert.equal(result.blockingTurn.turn.clock, '07:35');
  assert.equal(result.blockingTurn.turn.label, '07:35 涨潮转向（落潮转涨潮）');

  const returnRow = result.steps[4];
  assert.equal(returnRow.start, 84);
  assert.equal(returnRow.plannedStart, 84);
  assert.equal(returnRow.plannedEnd, 97);
  assert.equal(returnRow.end, 98);
  assert.equal(returnRow.mode, 'mixed');

  assert.match(result.headline, /07:46 期限/);
  assert.match(result.headline, /07:35 涨潮转向（落潮转涨潮）/);
  assert.match(result.headline, /07:47/);
  assert.match(result.headline, /挡住了原行程/);
  // label 本身已含时钟，标题不得重复拼出两次 07:35。
  assert.doesNotMatch(result.headline, /07:35 07:35/);

  // 截止边界允许抵达：期限放宽到 07:47 即可行。
  const boundary = checkTideJourney(catalog, { steps: canonical.steps, deadline: 107 });
  assert.equal(boundary.feasible, true);
  assert.equal(boundary.arrival, 107);
  assert.equal(boundary.blockingTurn, null);
  assert.match(boundary.headline, /核对通过/);

  // 分发器按输入形状选择 journey / segment 核对。
  assert.equal(tideCheck(catalog, { steps: canonical.steps, deadline: 106 }).feasible, false);
});

test('单段核对：出湾浅埂自身在 07:46 前能走完，并列出同一水道的反向路段', () => {
  const result = checkTideSegment(catalog, { segmentId: 'reed-fork', start: 84, deadline: 106 });
  assert.equal(result.feasible, true);
  assert.equal(result.arrival, 98);
  assert.equal(result.blockingTurn, null);
  assert.match(result.headline, /07:24 出发/);
  assert.match(result.headline, /07:38 走完/);
  assert.doesNotMatch(result.headline, /NaN/);
  assert.equal(result.counterparts.length, 1);
  const other = result.counterparts[0];
  assert.equal(other.segmentId, 'fork-reed');
  assert.equal(other.from, 'fork');
  assert.equal(other.to, 'reed');
  assert.equal(other.tide, true);
  assert.equal(other.modeAtStart, 'against');
  assert.equal(other.statusAtStart, 'open');
  assert.equal(other.closedAtStart, false);
  assert.ok(counterpartSegments(catalog, catalog.segments.find(s => s.id === 'reed-fork'))
    .every(segment => segment.id !== 'reed-fork'));

  // 期限卡在原排抵达 07:37：重算 07:38 才到，单段核对也要把 07:35 转向点名。
  const late = checkTideSegment(catalog, { segmentId: 'reed-fork', start: 84, deadline: 97 });
  assert.equal(late.feasible, false);
  assert.equal(late.arrival, 98);
  assert.equal(late.blockingTurn.at, 95);
  assert.match(late.headline, /07:24 出发/);
  assert.match(late.headline, /07:35 涨潮转向（落潮转涨潮）/);
  assert.match(late.headline, /挡住了原行程/);
  assert.doesNotMatch(late.headline, /NaN/);
});

test('封闭按有向路段生效：禁走一个方向不影响同一水道的对应正向', () => {
  // 全天封闭反向的入湾浅埂 fork→reed，核对出湾 reed→fork 仍可行，
  // 且对照视图能看到反向边处于封闭。
  const keepReturn = checkTideSegment(catalog, {
    segmentId: 'reed-fork', start: 84, deadline: 106,
    closures: [{ segmentId: 'fork-reed', start: 0, end: 360 }],
  });
  assert.equal(keepReturn.feasible, true);
  assert.equal(keepReturn.arrival, 98);
  assert.equal(keepReturn.counterparts[0].segmentId, 'fork-reed');
  assert.equal(keepReturn.counterparts[0].statusAtStart, 'closure');
  assert.equal(keepReturn.counterparts[0].closedAtStart, true);

  // 反过来封闭出湾方向，入湾方向的核对不受影响。
  const keepOutward = checkTideSegment(catalog, {
    segmentId: 'fork-reed', start: 55, deadline: 70,
    closures: [{ segmentId: 'reed-fork', start: 0, end: 360 }],
  });
  assert.equal(keepOutward.feasible, true);
  assert.equal(keepOutward.arrival, 66);
  assert.equal(keepOutward.counterparts[0].segmentId, 'reed-fork');
  assert.equal(keepOutward.counterparts[0].closedAtStart, true);

  // 原行程只走出湾回程时，封闭其反向边不会改变潮向核对结论。
  const returnSuffix = [
    { kind: 'walk', segmentId: 'reed-fork', from: 'reed', to: 'fork', start: 84, end: 97 },
    { kind: 'walk', segmentId: 'fork-gate', from: 'fork', to: 'gate', start: 97, end: 106 },
  ];
  const plain = checkTideJourney(catalog, { steps: returnSuffix, deadline: 106 });
  const withOppositeClosed = checkTideJourney(catalog, {
    steps: returnSuffix, deadline: 106,
    closures: [{ segmentId: 'fork-reed', start: 0, end: 360 }],
  });
  assert.equal(withOppositeClosed.feasible, plain.feasible);
  assert.equal(withOppositeClosed.arrival, plain.arrival);
  assert.equal(withOppositeClosed.blockingTurn?.turn.at, 95);
  assert.equal(withOppositeClosed.blockers.length, plain.blockers.length);
});

test('顺潮返程走法在固定编排与潮向编排中都仍可用，封闭本方向时才改道', () => {
  // 基线固定用时的回程完全不受新数据影响。
  const baseline = returnCheck(catalog, { node: 'reed', minute: 84, deadline: 120 });
  assert.equal(baseline.safe, true);
  assert.equal(baseline.arrival, 106);
  assert.deepEqual(baseline.steps.map(step => step.segmentId), ['reed-fork', 'fork-gate']);

  // 潮向编排下同一返程走法仍被选中（途中 07:35 转向，重算 107 到闸）。
  const tideReturn = returnCheckTide(catalog, { node: 'reed', minute: 84, deadline: 120 });
  assert.equal(tideReturn.safe, true);
  assert.equal(tideReturn.arrival, 107);
  assert.deepEqual(tideReturn.steps.map(step => step.segmentId), ['reed-fork', 'fork-gate']);

  // 07:05 从芦苇湾回程：07:35 转向使 reed-fork 按逆潮 18 分钟走，132 到闸；
  // 若登记封闭 reed-fork，则保留的正向/替代路径经北侧高台绕回，140 到闸。
  const mixed = returnCheckTide(catalog, { node: 'reed', minute: 105, deadline: 180 });
  assert.equal(mixed.safe, true);
  assert.equal(mixed.arrival, 132);
  assert.deepEqual(mixed.steps.map(step => step.segmentId), ['reed-fork', 'fork-gate']);
  const detour = returnCheckTide(catalog, {
    node: 'reed', minute: 105, deadline: 180,
    closures: [{ segmentId: 'reed-fork', start: 105, end: 180 }],
  });
  assert.equal(detour.safe, true);
  assert.equal(detour.arrival, 140);
  assert.deepEqual(detour.steps.map(step => step.segmentId), ['reed-rise', 'rise-fork', 'fork-gate']);
});

test('潮向编排可覆盖全部样地，且每段重算区间连续、被通行带覆盖', () => {
  const result = planTide(catalog, { start: 45, deadline: 180, plots: ['R1', 'S2', 'H3'] });
  assert.equal(result.arrival, 169);
  assert.deepEqual([...result.covered].sort(), ['H3', 'R1', 'S2']);
  assert.ok(result.steps.every((step, index, steps) =>
    index === 0 || steps[index - 1].end === step.start));
  const shallowOut = result.steps.find(step => step.segmentId === 'fork-reed');
  assert.ok(shallowOut?.tide);
  assert.equal(shallowOut.tide.mode, 'against');
});

test('浏览器演练的 06:00 出发、12:00 期限全样地行程在潮向重放下可行', () => {
  const browserPlan = plan(catalog, { start: 0, deadline: 360, plots: ['R1', 'S2', 'H3'] });
  assert.equal(browserPlan.arrival, 133);
  const result = checkTideJourney(catalog, { steps: browserPlan.steps, deadline: 360 });
  assert.equal(result.feasible, true);
  assert.equal(result.arrival, 138);
  assert.equal(result.blockingTurn, null);
});

test('核对入口对未知路段和非法时间抛出明确错误', () => {
  assert.throws(() => checkTideSegment(catalog, { segmentId: 'ghost', start: 0, deadline: 10 }),
    /未知路段/);
  assert.throws(() => checkTideSegment(catalog, { segmentId: 'reed-fork', start: 400, deadline: 10 }),
    /整分钟/);
  assert.throws(() => checkTideSegment(catalog, { segmentId: 'reed-fork', start: 84, deadline: 84 }),
    /核对期限/);
  assert.throws(() => checkTideJourney(catalog, {
    steps: [{ kind: 'walk', segmentId: 'ghost', start: 0, end: 5 }], deadline: 360,
  }), /未知路段/);
});
