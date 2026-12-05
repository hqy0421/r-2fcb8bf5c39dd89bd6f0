import { inspectOccupancy } from '../rules/occupancy.js';
import { windowReport } from '../rules/windows.js';

export function inspectTimeline(catalog, steps, closures = []) {
  const report = windowReport(catalog, closures);
  const targets = {
    walk: new Map(report.segments.map(segment => [segment.id, segment])),
    sample: new Map(report.plots.map(plot => [plot.id, plot])),
  };
  const nodes = new Map(catalog.nodes.map(node => [node.id, node]));
  const inspected = steps.map(step => {
    if (step.kind === 'wait') {
      const node = nodes.get(step.node);
      if (!node) throw new RangeError('The itinerary has an unknown waiting point.');
      return { ...step, label: node.label, ...inspectOccupancy([
        { start: 0, end: catalog.horizon, status: node.wait ? 'open' : 'waiting-forbidden' },
      ], step.start, step.end) };
    }
    const item = targets[step.kind]?.get(step.segmentId ?? step.plotId);
    if (!item) throw new RangeError('The itinerary has an unknown occupancy target.');
    return { ...step, label: item.label, ...inspectOccupancy(item.bands, step.start, step.end) };
  });
  return {
    inspected,
    blocked: inspected.filter(step => !step.available).length,
    observedMinutes: inspected.reduce((sum, step) => sum + step.end - step.start, 0),
  };
}
