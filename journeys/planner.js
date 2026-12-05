import { covers, windowReport } from '../rules/windows.js';
import { crossTide } from '../rules/tide.js';

function schedule(catalog, { origin, start, deadline, plots, closures, tide = false }) {
  if (start > deadline) return null;
  const report = windowReport(catalog, closures);
  const nodes = new Map(catalog.nodes.map(node => [node.id, node]));
  const outgoing = new Map(catalog.nodes.map(({ id }) => [
    id, report.segments.filter(segment => segment.from === id),
  ]));
  const selected = plots.map(id => report.plots.find(plot => plot.id === id));
  const queue = Array.from({ length: deadline - start + 1 }, () => new Map());
  let best = null;

  function offer(node, minute, mask, count, prev, action) {
    if (minute > deadline) return;
    const bucket = queue[minute - start];
    const key = node + ':' + mask;
    if (!bucket.has(key)) bucket.set(key, { node, minute, mask, count, prev, action });
  }

  offer(origin, start, 0n, 0, null, null);
  for (const bucket of queue) {
    for (const state of bucket.values()) {
      const { node, minute, mask, count } = state;
      if (node === catalog.base && (!best || count > best.count)) best = state;
      if (best?.count === selected.length) return best;
      if (nodes.get(node).wait) {
        offer(node, minute + 1, mask, count, state, {
          kind: 'wait', node, start: minute, end: minute + 1,
        });
      }
      for (const segment of outgoing.get(node)) {
        // 潮向模式下，途中遇到转向的路段按顺/逆潮分段推进，抵达分钟可能不同于固定用时；
        // 未配置 tide 的路段 crossTide 仍返回 start + segment.minutes。
        const crossing = tide ? crossTide(catalog, segment, minute) : null;
        const end = crossing ? crossing.end : minute + segment.minutes;
        if (!covers(segment.bands, minute, end)) continue;
        offer(segment.to, end, mask, count, state, {
          kind: 'walk', segmentId: segment.id, from: node, to: segment.to, start: minute, end,
          ...(crossing?.modeled ? { tide: { mode: crossing.mode, turns: crossing.turns.map(turn => turn.at) } } : {}),
        });
      }
      for (const [index, plot] of selected.entries()) {
        const bit = 1n << BigInt(index);
        const end = minute + plot.minutes;
        if (node !== plot.node || (mask & bit) || !covers(plot.bands, minute, end)) continue;
        offer(node, end, mask | bit, count + 1, state, {
          kind: 'sample', plotId: plot.id, node, start: minute, end,
        });
      }
    }
  }
  return best;
}

function timeline(final) {
  const actions = [];
  for (let state = final; state?.action; state = state.prev) actions.push(state.action);
  const steps = [];
  for (const action of actions.reverse()) {
    const last = steps.at(-1);
    if (last?.kind === 'wait' && action.kind === 'wait' && last.node === action.node) {
      last.end = action.end;
    } else {
      steps.push({ ...action });
    }
  }
  return steps;
}

export function plan(catalog, { start, deadline, plots }) {
  const best = schedule(catalog, { origin: catalog.base, start, deadline, plots, closures: [] });
  const steps = timeline(best);
  const covered = steps.filter(step => step.kind === 'sample').map(step => step.plotId);
  return {
    start, deadline, plots: [...plots], arrival: best.minute, steps, covered,
    missed: plots.filter(plot => !covered.includes(plot)),
  };
}

export function returnCheck(catalog, { node, minute, deadline, closures }) {
  const best = schedule(catalog, {
    origin: node, start: minute, deadline, plots: [], closures,
  });
  return {
    safe: best !== null,
    arrival: best?.minute ?? null,
    steps: timeline(best),
  };
}

// 潮向编排：步行段按 rules/tide.js 的顺/逆潮与转向核算耗时。
// 固定用时的 plan/returnCheck 保持不变，这里供潮向核对与潮向回程使用。
export function planTide(catalog, { start, deadline, plots }) {
  const best = schedule(catalog, {
    origin: catalog.base, start, deadline, plots, closures: [], tide: true,
  });
  const steps = timeline(best);
  const covered = steps.filter(step => step.kind === 'sample').map(step => step.plotId);
  return {
    start, deadline, plots: [...plots], arrival: best?.minute ?? null, steps, covered,
    missed: plots.filter(plot => !covered.includes(plot)),
  };
}

export function returnCheckTide(catalog, { node, minute, deadline, closures = [] }) {
  const best = schedule(catalog, {
    origin: node, start: minute, deadline, plots: [], closures, tide: true,
  });
  return {
    safe: best !== null,
    arrival: best?.minute ?? null,
    steps: timeline(best),
  };
}
