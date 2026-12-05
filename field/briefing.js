import { inspectTimeline } from '../journeys/inspection.js';

export function briefing(catalog, session) {
  const { id, plan, latest, closures } = session;
  const published = inspectTimeline(catalog, plan.steps);
  const originalUnderNotices = inspectTimeline(catalog, plan.steps, closures);
  const checkedReturn = latest?.safe ? inspectTimeline(catalog, latest.steps, closures) : null;
  return {
    sessionId: id,
    deadline: plan.deadline,
    asOf: latest?.minute ?? null,
    published,
    originalUnderNotices,
    checkedReturn,
    completed: latest?.completed ?? [],
    outstanding: latest?.outstanding ?? plan.plots,
  };
}
