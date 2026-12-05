import { inspectTimeline } from '../journeys/inspection.js';
import { checkTideJourney } from '../journeys/tide-check.js';

export function briefing(catalog, session) {
  const { id, plan, latest, closures } = session;
  const published = inspectTimeline(catalog, plan.steps);
  const originalUnderNotices = inspectTimeline(catalog, plan.steps, closures);
  const checkedReturn = latest?.safe ? inspectTimeline(catalog, latest.steps, closures) : null;
  const tideCheck = checkTideJourney(catalog, {
    steps: plan.steps, deadline: plan.deadline, closures,
  });
  return {
    sessionId: id,
    deadline: plan.deadline,
    asOf: latest?.minute ?? null,
    published,
    originalUnderNotices,
    checkedReturn,
    tideCheck,
    completed: latest?.completed ?? [],
    outstanding: latest?.outstanding ?? plan.plots,
  };
}
